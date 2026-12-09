// End-to-end: the real extension (unpacked) in headless Chrome, joke APIs mocked.
// Run with: npm run e2e. Every test launches its own profile and seeds any storage it needs,
// so tests can run alone (--test-name-pattern) or in any order.
import { afterEach, describe, it as nodeIt } from "node:test";
import assert from "node:assert/strict";
import {
  TEST_TIMEOUT_MS,
  cleanupAll,
  launch,
  withProfile,
  withExtension,
  seedStorage,
  openPopup,
  jokeText,
  buttonIds,
  waitForButton,
  click,
  requestNewJoke,
  bodies,
  isForcedNetworkError
} from "./harness.mjs";

// Every test gets its own timeout, so one hung test fails alone and the rest of the file still runs.
afterEach(cleanupAll);

const it = (name, fn) => nodeIt(name, { timeout: TEST_TIMEOUT_MS }, fn);

const FALLBACK_TEXT = /Official|JokeAPI|dad joke/;
const TWO_PART = { setup: "Seeded setup?", punchline: "Seeded punchline.", isOneLiner: false };

function assertClean(log, { allowNetworkErrors = false } = {}) {
  assert.deepEqual(log.csp, [], "no CSP violations");
  const errors = allowNetworkErrors ? log.errors.filter((e) => !isForcedNetworkError(e)) : log.errors;
  assert.deepEqual(errors, [], "no console or page errors");
}

// The popup keeps the daily checkbox disabled until it has read the stored value; a click before
// that is ignored, so tests wait for it to be enabled first.
const clickDailyToggle = async (page) => {
  await page.waitForFunction(() => !document.getElementById("daily-toggle").disabled);
  await page.click("#daily-toggle");
};

const isPopupWindow = (target) => target.type() === "page" && target.url().endsWith("/popup.html?daily=1");

// Polls the worker's alarms (no fixed sleep) until `name` exists (or, with { present: false },
// is gone). Fails after `timeout` ms instead of hanging. onInstalled may still be running right
// after the worker starts, so a just-enabled alarm can take a moment to appear.
function waitForAlarm(worker, name, { present = true, timeout = 10000 } = {}) {
  return worker.evaluate(
    (alarmName, wantPresent, ms) =>
      new Promise((resolve, reject) => {
        const deadline = Date.now() + ms;
        const poll = async () => {
          let found;
          try {
            found = await chrome.alarms.get(alarmName);
          } catch (error) {
            reject(new Error(`chrome.alarms.get(${alarmName}) failed: ${error.message}`));
            return;
          }
          if (!!found === wantPresent) resolve(found);
          else if (Date.now() > deadline) reject(new Error(`alarm ${alarmName} did not ${wantPresent ? "appear" : "go away"} within ${ms} ms`));
          else setTimeout(poll, 50);
        };
        poll();
      }),
    name,
    present,
    timeout
  );
}

// Negative checks ("the worker opened nothing") need to know the worker finished deciding.
// This wraps storage.get in the worker and resolves once a get of lastPopupDate has returned and
// one more macrotask has passed: everything between that read and the idle-state query that
// precedes chrome.windows.create is microtasks, so by then a window that was going to be
// opened has already asked the idle API. `probe()` reports what happened.
async function watchOwedCheck(worker) {
  await worker.evaluate(() => {
    const state = { idleQueries: 0, windows: 0 };
    globalThis.owedCheck = state;
    state.done = new Promise((resolve) => {
      const get = chrome.storage.local.get.bind(chrome.storage.local);
      chrome.storage.local.get = async (...args) => {
        const result = await get(...args);
        // The key may be a string, an array or an object of defaults.
        const keys = typeof args[0] === "string" ? [args[0]] : Array.isArray(args[0]) ? args[0] : Object.keys(args[0] ?? {});
        if (keys.includes("lastPopupDate")) setTimeout(resolve, 0);
        return result;
      };
    });
    const query = chrome.idle.queryState.bind(chrome.idle);
    chrome.idle.queryState = (...args) => (state.idleQueries++, query(...args));
    const create = chrome.windows.create.bind(chrome.windows);
    chrome.windows.create = (...args) => (state.windows++, create(...args));
  });
  return async () => {
    // Bounded, so a worker that never reads lastPopupDate fails here with a clear message.
    await worker.evaluate(
      (ms) =>
        Promise.race([
          globalThis.owedCheck.done,
          new Promise((_, reject) => setTimeout(() => reject(new Error(`the worker did not read lastPopupDate within ${ms} ms`)), ms))
        ]),
      10000
    );
    return worker.evaluate(() => ({ idleQueries: globalThis.owedCheck.idleQueries, windows: globalThis.owedCheck.windows }));
  };
}

