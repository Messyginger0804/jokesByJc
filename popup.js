import { playState, buttonIn } from "./motion.js";
import { fetchJoke, normalizeJoke } from "./jokes.js";
import { DAILY_POPUP_KEY, LAST_POPUP_DATE_KEY, LAST_JOKE_KEY, RECENT_SETUPS_KEY, RECENT_SETUPS_LIMIT, todayString } from "./storage-keys.js";

const MIN_THINKING_MS = 2000;
const TYPE_SPEED_MS = 50;
// How long the Copy button shows its result before it goes back to "Copy".
const COPY_FEEDBACK_MS = 2000;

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
    showPunchlineButton();
  } else {
    // Already revealed: show the whole joke, so the punchline the user last saw is still there.
    setJokeText(joke.isOneLiner ? joke.setup : `${joke.setup} ${joke.punchline}`);
    playState("restore", { pose: "coolguy" });
    showAnotherJokeButton({ copy: true });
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

// Screen readers get the finished text from this visually hidden live region, never the
// character-by-character typing. Clearing first makes a repeated message announce again.
function announce(text) {
  const live = document.getElementById("joke-live");
  live.textContent = "";
  live.textContent = text;
}

// Shows `text` at once. `announced` is what the live region says (default: all of `text`);
// `thinking` dims the line (only the "Thinking..." message).
function setJokeText(text, announced = text, thinking = false) {
  cancelTyping();
  const element = document.getElementById("joke");
  const container = document.getElementById("joke-container");
  if (element) {
    element.textContent = text;
    element.classList.toggle("is-thinking", thinking);
  }
  if (container) container.setAttribute("aria-busy", "false");
  announce(announced);
}

// Cache media query result to avoid creating new MediaQueryList on each call
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Types text into the joke element. Starting a new animation cancels any running one.
 * Respects prefers-reduced-motion. The typing itself is aria-hidden; the finished `text` is written
 * once to the live region (also when a click or Enter finishes the run early).
 * @param {string} text - The text to type out.
 * @param {function} [callback] - Called once typing finishes (or is skipped by a click or Enter).
 *   Not called if the animation is cancelled, which is how a newer request supersedes an older
 *   one's follow-up step.
 * @param {string} [prefix] - Text already on screen that stays; `text` is typed after it.
 * @param {boolean} [thinking] - Style the line as the dimmed "Thinking..." message.
 */
export function typeWriterEffect(text, callback, prefix = "", thinking = false) {
  cancelTyping();
  const element = document.getElementById("joke");
  const container = document.getElementById("joke-container");
  if (!element) return;

  if (reducedMotionQuery.matches) {
    setJokeText(prefix + text, text, thinking);
    if (callback) callback();
    return;
  }

  if (container) container.setAttribute("aria-busy", "true");
  element.textContent = prefix;
  element.classList.toggle("is-thinking", thinking);
  document.getElementById("joke-live").textContent = "";
  let i = 0;

  finishTyping = () => {
    setJokeText(prefix + text, text, thinking);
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
      announce(text);
      if (callback) callback();
    }
  }

  typeNext();
}

// A button that is busy loading stays focusable (aria-disabled, not disabled) so keyboard focus
// is not lost; its presses do nothing, which keeps a repeat press from starting a second request.
function ignoreWhileLoading(handler) {
  return (event) => {
    if (event.currentTarget.getAttribute("aria-disabled") === "true") return;
    handler(event);
  };
}

function createButton({ id, label, ariaLabel, className, onClick }) {
  const button = document.createElement("button");
  button.type = "button";
  button.id = id;
  button.className = `button ${className}`;
  button.textContent = label;
  button.setAttribute("aria-label", ariaLabel);
  button.addEventListener("click", ignoreWhileLoading(onClick));
  return button;
}

/**
 * Replaces the action buttons with these buttons. Builds elements directly (no innerHTML).
 * The first button is the primary one and takes keyboard focus.
 */
