import { playState, buttonIn } from "./motion.js";
import { fetchJoke, normalizeJoke } from "./jokes.js";
import { DAILY_POPUP_KEY, LAST_POPUP_DATE_KEY, LAST_JOKE_KEY, todayString } from "./storage-keys.js";

const MIN_THINKING_MS = 2000;
const TYPE_SPEED_MS = 50;

let currentJoke = null;
// Incremented on every new joke request; async work from an older request is ignored.
let requestId = 0;
// Handle of the active typewriter timer, so a new animation cancels the old one.
let typingTimer = null;
// Completes the running typewriter at once (click or Enter on the bubble); null when idle.
let finishTyping = null;
// The pending request's minimum "thinking" delay; a newer request clears it.
let thinkingTimer = null;
let endThinking = null;

export function storageGet(key) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.get(key, (result) => {
        if (chrome.runtime.lastError) {
          console.error("Storage read failed:", chrome.runtime.lastError.message);
          resolve({});
        } else {
          resolve(result || {});
        }
      });
    } catch (error) {
      console.error("Storage read failed:", error);
      resolve({});
    }
  });
}

// Resolves true when the write succeeded, false when it failed (the failure is logged).
export function storageSet(items) {
  return new Promise((resolve) => {
    try {
      chrome.storage.local.set(items, () => {
        if (chrome.runtime.lastError) {
          console.error("Storage write failed:", chrome.runtime.lastError.message);
          resolve(false);
        } else {
          resolve(true);
        }
      });
    } catch (error) {
      console.error("Storage write failed:", error);
      resolve(false);
    }
  });
}

// The daily window (opened by background.js) starts fresh instead of restoring the cached joke.
function isDailyWindow() {
  return new URLSearchParams(window.location.search).get("daily") === "1";
}

/**
 * Saves the joke so it can be shown instantly when the popup is reopened.
 */
export function cacheJoke(joke, punchlineShown = false) {
  storageSet({
    [LAST_JOKE_KEY]: {
      setup: joke.setup,
      punchline: joke.punchline,
      isOneLiner: joke.isOneLiner,
      punchlineShown,
      timestamp: Date.now()
    }
  });
}

/**
 * Restores the cached joke on popup open, unless the user has already asked for a new one.
 * A joke cached on an earlier day (or with no timestamp, an older cache format) is not restored.
 */
export async function loadCachedJoke() {
  const startedAt = requestId;
  const { [LAST_JOKE_KEY]: lastJoke } = await storageGet(LAST_JOKE_KEY);
  if (startedAt !== requestId) return;
  const joke = normalizeJoke(lastJoke);
  if (!joke || !isFromToday(lastJoke.timestamp)) return;

  currentJoke = joke;
  // Undefined punchlineShown (older cache format) is treated as already shown.
  if (!joke.isOneLiner && lastJoke.punchlineShown === false) {
    setJokeText(joke.setup);
    playState("restore", { pose: "pointing" });
    showPunchlineButton({ focus: false });
  } else {
    // Already revealed: show the whole joke, so the punchline the user last saw is still there.
    setJokeText(joke.isOneLiner ? joke.setup : `${joke.setup} ${joke.punchline}`);
    playState("restore", { pose: "coolguy" });
    showAnotherJokeButton({ focus: false });
  }
}

function isFromToday(timestamp) {
  return typeof timestamp === "number" && todayString(timestamp) === todayString();
}

/**
 * Resolves after MIN_THINKING_MS. Starting a new wait clears the previous one's timer and
 * resolves it at once, so a superseded request returns instead of holding a stray timer.
 */
function waitMinThinking() {
  if (thinkingTimer) {
    clearTimeout(thinkingTimer);
    endThinking();
  }
  return new Promise(/** @param {(value?: void) => void} resolve */ (resolve) => {
    endThinking = resolve;
    thinkingTimer = setTimeout(() => {
      thinkingTimer = null;
      resolve();
    }, MIN_THINKING_MS);
  });
}

function cancelTyping() {
  if (typingTimer) {
    clearTimeout(typingTimer);
    typingTimer = null;
  }
  finishTyping = null;
}

function skipTyping() {
  if (finishTyping) finishTyping();
}

