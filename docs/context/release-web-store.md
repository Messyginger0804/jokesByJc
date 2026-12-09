# Releasing and Chrome Web Store

The extension is already published on the Chrome Web Store. Updates go to the existing listing; never create a new item. The upload is automatic on a release tag when `CWS_AUTO_PUBLISH` is enabled (see "Automatic store upload" below); otherwise, and as the fallback when that job fails, it is manual.

## Ship a release
The canonical checklist is "Releasing" in `README.md`; follow it and do not copy its steps here. Summary for agents:
- One PR bumps `manifest.json` `version`, the README "Version" number, adds the top `CHANGELOG.md` entry, and updates the `store/SUBMISSION.md` title version (and its listing text, permissions or assets if they changed). `npm run check:package` fails when any of the four disagree. Each upload must be a higher version than the published one.
- After merge, tag the merge commit by SHA and push the tag; `.github/workflows/release.yml` (triggered by `v*` tags) validates the tag (matches the manifest, reachable from `origin/main`), reruns full CI, runs `build.sh` and publishes the GitHub release with the zip and a `.sha256`. The publish step is idempotent (a re-run re-uploads with `--clobber` and publishes a leftover draft). The tag-time CI run duplicates the push-to-main run on purpose: it gates the exact tagged commit.
- With `CWS_AUTO_PUBLISH` set to `true` the `store` job uploads that zip and submits it. Otherwise, or if that job fails, upload the release zip as-is on the existing item's Package tab ("Upload new package"), never a local rebuild, and submit for review by hand. Agents never tag, release or upload without being asked.

## Packaging
`build.sh` zips an explicit allowlist of runtime files into `jokesByJc-extension.zip`. Tests, scripts, `store/` and docs never ship. The zip is reproducible: files are staged in a temp dir with fixed modes and mtimes (`SOURCE_DATE_EPOCH`, default the last commit time, or 1980-01-01 when there is no git metadata; `TZ` is pinned to UTC), listed in sorted order and zipped with `zip -X`, so a rebuild of the same commit is byte-identical (the release rebuild matches the zip CI tested). Touching a source file does not change the hash; changing the commit does.

## Store assets (`store/`)
Screenshots (1280x800), promo tiles and icon sources live in `store/` with the scripts that render them (`store/scripts/render-store-assets.mjs`, `store/scripts/make_icons.py`); see `store/README.md`. Images must be 24-bit PNG without alpha. Icons in `icons/` must be real 16, 48 and 128 pixel sizes (v4.3 fixed 32 px images the store rejected).

## Version, description and changelog
Current version 4.5. The release history lives in `CHANGELOG.md` (repo doc, not shipped: `build.sh` packages an allowlist). The manifest `description` (the store summary, max 132 chars) is the text drafted in `store/SUBMISSION.md`, and `homepage_url` is `https://www.byjc.dev`; changing either means a new version. The store listing URL and item ID are recorded in `store/SUBMISSION.md`.

## Automatic store upload
`release.yml` has a `store` job (`needs: [verify-tag, release]`) that runs only when the repository variable `CWS_AUTO_PUBLISH` is `true`; unset, the release ends at the GitHub release as before. A failed store job leaves the GitHub release intact.
- The job runs in the `chrome-web-store` environment with `contents: read` and `id-token: write`, under `concurrency: cws-publish` with `cancel-in-progress: false` (GitHub keeps one running and one pending job per group, and a newer pending run replaces an older pending one; only a running upload is protected), 15 minute timeout. It downloads `jokesByJc-<tag>.zip`, compares its sha256 to the `release` job's output (not to the `.sha256` asset), asserts the zip's `manifest.json` version equals the tag, gets a 15 minute access token with `google-github-actions/auth` (pinned by SHA; keyless, no stored key), then runs `scripts/publish-cws.mjs publish <zip> <version>`.
- `scripts/publish-cws.mjs` is a thin CLI over `scripts/cws-publish-lib.mjs` (Chrome Web Store API v2: `:upload`, `:fetchStatus`, `:publish` with `DEFAULT_PUBLISH`). Preflight, from `fetchStatus`:
  - the expected version (from the zip) is already PENDING_REVIEW, PUBLISHED or PUBLISHED_TO_TESTERS: exit 0, nothing to do (so re-runs are safe);
  - STAGED at that version: a `::warning::` and exit 0 (approved; publish it in the dashboard);
  - the published version is the same or higher: exit 1 (bump the version);
  - a different version is PENDING_REVIEW: exit 1 (cancel it in the dashboard first);
  - otherwise upload (polling every 5 s, up to 5 min, while IN_PROGRESS), check the response `crxVersion` when present, then publish.
  Versions compare numerically with zero padding (4.5 equals 4.5.0). Only `fetchStatus` is retried (5xx and network errors, 3 tries); upload and publish never are. Every request has a timeout (30 s, upload 120 s). The token is masked in all log output.