const fireStartupAlarm = (worker) =>
  // Unpacked extensions may schedule alarms below the 30 s minimum.
  worker.evaluate(() => chrome.alarms.create("dailyPopupStartup", { when: Date.now() + 200 }));

describe("extension load", () => {
  it("schedules no daily-popup alarm on a fresh install", () =>
    withExtension(async (ext) => {
      const worker = await ext.worker.worker();
      // Let onInstalled finish, then confirm it left nothing scheduled. This is a fixed wait on
      // purpose: on a fresh install onInstalled writes nothing, so nothing can be waited on, and a
      // slow runner can only make the check vacuous, never fail it (the toggle tests cover the
      // alarm appearing and clearing).
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(await worker.evaluate(() => chrome.alarms.get("dailyPopup")), undefined);
    }));

  it("registers the hourly alarm when the daily joke is turned on, and clears it when turned off", () =>
    withExtension(async (ext) => {
      const worker = await ext.worker.worker();
      await seedStorage(ext, { dailyPopupEnabled: true });
      const alarm = await waitForAlarm(worker, "dailyPopup");
      assert.equal(alarm.periodInMinutes, 60);

      await seedStorage(ext, { dailyPopupEnabled: false });
      await waitForAlarm(worker, "dailyPopup", { present: false });
    }));

  it("schedules the hourly alarm when the popup's daily toggle is ticked, and clears it when unticked", () =>
    withExtension(async (ext) => {
      const worker = await ext.worker.worker();
      const { page } = await openPopup(ext);
      // The real checkbox, not a seeded storage value: popup write -> storage.onChanged -> alarm.
      await clickDailyToggle(page);
      const alarm = await waitForAlarm(worker, "dailyPopup");
      assert.equal(alarm.periodInMinutes, 60);
      assert.equal(await page.$eval("#daily-toggle", (el) => el.checked), true);

      await clickDailyToggle(page);
      await waitForAlarm(worker, "dailyPopup", { present: false });
      assert.equal(await page.$eval("#daily-toggle", (el) => el.checked), false);
    }));

  it("opens the daily popup window once when the startup alarm fires", () =>
    withExtension(async (ext) => {
      const worker = await ext.worker.worker();
      await seedStorage(ext, { dailyPopupEnabled: true });
      await waitForAlarm(worker, "dailyPopup");
      const opened = ext.browser.waitForTarget(isPopupWindow, { timeout: 10000 });
      await fireStartupAlarm(worker);
      await opened;
      const lastPopupDate = await worker.evaluate(async () => (await chrome.storage.local.get("lastPopupDate")).lastPopupDate);
      assert.equal(lastPopupDate, new Date().toDateString());

      // Already shown today: the next check opens nothing. Wait until the worker has read
      // lastPopupDate (see watchOwedCheck) instead of sleeping, then assert it went no further.
      const check = await watchOwedCheck(worker);
      await fireStartupAlarm(worker);
      assert.deepEqual(await check(), { idleQueries: 0, windows: 0 });
    }));

  it("keeps the daily joke and shows an owed one after the browser restarts on the same profile", () =>
    withProfile(async (userDataDir) => {
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000).toDateString();
      const first = await launch({ userDataDir });
      try {
        const worker = await first.worker.worker();
        await seedStorage(first, { dailyPopupEnabled: true, lastPopupDate: yesterday });
        await waitForAlarm(worker, "dailyPopup");
        // Drop the alarm behind the setting's back (no storage change, so nothing re-adds it).
        await worker.evaluate(() => chrome.alarms.clear("dailyPopup"));
        assert.equal(await worker.evaluate(() => chrome.alarms.get("dailyPopup")), undefined);
      } finally {
        await first.close();
      }

      const second = await launch({ userDataDir });
      try {
        const worker = await second.worker.worker();
        // Nothing was written in this launch: the persisted setting alone brings the alarm back.
        const alarm = await waitForAlarm(worker, "dailyPopup");
        assert.equal(alarm.periodInMinutes, 60);
        const stored = await worker.evaluate(() => chrome.storage.local.get(["dailyPopupEnabled", "lastPopupDate"]));
        assert.deepEqual(stored, { dailyPopupEnabled: true, lastPopupDate: yesterday });

        // Yesterday's joke is owed: the check opens one window and records today.
        const opened = second.browser.waitForTarget(isPopupWindow, { timeout: 10000 });
        await fireStartupAlarm(worker);
        await opened;
        assert.equal((await worker.evaluate(() => chrome.storage.local.get("lastPopupDate"))).lastPopupDate, new Date().toDateString());
      } finally {
        await second.close();
      }

      // A third launch: today is recorded, so nothing is owed any more.
      const third = await launch({ userDataDir });
      try {
        const worker = await third.worker.worker();
        await waitForAlarm(worker, "dailyPopup");
        const check = await watchOwedCheck(worker);
        await fireStartupAlarm(worker);
        assert.deepEqual(await check(), { idleQueries: 0, windows: 0 });
      } finally {
        await third.close();
      }
    }));

  it("shows the daily joke toggle off by default and remembers it when turned on", () =>
    withExtension(async (ext) => {
      const { page } = await openPopup(ext);
      assert.equal(await page.$eval("#daily-toggle", (el) => el.checked), false);
      await clickDailyToggle(page);
      await page.waitForFunction(async () => (await chrome.storage.local.get("dailyPopupEnabled")).dailyPopupEnabled === true);
    }));

  it("opens with the intro, both buttons and the logo rendered", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      assert.equal(await jokeText(page), "Hey, wanna hear a joke?");
      assert.deepEqual(await buttonIds(page), ["yes-button", "no-button"]);
      await page.waitForFunction(() => !document.documentElement.classList.contains("pre-intro"));
      const logo = await page.$eval(".ad-logo", (img) => ({ ok: img.complete && img.naturalWidth > 0, fallbackHidden: document.querySelector(".ad-logo-tile .ad-fallback").hidden }));
      assert.deepEqual(logo, { ok: true, fallbackHidden: true });
      assert.deepEqual(log.requests, [], "no network until the user asks for a joke");
      assertClean(log);
    }));
});