function setJokeText(text) {
  cancelTyping();
  const element = document.getElementById("joke");
  const container = document.getElementById("joke-container");
  if (element) element.textContent = text;
  if (container) container.setAttribute("aria-busy", "false");
}

// Cache media query result to avoid creating new MediaQueryList on each call
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Types text into the joke element. Starting a new animation cancels any running one.
 * Respects prefers-reduced-motion and sets aria-busy so screen readers announce only the final text.
 * @param {string} text - The text to type out.
 * @param {function} [callback] - Called once typing finishes (or is skipped by a click or Enter).
 *   Not called if the animation is cancelled, which is how a newer request supersedes an older
 *   one's follow-up step.
 * @param {string} [prefix] - Text already on screen that stays; `text` is typed after it.
 */
export function typeWriterEffect(text, callback, prefix = "") {
  cancelTyping();
  const element = document.getElementById("joke");
  const container = document.getElementById("joke-container");
  if (!element) return;

  if (reducedMotionQuery.matches) {
    setJokeText(prefix + text);
    if (callback) callback();
    return;
  }

  if (container) container.setAttribute("aria-busy", "true");
  element.textContent = prefix;
  let i = 0;

  finishTyping = () => {
    setJokeText(prefix + text);
    if (callback) callback();
  };

  function typeNext() {
    if (i < text.length) {
      element.textContent += text.charAt(i);
      i++;
      typingTimer = setTimeout(typeNext, TYPE_SPEED_MS);
    } else {
      typingTimer = null;
      finishTyping = null;
      if (container) container.setAttribute("aria-busy", "false");
      if (callback) callback();
    }
  }

  typeNext();
}

/**
 * Replaces the action buttons with a single button. Builds elements directly (no innerHTML).
 */
function renderButton({ id, label, ariaLabel, className, onClick, focus = true }) {
  const buttonContainer = document.querySelector(".button-container");
  if (!buttonContainer) {
    console.error("Error: Button container not found.");
    return;
  }
  const button = document.createElement("button");
  button.type = "button";
  button.id = id;
  button.className = `button ${className}`;
  button.textContent = label;
  button.setAttribute("aria-label", ariaLabel);
  button.addEventListener("click", onClick);
  buttonContainer.replaceChildren(button);
  buttonIn(button);
  // Keep keyboard focus on the action area after the buttons are swapped.
  if (focus) button.focus();
}

function setActionButtonsDisabled(disabled) {
  document.querySelectorAll(".button-container button").forEach((button) => {
    if (button.id !== "no-button") /** @type {HTMLButtonElement} */ (button).disabled = disabled;
  });
}

function showPunchlineButton({ focus = true } = {}) {
  renderButton({
    id: "joke-button",
    label: "See the punchline!",
    ariaLabel: "See the punchline of the joke",
    className: "button-green",
    onClick: revealPunchline,
    focus
  });
}

function showAnotherJokeButton({ focus = true } = {}) {
  renderButton({
    id: "joke-again-button",
    label: "Get another joke!",
    ariaLabel: "Get another joke",
    className: "button-blue",
    onClick: initializeJoke,
    focus
  });
}

function showRetryButton() {
  renderButton({
    id: "retry-button",
    label: "Try again",
    ariaLabel: "Try again to fetch a joke",
    className: "button-blue",
    onClick: initializeJoke
  });
}

export function initializePopup() {
  // Avatar image error handling lives in motion.js with the avatar poses.
  playState("intro");

  // Ad logo fallback (inline onerror handlers are blocked by the extension CSP).
  const adLogo = /** @type {HTMLImageElement | null} */ (document.querySelector(".ad-logo"));
  if (adLogo) {
    const showAdFallback = () => {
      const lockup = /** @type {HTMLElement | null} */ (adLogo.closest(".ad-lockup"));
      if (lockup) lockup.hidden = true;
      const fallback = /** @type {HTMLElement | null} */ (document.querySelector(".ad-logo-tile .ad-fallback"));
      if (fallback) fallback.hidden = false;
    };
    adLogo.addEventListener("error", showAdFallback);
    // The error may already have fired before this script ran.
    if (adLogo.complete && adLogo.naturalWidth === 0) showAdFallback();
  }

  // Click on the bubble, or Enter outside a control, finishes the typing at once.
  document.getElementById("joke-container").addEventListener("click", skipTyping);
  document.addEventListener("keydown", (event) => {
    const target = /** @type {Element} */ (event.target);
    if (event.key === "Enter" && !event.repeat && !target.closest("button, a, input")) skipTyping();
  });

  document.getElementById("yes-button").addEventListener("click", initializeJoke);
  document.getElementById("no-button").addEventListener("click", closePopup);
  document.getElementById("close-popup").addEventListener("click", closePopup);

  initializeDailyToggle();
  if (!isDailyWindow()) loadCachedJoke();
}

