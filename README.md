# Jokes By JC

A Chrome extension (Manifest V3) where an animated character tells you a joke.

## Features

- **Interactive joke delivery** - Click "Yes" to hear a joke; the setup comes first and the punchline button reveals the rest, typed after the setup so both stay on screen. Question jokes from icanhazdadjoke ("How do you ... bouncy. You use ...") are split at the first sentence-ending period so the answer is not given away
- **Typewriter effect** - Text is typed out (shown instantly if you prefer reduced motion); click the speech bubble, or press Enter, to finish typing at once (the short "thinking" pause stays)
- **Animated avatar** - JC springs in, hops when you say yes, points at the punchline button,
  laughs (with a confetti burst) at the punchline and settles into a cool pose; the avatar tilts
  slightly toward the pointer (the joke text stays flat)
- **Keyboard and screen readers** - The popup opens with "Yes" (or the first button) focused, and a button keeps focus while a joke loads. Each finished line is announced once by a hidden live region instead of letter by letter. Open the popup from the keyboard with `Alt+Shift+J`; change it at `chrome://extensions/shortcuts`
- **Reduced motion** - With "reduce motion" turned on in the OS, every animation becomes a short
  fade or an instant change, and confetti and tilt are off (changes apply live)
- **Daily joke (optional, off by default)** - Tick "Show me a joke once a day" in the popup and a small joke window opens once per day, starting fresh at the intro. A joke you already saw in the toolbar popup today counts as the day's joke. The window is skipped, and tried again at the next hourly check, while you are idle or locked or the focused window is fullscreen. Nothing opens on its own until you tick the box. The box confirms the change (or reports a failed save) under it
- **Remembers your last joke** - Reopening the popup on the same day shows the last joke right away: the setup with
  the punchline button if you had not revealed it yet, otherwise the setup and punchline together