describe("joke flow", () => {
  it("setup, punchline, another joke, all from the byjc API", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      await click(page, "yes-button");
      await waitForButton(page, "joke-button");
      assert.equal(await jokeText(page), bodies["www.byjc.dev"](log.requests.length).setup);
      assert.equal(await page.evaluate(() => document.activeElement.id), "joke-button");

      await click(page, "joke-button");
      await waitForButton(page, "joke-again-button");
      {
        const joke = bodies["www.byjc.dev"](log.requests.length);
        assert.equal(await jokeText(page), `${joke.setup} ${joke.punchline}`);
      }

      await click(page, "joke-again-button");
      await waitForButton(page, "joke-button");
      assert.equal(await jokeText(page), bodies["www.byjc.dev"](log.requests.length).setup);
      assert.deepEqual(log.requests, ["www.byjc.dev", "www.byjc.dev"]);
      assertClean(log);
    }));

  it("restores an unrevealed cached joke with the punchline button", () =>
    withExtension(async (ext) => {
      await seedStorage(ext, { lastJoke: { ...TWO_PART, punchlineShown: false, timestamp: Date.now() } });
      const { page, log } = await openPopup(ext);
      await waitForButton(page, "joke-button");
      assert.equal(await jokeText(page), TWO_PART.setup);
      await click(page, "joke-button");
      await waitForButton(page, "joke-again-button");
      assert.equal(await jokeText(page), `${TWO_PART.setup} ${TWO_PART.punchline}`);
      assert.deepEqual(log.requests, []);
      assertClean(log);
    }));

  it("restores a revealed cached joke with its setup and punchline", () =>
    withExtension(async (ext) => {
      await seedStorage(ext, { lastJoke: { ...TWO_PART, punchlineShown: true, timestamp: Date.now() } });
      const { page, log } = await openPopup(ext);
      await waitForButton(page, "joke-again-button");
      assert.equal(await jokeText(page), `${TWO_PART.setup} ${TWO_PART.punchline}`);
      assert.deepEqual(log.requests, []);
      assertClean(log);
    }));

  it("falls back to another source when the byjc API fails", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext, { route: (host) => (host === "www.byjc.dev" ? "500" : "ok") });
      await requestNewJoke(page);
      await waitForButton(page, "joke-button");
      assert.match(await jokeText(page), FALLBACK_TEXT);
      assert.equal(log.requests[0], "www.byjc.dev");
      assert.equal(log.requests.length, 2, "stops at the first working fallback");
      assert.ok(log.warnings.some((w) => w.includes("byjc API returned HTTP 500")));
      assertClean(log, { allowNetworkErrors: true });
    }));

  it("times out a hung source after 5 s and moves on", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext, { route: (host) => (host === "www.byjc.dev" ? "hang" : "ok") });
      const started = Date.now();
      await requestNewJoke(page);
      // Generous wait so a slow runner cannot fail it; the fallback arriving at all proves the
      // hung source was cut off, and the lower bound proves it waited for the timeout first.
      await page.waitForFunction((re) => new RegExp(re).test(document.getElementById("joke").textContent), { timeout: 40000 }, FALLBACK_TEXT.source);
      const elapsed = Date.now() - started;
      assert.ok(elapsed >= 4900, `fallback came only after the 5 s timeout (${elapsed} ms)`);
      assertClean(log, { allowNetworkErrors: true });
    }));
});