- `.github/workflows/cws-check.yml` (`workflow_dispatch`, main only) runs `scripts/publish-cws.mjs check` with the read-only scope: it proves the token, the IDs and the service-account link without uploading anything. Run it after setup and before the first tag.

### Trust model (the owner's Google and GitHub setup must match)
- No long-lived Google credential exists. GitHub OIDC goes to a Workload Identity pool provider, which impersonates a service account that is linked in the Chrome Web Store dashboard (Account > service account).
- Provider attribute mapping: `google.subject`, `attribute.repository_id`, `attribute.repository_owner_id`, `attribute.ref`, `attribute.workflow_ref`, `attribute.environment`.
- Provider attribute condition: `assertion.repository_id == '890109712' && assertion.repository_owner_id == '113396637' && assertion.environment == 'chrome-web-store' && ((assertion.workflow_ref.startsWith('Messyginger0804/jokesByJc/.github/workflows/release.yml@refs/tags/v')) || assertion.workflow_ref == 'Messyginger0804/jokesByJc/.github/workflows/cws-check.yml@refs/heads/main')`.
- Grant `roles/iam.workloadIdentityUser` on the service account to the principalSet for `attribute.repository_id/890109712`. The service account needs no project roles.
- Enable these APIs in the Google project: `chromewebstore.googleapis.com`, `iamcredentials.googleapis.com`, `sts.googleapis.com`.
- GitHub environment `chrome-web-store`: deployment branches and tags limited to branch `main` and tags `v*`. No required reviewer (the tag push is the decision). **Required:** a tag ruleset on `v*` so that only the owner or admins can create, update or delete those tags. A workflow file is taken from the tagged commit, so anyone who can push a `v*` tag on a branch commit could ship a `release.yml` without the `verify-tag` job, and the Google condition cannot check that the commit is on main (it only sees the workflow ref).
- Repository variables (Settings > Variables; none are committed): `CWS_AUTO_PUBLISH` (`true` to enable), `CWS_PUBLISHER_ID`, `CWS_ITEM_ID`, `CWS_WIF_PROVIDER` (full provider resource name), `CWS_SERVICE_ACCOUNT` (service account email).

### Failure modes and recovery
- Version already in review or live: the job exits 0 without uploading. A different version in review: the job fails; cancel that submission in the dashboard, then re-run the failed job.
- Rejected: fix the cause, bump the version, merge, tag again (a rejected version cannot be re-uploaded under the same number).
- Staged: the job warns and exits 0; open the dashboard and publish the staged version.
- Job failed after the upload but before the publish: re-run the failed job. The preflight sees no submission at that version, uploads again (replacing the draft) and publishes. If it keeps failing, submit the draft from the dashboard.
- A queued store run replaced by a newer pending one shows as cancelled: re-run that tag's release workflow (the preflight makes it safe).
- Any other store job failure: the GitHub release is intact; use the manual upload (README "Releasing").
- Auth or ID problems show up as an HTTP 401/403 or an auth step error; run the CWS check workflow to isolate them.
- The real store API and the token exchange can only be exercised with the owner's credentials; the unit tests cover the logic offline.
