# Dev tooling, tests and CI

Node 22.12+ is needed only for dev tooling; nothing in `node_modules/` ships. Commands are listed in `README.md` ("Development"); do not install or run them unless the task needs it.

## Scripts (`package.json`)
- `npm run lint`: ESLint (`eslint.config.js`). background.js has its own block (service-worker + webextensions globals, no browser globals); shipped JS also gets eqeqeq, prefer-const, no-var and a ban on `innerHTML`/`outerHTML`.
- `npm test`: Vitest with jsdom (`vitest.config.js`), tests in `tests/unit/`, an in-memory `chrome.*` mock in `tests/unit/chrome-mock.js`, setup in `tests/unit/setup.js`.
- `npm run coverage`: same tests with a hard 100% gate on lines, functions, statements and branches, for `background.js`, `storage-keys.js`, `popup.js`, `motion.js`, `jokes.js` and `offline-jokes.js` only (not `vendor/`). New code in those files needs tests that keep it at 100%.
- `npm run e2e`: Puppeteer suite in `tests/e2e/` (`harness.mjs`, `popup.e2e.test.mjs`) loading the unpacked extension in headless Chrome with joke APIs mocked. `EXT_DIR=dist/unpacked npm run e2e` runs it against the packaged build.
- `npm run typecheck`: `tsc -p jsconfig.json` with `checkJs` over background.js, storage-keys.js, popup.js, jokes.js, motion.js and offline-jokes.js (non-strict: no implicit-any or null checks; types are JSDoc only). `vendor/*.d.ts` stub the minified vendor bundles; they are dev-only and not packaged. Runs in the CI lint job.
- `npm run check`: lint, typecheck, coverage, check:package, e2e, then e2e against `dist/unpacked`. The pre-push command.
- `npm run check:package`: runs `build.sh` and verifies zip contents, that manifest and README versions match, that icon pixel sizes match their manifest keys, that every shipped first-party `.js` is in the vitest coverage include, and that CSS `url(...)` and quoted `images/...` paths point at packaged files (`scripts/check-package.mjs`; scanners in `scripts/package-guards.mjs`, unit-tested).
- `npm run check:apis`: calls each live joke source once and asserts that it answers an extension `Origin` (`scripts/cors-check.mjs`, unit-tested against a local stub server) with a matching `Access-Control-Allow-Origin` (`scripts/check-apis.mjs`). Outside the coverage gate and not part of `npm run check` or PR CI; run it by hand or from the weekly workflow below.

## CI (`.github/workflows/ci.yml`)
Runs lint, the type check, unit tests with coverage, the package check and the E2E suite (source and packaged build) on pull requests and pushes to `main`. It uploads the zip and coverage report as artifacts. Actions are pinned by commit SHA.

## Scheduled API check (`.github/workflows/check-apis.yml`)
Runs `check:apis` every Monday (and on manual dispatch), never on pull requests. The check step is `continue-on-error`, so the run is not blocked by a third-party outage; on failure a later step opens one issue titled "Joke API check failed" or comments on the open one. Permissions are `contents: read` and, on the job only, `issues: write`. Actions are pinned by commit SHA.

## Dependency note
Dev dependencies are pinned exactly; there is no `overrides` block any more (eslint 10.16 pulls a patched minimatch). `.github/dependabot.yml` groups npm and github-actions updates monthly. Fix advisories with `npm audit fix` (in range); never `npm audit fix --force`, which downgrades eslint. Dev-only: nothing here ships.

## DFWSC stack (`.dfwsc/`)
The repo carries the dfwsc-stack agent tooling: `.dfwsc/`, `.claude/`, `.opencode/`, `.codex/`, `.agents/` and `opencode.json`. These files are installer-owned: update them by re-running `dfwsc-stack init`, not by hand. `.dfwsc/config.json` is project-owned and lists the checks `dfwsc-stack verify` runs: `npm run lint`, `npm run coverage` and `npm run build`. ESLint ignores the five stack directories (`eslint.config.js`), and `build.sh` packages from an allowlist, so none of it ships in the extension zip. With `safety.requireVerificationBeforePush` on, a push or a new PR from an agent session is blocked until `dfwsc-stack verify` has passed on the current clean commit.
