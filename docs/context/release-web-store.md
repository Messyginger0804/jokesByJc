# Releasing and Chrome Web Store

The extension is already published on the Chrome Web Store. Updates go to the existing listing; never create a new item. The dashboard cannot be scripted from this repo, so the upload is manual.

## Ship a release
The canonical checklist is "Releasing" in `README.md`; follow it and do not copy its steps here. Summary for agents:
- One PR bumps `manifest.json` `version`, the README "Version" number, adds the top `CHANGELOG.md` entry, and updates the `store/SUBMISSION.md` title version (and its listing text, permissions or assets if they changed). `npm run check:package` fails when any of the four disagree. Each upload must be a higher version than the published one.
- After merge, tag the merge commit by SHA and push the tag; `.github/workflows/release.yml` (triggered by `v*` tags) validates the tag (matches the manifest, reachable from `origin/main`), reruns full CI, runs `build.sh` and publishes the GitHub release with the zip and a `.sha256`. The publish step is idempotent (a re-run re-uploads with `--clobber` and publishes a leftover draft). The tag-time CI run duplicates the push-to-main run on purpose: it gates the exact tagged commit.
- Upload that release zip as-is on the existing item's Package tab ("Upload new package"), never a local rebuild, and submit for review by hand. Agents never tag, release or upload without being asked.

## Packaging
`build.sh` zips an explicit allowlist of runtime files into `jokesByJc-extension.zip`. Tests, scripts, `store/` and docs never ship. The zip is reproducible: files are staged in a temp dir with fixed modes and mtimes (`SOURCE_DATE_EPOCH`, default the last commit time, or 1980-01-01 when there is no git metadata; `TZ` is pinned to UTC), listed in sorted order and zipped with `zip -X`, so a rebuild of the same commit is byte-identical (the release rebuild matches the zip CI tested). Touching a source file does not change the hash; changing the commit does.

## Store assets (`store/`)
Screenshots (1280x800), promo tiles and icon sources live in `store/` with the scripts that render them (`store/scripts/render-store-assets.mjs`, `store/scripts/make_icons.py`); see `store/README.md`. Images must be 24-bit PNG without alpha. Icons in `icons/` must be real 16, 48 and 128 pixel sizes (v4.3 fixed 32 px images the store rejected).

## Version, description and changelog
Current version 4.5. The release history lives in `CHANGELOG.md` (repo doc, not shipped: `build.sh` packages an allowlist). The manifest `description` (the store summary, max 132 chars) is the text drafted in `store/SUBMISSION.md`, and `homepage_url` is `https://www.byjc.dev`; changing either means a new version. The store listing URL and item ID are recorded in `store/SUBMISSION.md`.