- **Links** - Footer links to [dfwsc.com](https://dfwsc.com) and [www.byjc.dev](https://www.byjc.dev)

## Installation

Install from the Chrome Web Store: STORE_URL_PENDING

To run it from a clone instead, see "Load unpacked" under Development.

## How It Works

- Jokes come from the byjc API: `https://www.byjc.dev/api/jokes/random`
- If that fails or takes longer than 5 seconds, the popup tries these fallbacks in random order:
  [Official Joke API](https://official-joke-api.appspot.com/random_joke),
  [JokeAPI](https://v2.jokeapi.dev) and [icanhazdadjoke](https://icanhazdadjoke.com)
- The whole search stops after 8 seconds, so "Thinking..." never waits out every timeout in turn
  (JokeAPI is asked for puns only, in its safe mode.)
- The last ~20 joke setups are remembered, and a joke you have seen recently is skipped. If every
  source fails, times out or only returns seen jokes, a joke bundled with the extension
  (`offline-jokes.js`) is shown instead, so the popup still works offline
- When a joke is fully shown, a "Copy" button copies "setup punchline" to the clipboard and says "Copied"
- The last joke is stored in `chrome.storage.local` with a timestamp; a joke from an earlier day (or an older record without one) is not restored
- The recent setups are stored as `recentSetups` (newest first, at most 20) in `chrome.storage.local`
- The daily joke setting is `dailyPopupEnabled` in `chrome.storage.local`; a missing value means off
- Only while it is on, `background.js` runs an hourly `chrome.alarms` check (plus one shortly after
  the browser starts) and opens `popup.html?daily=1` in its own window if today's joke hasn't been shown yet and the
  user is active and not in a fullscreen window; turning it off clears the alarms

## Permissions

- `alarms` - schedule the daily joke check, only when the user turns the daily joke on
- `idle` - check whether the user is active before the daily joke window opens, so it does not appear while they are away (no install warning)
- `storage` - remember the last joke, the date of the last daily popup and the daily joke setting
- `https://www.byjc.dev/*` - fetch jokes from the byjc API

The `Alt+Shift+J` shortcut is a manifest `commands` entry (`_execute_action`), not a permission. It is user-remappable at `chrome://extensions/shortcuts`.

The fallback APIs send `Access-Control-Allow-Origin: *`, so they don't need host permissions.
A weekly GitHub Actions run (`check-apis.yml`) calls every live source with an extension `Origin` and
opens an issue if one fails or a fallback stops sending a matching `Access-Control-Allow-Origin` (the byjc API is read through its host permission, so its header is only reported).

Requires Chrome 116 or newer (`minimum_chrome_version` in the manifest), because `jokes.js` uses `AbortSignal.any`. This is not a permission and shows no install warning.

## Development

The extension itself has no build step. Node 22.12+ is only needed for the dev tooling
(lint, tests, packaging); nothing in `node_modules/` ships.

```sh
npm install            # dev dependencies, including Chrome for Testing for the E2E suite
npm run lint           # ESLint
npm test               # unit tests (Vitest + jsdom)
npm run coverage       # unit tests with the 100% coverage gate; HTML report in coverage/
npm run typecheck      # tsc checkJs over the extension's own JS (JSDoc types, @types/chrome)
npm run e2e            # loads the unpacked extension in headless Chrome, joke APIs mocked
npm run check:package  # runs build.sh and checks the zip contents, version and icon sizes
npm run check:apis     # calls every live joke source once and checks its CORS header (weekly in CI, never on PRs)
```

`npm run check` runs lint, typecheck, coverage, the package check and the E2E suite against both the
source and the packaged build. Run it before you push.

### Load unpacked

1. Download or clone this repository
2. Open Chrome and go to `chrome://extensions/`
3. Enable "Developer mode" (toggle in top right)
4. Click "Load unpacked" and select this folder (the repo root runs the source as is), or select
   `dist/unpacked`, the packaged build that `npm run check:package` unzips from the release zip
5. The extension icon will appear in your toolbar

No build step is needed. The two libraries in `vendor/` are committed pre-built;
see `vendor/README.md` for versions and the command used to rebuild them.

`EXT_DIR=dist/unpacked npm run e2e` runs the E2E suite against the packaged build that
`check:package` unpacks.

CI (`.github/workflows/ci.yml`) runs lint, the type check, unit tests with coverage, the package check and
the E2E suite (source and packaged build) on pull requests and on pushes to `main`.

Dev dependencies are pinned exactly. Dependabot (`.github/dependabot.yml`) opens one grouped PR a month
for npm and one for GitHub Actions. After an update, run `npm audit`; fix in-range advisories with
`npm audit fix`, and never `npm audit fix --force`, which downgrades eslint to 9. Nothing here ships.

## Packaging and releases

CI uploads `jokesByJc-extension` (the zip) and the coverage report as artifacts on every run.
To build locally, run `./build.sh` (or `npm run check:package`). The zip is not committed; `*.zip` is ignored. Builds are reproducible: the same commit always gives the same zip bytes.

## Releasing

This is the one release checklist; `docs/context/release-web-store.md` keeps a short summary for
agents and `store/SUBMISSION.md` holds the listing text. The extension is already published, so
every release is an update to the existing Chrome Web Store item: never create a new item. Each
upload needs a higher `version` than the one published.

1. In a PR, make all of these changes, run `npm run check`, and merge to `main`:
   - bump `version` in `manifest.json`, and the number under "Version" below;
   - add a new top entry to `CHANGELOG.md` for that version;
   - update `store/SUBMISSION.md`: the version in its title line and its package links, and the
     listing text, permission justifications or asset list if they changed.

   `npm run check:package` fails if the manifest, the README "Version" number, the newest
   `CHANGELOG.md` entry and the `store/SUBMISSION.md` title do not all name the same version.
2. Tag the merge commit and push the tag. Pass the merge commit's SHA from `main` explicitly (a bare
   `git tag` tags the current HEAD, which may not be that commit):

   ```sh
   git tag -a vX.Y -m 'vX.Y' <merge-commit-sha> && git push origin vX.Y
   ```

3. `.github/workflows/release.yml` (triggered by `v*` tags) checks that the tag is `vX.Y[.Z]`, equals
   the manifest version and points at a commit reachable from `origin/main`, reruns the full CI
   checks, then publishes a GitHub release with `jokesByJc-vX.Y.zip` and its `.sha256`. Re-running
   it is safe.
4. The store upload is automatic when the repository variable `CWS_AUTO_PUBLISH` is `true`: a `store`
   job in the same workflow downloads the release zip, checks it against the checksum computed in
   that run and against the tag version, uploads it to the existing item and submits it for review
   (publish type `DEFAULT_PUBLISH`, so it goes live when approved). Re-running is safe: a version
   that is already in review or live is skipped. One-time setup and failure recovery are in
   `docs/context/release-web-store.md`.
5. If `CWS_AUTO_PUBLISH` is not `true`, or the `store` job fails, upload by hand: download the zip
   and its `.sha256` from the GitHub release, check it (`sha256sum -c jokesByJc-vX.Y.zip.sha256`,
   in the folder holding both), and upload the zip as-is on the listing's Package tab ("Upload new
   package") in the Chrome Web Store developer dashboard, then submit for review. Do not rebuild it
   or zip the repo folder. Review can take days. If the listing text, permissions or screenshots
   changed, enter them by hand from `store/SUBMISSION.md`.

## Store assets

`store/` holds the Chrome Web Store listing assets (screenshots, promo tile, marquee) and the
scripts that generate them and the icons. None of it ships in the extension zip; see
`store/README.md`.

## Code layout

- `background.js` - service worker (ES module): hourly `chrome.alarms` check (only when the daily joke is turned on) that opens the daily popup window
- `storage-keys.js` - storage key names and the date helper shared by `popup.js` and `background.js` (no `chrome` calls)
- `popup.js` - caching, the typewriter and the button flow; calls named animation states
- `jokes.js` - joke sources, response parsing, validation and the fetch chain (shared with `scripts/check-apis.mjs`)
- `offline-jokes.js` - bundled two-part jokes, the last resort when no remote source gives an unseen joke
- `motion.js` - all popup animation (`playState("intro" | "thinking" | "again" | "setup" | "cue" | "punch" | "error")`)
- `vendor/motion-mini.js` - [Motion](https://motion.dev) `animate` (mini), `spring`, `stagger`
- `vendor/confetti.js` - [canvas-confetti](https://github.com/catdad/canvas-confetti), loaded only when the punchline lands
- `tests/unit/` - Vitest unit tests with an in-memory `chrome.*` mock; `tests/e2e/` - Puppeteer tests

## Tech Stack

- Manifest V3 Chrome Extension
- Vanilla JavaScript (ES modules)
- CSS3
- Motion (mini) and canvas-confetti, vendored

## Version

4.5

The history of every release is in [CHANGELOG.md](CHANGELOG.md). It is a repo document and is not shipped in the extension zip.