function renderButtons(specs) {
  const buttonContainer = document.querySelector(".button-container");
  if (!buttonContainer) {
    console.error("Error: Button container not found.");
    return;
  }
  const buttons = specs.map(createButton);
  buttonContainer.replaceChildren(...buttons);
  buttons.forEach((button) => buttonIn(button));
  // Keep keyboard focus on the action area after the buttons are swapped.
  buttons[0].focus();
}

const renderButton = (spec) => renderButtons([spec]);

// Marks the action buttons busy until the request ends and the buttons are replaced.
function setActionButtonsLoading() {
  document.querySelectorAll(".button-container button").forEach((button) => {
    if (button.id !== "no-button") button.setAttribute("aria-disabled", "true");
  });
}

function showPunchlineButton() {
  renderButton({
    id: "joke-button",
    label: "See the punchline!",
    ariaLabel: "See the punchline of the joke",
    className: "button-green",
    onClick: revealPunchline
  });
}

// With `copy`, a Copy button for the joke on screen sits beside "Get another joke!".
function showAnotherJokeButton({ copy = false } = {}) {
  const another = {
    id: "joke-again-button",
    label: "Get another joke!",
    ariaLabel: "Get another joke",
    className: "button-blue",
    onClick: initializeJoke
  };
  const copyButton = {
    id: "copy-button",
    label: "Copy",
    ariaLabel: "Copy the joke to the clipboard",
    className: "button-secondary",
    onClick: copyJoke
  };
  renderButtons(copy ? [another, copyButton] : [another]);
}

// Briefly replaces the Copy button's label with the result.
function flashCopyResult(button, label, ariaLabel) {
  button.textContent = label;
  button.setAttribute("aria-label", ariaLabel);
  setTimeout(() => {
    button.textContent = "Copy";
    button.setAttribute("aria-label", "Copy the joke to the clipboard");
  }, COPY_FEEDBACK_MS);
}

async function copyJoke(event) {
  const button = event.currentTarget;
  const joke = currentJoke;
  try {
    await navigator.clipboard.writeText(joke.isOneLiner ? joke.setup : `${joke.setup} ${joke.punchline}`);
    flashCopyResult(button, "Copied", "Copied the joke to the clipboard");
  } catch (error) {
    console.error("Copy failed:", error);
    flashCopyResult(button, "Could not copy", "Could not copy the joke to the clipboard");
  }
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

  const yes = document.getElementById("yes-button");
  yes.addEventListener("click", ignoreWhileLoading(initializeJoke));
  // Nothing else is focused on open, so the first Tab would land on Close.
  yes.focus();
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

// The stored history of recent setups, newest first; anything that is not a list of strings is dropped.
async function loadRecentSetups() {
  const { [RECENT_SETUPS_KEY]: stored } = await storageGet(RECENT_SETUPS_KEY);
  return Array.isArray(stored) ? stored.filter((setup) => typeof setup === "string") : [];
}

export async function initializeJoke() {
  const myRequest = ++requestId;
  setActionButtonsLoading();
  playState(currentJoke ? "again" : "thinking");
  typeWriterEffect("Thinking of a good one...", undefined, "", true);

  const previousSetup = currentJoke && currentJoke.setup;
  const minDelay = waitMinThinking();
  const recent = await loadRecentSetups();
  // The joke on screen counts as seen even if it is not in the stored history yet.
  const seen = [...new Set(previousSetup ? [previousSetup, ...recent] : recent)];
  let joke = await fetchJoke(seen);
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
  // A joke shown here counts as today's daily joke, so the daily window will not repeat it,
  // and joins the recent history.
  storageSet({
    [LAST_POPUP_DATE_KEY]: todayString(),
    [RECENT_SETUPS_KEY]: [joke.setup, ...recent.filter((setup) => setup !== joke.setup)].slice(0, RECENT_SETUPS_LIMIT)
  });
  playState("setup");
  typeWriterEffect(joke.setup, () => {
    if (joke.isOneLiner) {
      playState("punch");
      showAnotherJokeButton({ copy: true });
    } else {
      playState("cue");
      showPunchlineButton();
    }
  });
}

export function revealPunchline() {
  const joke = currentJoke;
  setActionButtonsLoading();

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
      showAnotherJokeButton({ copy: true });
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
