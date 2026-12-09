# Dev tooling, tests and CI

Node 22.12+ is needed only for dev tooling; nothing in `node_modules/` ships. Commands are listed in `README.md` ("Development"); do not install or run them unless the task needs it.

## Scripts (`package.json`)
- `npm run lint`: ESLint (`eslint.config.js`). background.js has its own block (service-worker + webextensions globals, no browser globals); shipped JS also gets eqeqeq, prefer-const, no-var and a ban on `innerHTML`/`outerHTML`.
- `npm test`: Vitest with jsdom (`vitest.config.js`), tests in `tests/unit/`, an in-memory `chrome.*` mock in `tests/unit/chrome-mock.js`, setup in `tests/unit/setup.js`.
- `npm run coverage`: same tests with a hard 100% gate on lines, functions, statements and branches, for `background.js`, `storage-keys.js`, `popup.js`, `motion.js`, `jokes.js` and `offline-jokes.js` only (not `vendor/`). New code in those files needs tests that keep it at 100%.
- `npm run e2e`: Puppeteer suite in `tests/e2e/` (`harness.mjs`, `popup.e2e.test.mjs`) loading the unpacked extension in headless Chrome with joke APIs mocked. `EXT_DIR=dist/unpacked npm run e2e` runs it against the packaged build. Each test has its own 60 s cap (`TEST_TIMEOUT_MS` in the harness, applied by the `it` wrapper in the e2e file), so a hung test fails alone and the rest of the file still runs. The script also passes `--test-timeout=300000` as a per-file hang guard: under `node --test` each file is itself a test in the parent, so that flag caps the whole file (about 60 s on CI today); 300 s leaves headroom for a slow runner.
- `npm run typecheck`: `tsc -p jsconfig.json` with `checkJs` over background.js, storage-keys.js, popup.js, jokes.js, motion.js and offline-jokes.js (non-strict: no implicit-any or null checks; types are JSDoc only). `vendor/*.d.ts` stub the minified vendor bundles; they are dev-only and not packaged. Runs in the CI lint job.
- `npm run check`: lint, typecheck, coverage, check:package, e2e, then e2e against `dist/unpacked`. The pre-push command.
- `npm run check:package`: runs `build.sh` and verifies zip contents, that the manifest, README "Version", newest `CHANGELOG.md` entry and `store/SUBMISSION.md` title versions all match, that icon pixel sizes match their manifest keys, that every shipped first-party `.js` is in the vitest coverage include, and that CSS `url(...)` and quoted `images/...` paths point at packaged files (`scripts/check-package.mjs`; scanners in `scripts/package-guards.mjs`, unit-tested; relative imports and html `src`/`href` accept single or double quotes and bare `import "./x.js"`).
- `npm run check:apis`: calls each live joke source once and asserts that it answers an extension `Origin` (`scripts/cors-check.mjs`, unit-tested against a local stub server) with a matching `Access-Control-Allow-Origin` (`scripts/check-apis.mjs`). Outside the coverage gate and not part of `npm run check` or PR CI; run it by hand or from the weekly workflow below.

## E2E conventions (`tests/e2e/`)
- Each test gets its own profile (`withExtension`). To simulate a browser restart, wrap the test in `withProfile(async (userDataDir) => ...)` and call `launch({ userDataDir })` once per launch; `close()` keeps a caller-owned profile and `withProfile` removes it afterwards.
- The harness tracks every browser and temp profile it opens; the e2e file runs `afterEach(cleanupAll)` so a test that timed out (node:test fails it but does not stop its body) or failed cannot leak a Chrome process or profile folder into the next test.
- Chrome fires `runtime.onStartup` only for extensions that were already installed when the profile started; `--load-extension` reinstalls the unpacked extension on every launch, so a relaunch runs `onInstalled` (which re-syncs the alarm from the stored setting) and never `onStartup`. The restart test therefore covers the persisted setting, the re-created alarm and `lastPopupDate`; the `onStartup` handler itself is covered by the unit tests. Stopping the service worker mid-session is not covered.
- Wait for signals, not time: `waitForAlarm(worker, name, { present, timeout })` polls with a deadline. For "the worker opened nothing" use `watchOwedCheck(worker)`, which resolves once the worker has read `lastPopupDate` and the code between that read and the idle query (a precursor of `windows.create`) has run, then reports the idle-query and window counts. The one remaining fixed sleep is the fresh-install "no alarm" check, where onInstalled writes nothing to wait on.
- The hung-source test asserts only the lower bound (it waited for the 5 s timeout) and gives the fallback a generous deadline; there is no upper wall-clock bound.
- Unit tests for day rollover and local midnight fake only `Date` (`vi.useFakeTimers({ toFake: ["Date"] })`) so promises and `flush()` keep working.

## CI (`.github/workflows/ci.yml`)
Runs lint, the type check, unit tests with coverage, the package check and the E2E suite (source and packaged build) on pull requests and pushes to `main`. It uploads the zip and coverage report as artifacts. Actions are pinned by commit SHA.

## Scheduled API check (`.github/workflows/check-apis.yml`)
Runs `check:apis` every Monday (and on manual dispatch), never on pull requests. The check step is `continue-on-error`, so the run is not blocked by a third-party outage; on failure a later step opens one issue titled "Joke API check failed" or comments on the open one. Permissions are `contents: read` and, on the job only, `issues: write`. Actions are pinned by commit SHA.

## Dependency note
Dev dependencies are pinned exactly; there is no `overrides` block any more (eslint 10.16 pulls a patched minimatch). `.github/dependabot.yml` groups npm and github-actions updates monthly. Fix advisories with `npm audit fix` (in range); never `npm audit fix --force`, which downgrades eslint. Dev-only: nothing here ships.

## DFWSC stack (`.dfwsc/`)
The repo carries the dfwsc-stack agent tooling: `.dfwsc/`, `.claude/`, `.opencode/`, `.codex/`, `.agents/` and `opencode.json`. These files are installer-owned: update them by re-running `dfwsc-stack init`, not by hand. `.dfwsc/config.json` is project-owned and lists the checks `dfwsc-stack verify` runs: `npm run lint`, `npm run coverage` and `npm run build`. ESLint ignores the five stack directories (`eslint.config.js`), and `build.sh` packages from an allowlist, so none of it ships in the extension zip. With `safety.requireVerificationBeforePush` on, a push or a new PR from an agent session is blocked until `dfwsc-stack verify` has passed on the current clean commit.