describe("all sources failing", () => {
  it("shows a bundled joke, then skips it when asked for another (no cache)", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext, { route: () => "fail" });
      await click(page, "yes-button");
      await waitForButton(page, "joke-button");
      assert.equal(log.requests.length, 4, "tried every source once");
      const first = await jokeText(page);
      assert.notEqual(first, "Oops! Could not fetch a joke.");
      assert.ok(first.endsWith("?"), "a bundled setup is on screen");

      await click(page, "joke-button");
      await waitForButton(page, "copy-button");
      assert.ok((await jokeText(page)).startsWith(`${first} `), "setup stays, punchline follows");
      await click(page, "joke-again-button");
      await waitForButton(page, "joke-button");
      assert.notEqual(await jokeText(page), first, "the bundled joke on screen is not repeated");
      assertClean(log, { allowNetworkErrors: true });
    }));

  it("does not repeat the joke on screen when asking for another one offline", () =>
    withExtension(async (ext) => {
      // The cached joke is the one on screen, so it must not come back as "another" joke.
      await seedStorage(ext, { lastJoke: { ...TWO_PART, punchlineShown: true, timestamp: Date.now() } });
      const { page, log } = await openPopup(ext, { route: () => "fail" });
      await waitForButton(page, "joke-again-button");
      await click(page, "joke-again-button");
      await waitForButton(page, "joke-button");
      assert.notEqual(await jokeText(page), `${TWO_PART.setup} ${TWO_PART.punchline}`);
      assert.notEqual(await jokeText(page), TWO_PART.setup);
      assertClean(log, { allowNetworkErrors: true });
    }));
});

describe("reduced motion", () => {
  it("shows text instantly, runs no transform animations and skips confetti", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext, { reducedMotion: true });
      await click(page, "yes-button");
      // No typewriter: the thinking line is complete immediately.
      assert.equal(await jokeText(page), "Thinking of a good one...");
      await waitForButton(page, "joke-button");
      await click(page, "joke-button");
      await waitForButton(page, "joke-again-button");
      {
        const joke = bodies["www.byjc.dev"](log.requests.length);
        assert.equal(await jokeText(page), `${joke.setup} ${joke.punchline}`);
      }
      // Right after the punch (when the full-motion build would be animating), nothing that runs
      // may move anything; then wait for every fade to settle rather than sleeping.
      const transformAnimations = await page.evaluate(
        () => document.getAnimations().filter((a) => a.playState === "running" && a.effect.getKeyframes().some((k) => k.transform && k.transform !== "none")).length
      );
      assert.equal(transformAnimations, 0);
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"), { timeout: 5000 });
      const state = await page.evaluate(() => ({
        confetti: !!document.querySelector("canvas.confetti-canvas"),
        bodyTransform: getComputedStyle(document.querySelector(".avatar-body")).transform,
        tilt: document.querySelector(".stage").style.getPropertyValue("--tilt-x")
      }));
      assert.deepEqual(state, { confetti: false, bodyTransform: "none", tilt: "" });
      assertClean(log);
    }));

  it("animates (typewriter, confetti) without reduced motion", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      await click(page, "yes-button");
      const partial = await jokeText(page);
      assert.ok(partial.length < "Thinking of a good one...".length, "typewriter starts partway");
      await waitForButton(page, "joke-button");
      await click(page, "joke-button");
      await waitForButton(page, "joke-again-button");
      await page.waitForSelector("canvas.confetti-canvas", { timeout: 3000 });
      assertClean(log);
    }));
});