async function initializeDailyToggle() {
  const toggle = /** @type {HTMLInputElement} */ (document.getElementById("daily-toggle"));
  const status = document.getElementById("daily-status");
  // The last value known to be stored; a failed save goes back to it.
  let saved = false;

  // The listener goes on before the read, and the box stays disabled until the read resolves,
  // so an early click cannot be lost or overwritten by the stored value.
  toggle.disabled = true;
  toggle.addEventListener("change", async () => {
    const wanted = toggle.checked;
    // One change at a time: a second click during the write or the status lookup cannot
    // race it and leave a message that disagrees with what is stored.
    toggle.disabled = true;
    if (await storageSet({ [DAILY_POPUP_KEY]: wanted })) {
      saved = wanted;
      status.textContent = wanted ? await dailyOnMessage() : "Daily joke off";
    } else {
      toggle.checked = saved;
      status.textContent = "Could not save that. Please try again.";
    }
    toggle.disabled = false;
    // Disabling dropped keyboard focus; put it back.
    toggle.focus();
  });

  const stored = await storageGet(DAILY_POPUP_KEY);
  saved = stored[DAILY_POPUP_KEY] === true;
  toggle.checked = saved;
  toggle.disabled = false;
}

// The first window comes at the next hourly check, unless a joke was already shown today.
async function dailyOnMessage() {
  const stored = await storageGet(LAST_POPUP_DATE_KEY);
  return stored[LAST_POPUP_DATE_KEY] === todayString()
    ? "Daily joke on: today's joke is already done, the next one arrives tomorrow"
    : "Daily joke on: the first one arrives within the hour";
}

export async function initializeJoke() {
  const myRequest = ++requestId;
  setActionButtonsDisabled(true);
  playState(currentJoke ? "again" : "thinking");
  typeWriterEffect("Thinking of a good one...");

  const previousSetup = currentJoke && currentJoke.setup;
  const minDelay = waitMinThinking();
  let joke = await fetchJoke(previousSetup);
  await minDelay;
  if (myRequest !== requestId) return;

  if (joke) {
    cacheJoke(joke);
  } else {
    // Every source failed: fall back to the last cached joke, unless it is the one on screen.
    const { [LAST_JOKE_KEY]: lastJoke } = await storageGet(LAST_JOKE_KEY);
    if (myRequest !== requestId) return;
    joke = normalizeJoke(lastJoke);
    if (joke && joke.setup === previousSetup) joke = null;
  }

  if (!joke) {
    currentJoke = null;
    playState("error");
    typeWriterEffect("Oops! Could not fetch a joke.", showRetryButton);
    return;
  }

  currentJoke = joke;
  // A joke shown here counts as today's daily joke, so the daily window will not repeat it.
  storageSet({ [LAST_POPUP_DATE_KEY]: todayString() });
  playState("setup");
  typeWriterEffect(joke.setup, () => {
    if (joke.isOneLiner) {
      playState("punch");
      showAnotherJokeButton();
    } else {
      playState("cue");
      showPunchlineButton();
    }
  });
}

export function revealPunchline() {
  const joke = currentJoke;
  setActionButtonsDisabled(true);

  if (!joke || !joke.punchline) {
    playState("error");
    typeWriterEffect("Oops, the punchline got lost! Try another one.", showAnotherJokeButton);
    return;
  }

  cacheJoke(joke, true);
  playState("setup");
  // The setup stays on screen and the punchline is typed after it, as on reopen.
  typeWriterEffect(
    joke.punchline,
    () => {
      playState("punch");
      showAnotherJokeButton();
    },
    `${joke.setup} `
  );
}

function closePopup() {
  window.close();
}

// Module scripts run after parsing; start here, once every binding above is initialized.
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializePopup);
} else {
  initializePopup();
}
