// Joke sources and parsing. No DOM or chrome.* access, so this module is shared by
// popup.js and scripts/check-apis.mjs (Node).

import { offlineJokes } from "./offline-jokes.js";

export const FETCH_TIMEOUT_MS = 5000;
// Deadline for the whole chain, so "Thinking..." never waits out four 5 s timeouts in a row.
export const TOTAL_TIMEOUT_MS = 8000;

export const byjcApi = {
  name: "byjc API",
  url: "https://www.byjc.dev/api/jokes/random",
  headers: {},
  // manifest.json grants this host, so the popup can read it without a CORS header.
  coveredByHostPermission: true,
  parseJoke: (data) => ({ setup: data.setup, punchline: data.punchline })
};

// Fallback joke APIs, tried in random order if the byjc API fails.
export const fallbackApis = [
  {
    name: "Official Joke API",
    url: "https://official-joke-api.appspot.com/random_joke",
    headers: {},
    parseJoke: (data) => ({ setup: data.setup, punchline: data.punchline })
  },
  {
    name: "JokeAPI",
    url: "https://v2.jokeapi.dev/joke/Pun?type=twopart&safe-mode",
    headers: {},
    parseJoke: (data) => ({ setup: data.setup, punchline: data.delivery })
  },
  {
    name: "icanhazdadjoke",
    url: "https://icanhazdadjoke.com/",
    headers: { Accept: "application/json" },
    parseJoke: (data) => splitOneLiner(data.joke)
  }
];

// A joke that opens with one of these is a question, so "question. answer" also breaks at ". ".
const QUESTION_START = /^(how|what|why|when|where|who|whom|whose|which|did|do|does|is|are|was|were|can|could|will|would|should)\b/i;

// A period after one of these ends an abbreviation, not a sentence.
const ABBREVIATION = /(?:^|\s)(?:mr|mrs|ms|dr|st|jr|sr|vs|etc|prof|mt|no)$/i;

// Index of the first ". " that does not follow an abbreviation, or -1.
function indexOfSentenceEnd(text) {
  let index = text.indexOf(". ");
  while (index !== -1 && ABBREVIATION.test(text.substring(0, index))) {
    index = text.indexOf(". ", index + 1);
  }
  return index;
}

/**
 * Splits a single-line joke into setup/punchline at a natural break.
 * Returns the whole joke as the setup (no punchline) when there is no break.
 */
export function splitOneLiner(joke) {
  if (typeof joke !== "string") return null;
  // "?", "!" and a question's "." stay on the setup; a " - " separator is dropped.
  const breaks = [[" - ", ""], ["? ", "?"], ["! ", "!"]];
  if (QUESTION_START.test(joke)) breaks.push([". ", "."]);
  for (const [pattern, keep] of breaks) {
    const index = pattern === ". " ? indexOfSentenceEnd(joke) : joke.indexOf(pattern);
    if (index > 0 && index < joke.length - 5) {
      return {
        setup: joke.substring(0, index) + keep,
        punchline: joke.substring(index + pattern.length)
      };
    }
  }
  return { setup: joke, punchline: null };
}

/**
 * Validates and normalizes a parsed or cached joke. Returns null if it is unusable.
 * Anything read from storage or the network goes through here before it is shown.
 */
export function normalizeJoke(joke) {
  if (!joke || typeof joke.setup !== "string" || !joke.setup.trim()) return null;
  const punchline = typeof joke.punchline === "string" && joke.punchline.trim() ? joke.punchline.trim() : null;
  return {
    setup: joke.setup.trim(),
    punchline,
    isOneLiner: !punchline
  };
}

export function shuffle(list, random = Math.random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * @param {{ name: string, url: string, headers?: Record<string, string>, parseJoke: (data: any) => any }} api
 * @param {{ timeoutMs?: number, signal?: AbortSignal }} [options]
 */
export async function fetchJokeFrom(api, { timeoutMs = FETCH_TIMEOUT_MS, signal } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(api.url, {
    headers: api.headers,
    cache: "no-store",
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout
  });
  if (!response.ok) throw new Error(`${api.name} returned HTTP ${response.status}`);
  const joke = normalizeJoke(api.parseJoke(await response.json()));
  if (!joke) throw new Error(`${api.name} returned an invalid joke`);
  return joke;
}

/**
 * Picks a bundled joke, preferring one whose setup is not in `seen`. If the history has seen
 * them all, any bundled joke will do.
 */
function pickOfflineJoke(seen, random) {
  const unseen = offlineJokes.filter((joke) => !seen.has(joke.setup));
  const pool = unseen.length > 0 ? unseen : offlineJokes;
  return normalizeJoke(pool[Math.floor(random() * pool.length)]);
}

/**
 * Tries the byjc API first, then every fallback API in random order, within one overall deadline.
 * Skips any joke whose setup is in `seenSetups` (the joke on screen and the recent history), so
 * "another joke" does not repeat. When every source fails, times out or only returns seen jokes,
 * a bundled joke is the last resort, so this always resolves with a joke.
 * @param {string[]} [seenSetups]
 * @param {{ random?: () => number, timeoutMs?: number, totalTimeoutMs?: number }} [options]
 */
export async function fetchJoke(seenSetups = [], { random = Math.random, timeoutMs, totalTimeoutMs = TOTAL_TIMEOUT_MS } = {}) {
  const seen = new Set(seenSetups);
  const deadline = AbortSignal.timeout(totalTimeoutMs);
  for (const api of [byjcApi, ...shuffle(fallbackApis, random)]) {
    if (deadline.aborted) {
      console.warn("Joke sources gave up after the overall deadline");
      break;
    }
    try {
      const joke = await fetchJokeFrom(api, { timeoutMs, signal: deadline });
      if (seen.has(joke.setup)) {
        console.warn(`Joke source repeated a recent joke (${api.name})`);
        continue;
      }
      return joke;
    } catch (error) {
      console.warn(`Joke source failed (${api.name}):`, error.message);
    }
  }
  return pickOfflineJoke(seen, random);
}
