# Changelog

All notable changes to Jokes By JC. The newest entry comes first, and its version must match
`manifest.json` (`npm run check:package` checks this). How to release: see "Releasing" in
[README.md](README.md).

## 4.5

### Features
- Works offline: when every joke source fails, times out or only returns jokes you have just seen, a joke bundled with the extension is shown instead.
- Jokes you saw recently are skipped: the opening lines of the last 20 jokes are remembered on your device.
- A "Copy" button appears once a joke is fully shown and copies it to the clipboard.
- The daily joke window now starts fresh at the intro. A joke you already saw in the toolbar popup today counts as the day's joke, and a joke from an earlier day is no longer restored.
- The daily window is skipped, and tried again at the next hourly check, while you are idle or your screen is locked, or the focused window is fullscreen (adds the `idle` permission, which shows no install warning).
- The daily joke checkbox is disabled until your saved choice is read, and confirms the change (or reports a failed save) under the box.
- The setup stays on screen while the punchline is typed after it, matching what you see when you reopen the popup.
- Question jokes ("How do you ... bouncy. You use ...") are split at the first sentence-ending period so the answer is not given away.
- Click the speech bubble, or press Enter, to finish typing at once.
- Open the popup from the keyboard with `Alt+Shift+J` (change it at `chrome://extensions/shortcuts`); no new permission.
- Requires Chrome 116 or newer, because the joke fetch uses `AbortSignal.any`.
- The store summary is reworded ("Need a laugh? A cartoon pal tells you a joke..."), and the manifest links to www.byjc.dev.

### Accessibility
- Each finished line is announced once by a hidden live region, instead of letter by letter.
- The popup opens with "Yes" (or the first button) focused, and a button keeps focus while a joke loads.
- Only the "Thinking..." line is dimmed; joke text keeps full contrast.
- Dark colour scheme declared for the popup; only the avatar tilts toward the pointer, the joke text stays flat.

### Fixes
- Dropped the Misc category from the JokeAPI request so it returns puns only.
- Skip abbreviations when splitting question jokes, and ignore a held Enter key.
- Avatar poses are now lossless WebP files, a smaller package.

### Tooling, CI and tests
- Release workflow: the tag must be on `main`, re-running the publish step is safe, and the zip is reproducible (the same commit gives the same bytes).
- Weekly `check:apis` run calls every live joke source with an extension `Origin`, checks its CORS header and opens an issue on failure.
- Dependencies updated and pinned, stricter lint, type check (`tsc` over the extension's JS), `npm run check`, Dependabot config, and package guards for coverage drift, missing asset references and version drift (the newest changelog entry and the `store/SUBMISSION.md` title must match the manifest).
- `check:package` fails when `minimum_chrome_version` is missing or below 116.
- New unit and end-to-end tests: the daily toggle, Chrome restart on the same profile, day rollover, and e2e browsers cleaned up after each test.
- Context docs for contributors and the dfwsc-stack tooling files.

## 4.4

- The once-a-day joke window is now opt-in and off by default; turn it on with the checkbox in the popup.

## 4.3

- New toolbar and store icons drawn at their real sizes (16, 48 and 128; the old 48 and 128 were 32 px images).
- Chrome Web Store screenshots and promo images under `store/`.

## 4.2

- Animated popup (Motion mini + canvas-confetti, honours reduced motion).
- Reliability fixes.
- A new transparent SVG DFWSC logo (replaces the 240 KB JPG).
