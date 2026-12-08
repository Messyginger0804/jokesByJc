# Extension architecture

Chrome Manifest V3 extension, vanilla ES modules, no build step for the extension itself. `README.md` covers features, permissions and install; this doc adds how the pieces fit.

## Files and entry points
- `manifest.json`: declares the service worker (`background.js`), the popup (`popup.html`), permissions (`alarms`, `idle`, `storage`, the byjc API host) the version and `minimum_chrome_version` ("116": `AbortSignal.any` in `jokes.js` is the newest API used; `npm run check:package` fails if the key is missing or lower).
- `popup.html` + `popup.js`: UI and flow (intro, setup typed out, punchline button, "another"). Owns the joke cache and the daily-joke checkbox. The checkbox is disabled until its stored value is read; `storageSet` resolves true/false, a failed save reverts the box and a polite live region (`#daily-status`) shows the result. A joke setup shown here also writes `lastPopupDate`, so a toolbar-popup joke counts as the day's daily joke. With `?daily=1` in the URL (the daily window) the cached joke is not restored; in normal mode a cached joke from an earlier day, or with no timestamp, is ignored. The punchline is typed after the setup (`typeWriterEffect(text, callback, prefix)`), so both stay visible, as in `loadCachedJoke`. A click on `#joke-container` or Enter outside a button/link/input calls `finishTyping`, which completes the running typewriter and runs its callback; the 2 s minimum thinking wait is not skippable.
- `jokes.js`: joke sources, response parsing and validation, and the timed fetch chain. Also imported by `scripts/check-apis.mjs`, so keep it free of `chrome.*` use.
- `motion.js`: all animation, driven by named states via `playState(...)`. Honours reduced motion.
- `background.js`: service worker. Only while `dailyPopupEnabled` is true in `chrome.storage.local` does it keep an hourly `chrome.alarms` check and open the popup in its own window once per day as `popup.html?daily=1`. Before opening it skips (leaving `lastPopupDate` unset, so the next tick retries) when `chrome.idle.queryState(300)` is not "active" or the last focused window is fullscreen. Turning the setting off clears the alarms; an update from an older version also clears them (the daily joke became opt-in in 4.4).
- `vendor/`: pre-built Motion (mini) and canvas-confetti, with licences; see `vendor/README.md`. Do not edit by hand.
- `styles.css`, `ad.css`, `images/`, `icons/`: styling and art. `ad.css` and the DFWSC mark belong to the small footer ad.

## Joke fetch behaviour (`jokes.js`)
Primary source is the byjc API; on failure or after 5 seconds the other public APIs are tried in random order; the whole search stops at 8 seconds. If all fail, the cached joke is shown unless it is already on screen, else a "Try again" button. Adding a source means updating `jokes.js`, its tests and, if it needs a host permission, `manifest.json` (the fallbacks currently need none because they send permissive CORS headers).

`splitOneLiner` breaks on " - ", "? " and "! ", and also on the first ". " (not one that ends an abbreviation such as Mr. or Dr.) when the text starts with a question word (how, what, why, did, do, is, can, ...), so "question. answer" jokes keep a reveal step.

## Storage
Everything is in `chrome.storage.local`: last joke (with a punchline-shown flag and a timestamp), date of the last daily popup (`lastPopupDate`, written by both `background.js` and `popup.js`), and `dailyPopupEnabled` (missing means off). Key names and `todayString()` live in `storage-keys.js`, imported by both files (it has no `chrome` calls, so the popup can import it). Records from older versions still load: a `lastJoke` without `timestamp` is just not restored, and an old `lastPopupDate` is the same string format.

## Gotchas
- Any new runtime file must be added to both lists: the allowlist in `build.sh` and `SHIPPED_FILES` / `SHIPPED_DIRS` in `scripts/check-package.mjs`. Added only to `build.sh`, it is reported as an unexpected file and `npm run check:package` fails. Missing from both, it is neither shipped nor flagged, so the check does not catch every omitted runtime file.
- Adding a permission or host permission changes the Web Store review and listing justifications; update `store/SUBMISSION.md`.
- `*.zip` and `coverage/` are git-ignored; the zip is never committed.