describe("accessibility and polish", () => {
  // Waits for every running animation on the joke text or one of its ancestors (intro and state
  // springs); the avatar's endless idle loops are not in that set.
  const settleJokeAnimations = (page) =>
    page.waitForFunction(
      () => {
        const joke = document.getElementById("joke");
        return document.getAnimations().every((a) => {
          const target = a.effect && a.effect.target;
          return a.playState !== "running" || !target || !target.contains(joke);
        });
      },
      { timeout: 5000 }
    );

  it("focuses Yes on open and uses the dark color scheme", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      assert.equal(await page.evaluate(() => document.activeElement.id), "yes-button");
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), "dark");
      assertClean(log);
    }));

  it("tilts the avatar only, never an ancestor of the joke text", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      await settleJokeAnimations(page);
      const result = await page.evaluate(() => {
        const ancestors = [];
        for (let el = document.getElementById("joke"); el; el = el.parentElement) {
          ancestors.push({ id: el.id || el.className || el.tagName, transform: getComputedStyle(el).transform });
        }
        return { ancestors, avatar: getComputedStyle(document.querySelector(".avatar-stage")).transform };
      });
      assert.deepEqual(result.ancestors.filter((a) => a.transform !== "none" && a.transform !== "matrix(1, 0, 0, 1, 0, 0)"), [], "no tilted ancestor of the joke text");
      assert.notEqual(result.avatar, "none");
      assertClean(log);
    }));

  it("dims only the thinking line and keeps joke text at full contrast", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext, { reducedMotion: false });
      const style = () =>
        page.$eval("#joke", (el) => {
          const s = getComputedStyle(el);
          return { color: s.color, opacity: s.opacity, italic: s.fontStyle };
        });
      await click(page, "yes-button");
      await settleJokeAnimations(page);
      assert.deepEqual(await style(), { color: "rgb(184, 184, 184)", opacity: "1", italic: "italic" });
      await page.waitForFunction(() => document.getElementById("joke").textContent !== "" && !/^Thinking/.test(document.getElementById("joke").textContent));
      await settleJokeAnimations(page);
      assert.deepEqual(await style(), { color: "rgb(255, 255, 255)", opacity: "1", italic: "normal" });
      assertClean(log);
    }));

  it("announces from a hidden live region while typing into an aria-hidden element", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      await click(page, "yes-button");
      assert.equal(await page.$eval("#joke", (el) => el.getAttribute("aria-hidden")), "true");
      await waitForButton(page, "joke-button");
      const joke = bodies["www.byjc.dev"](log.requests.length);
      assert.equal(await page.$eval("#joke-live", (el) => el.textContent), joke.setup);
      assertClean(log);
    }));

  it("keeps focus on Yes while loading, then moves it to the next button", () =>
    withExtension(async (ext) => {
      const { page, log } = await openPopup(ext);
      await click(page, "yes-button");
      assert.deepEqual(
        await page.evaluate(() => ({ id: document.activeElement.id, aria: document.activeElement.getAttribute("aria-disabled"), disabled: document.activeElement.disabled })),
        { id: "yes-button", aria: "true", disabled: false }
      );
      await click(page, "yes-button");
      await waitForButton(page, "joke-button");
      assert.equal(await page.evaluate(() => document.activeElement.id), "joke-button");
      assert.equal(log.requests.filter((r) => r.includes("byjc")).length, 1, "the second press started no second fetch");
      assertClean(log);
    }));
});
