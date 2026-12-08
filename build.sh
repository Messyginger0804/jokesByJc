#!/usr/bin/env sh
# Packages the extension for the Chrome Web Store.
# Allowlist of runtime files only: no .git, node_modules, tests, scripts, docs or editor settings.
# The zip is reproducible: the same commit gives the same bytes. Files are staged in a temp
# dir with fixed mtimes and modes, listed in sorted order, and zipped with no extra attributes.
# SOURCE_DATE_EPOCH overrides the timestamp (default: the last commit time, or 1980-01-01 without git).
# npm run check:package verifies the result.
set -eu
# zip stores DOS timestamps in local time; pin the zone so the bytes do not depend on the machine.
export TZ=UTC
cd "$(dirname "$0")"

OUT="jokesByJc-extension.zip"
# Without git metadata (a downloaded source archive) fall back to 1980-01-01, the zip epoch.
EPOCH="${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct 2>/dev/null || echo 315532800)}"
ROOT="$PWD"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

for p in \
  manifest.json \
  background.js \
  storage-keys.js \
  popup.html \
  popup.js \
  jokes.js \
  offline-jokes.js \
  motion.js \
  vendor/motion-mini.js \
  vendor/confetti.js \
  vendor/licenses \
  styles.css \
  ad.css \
  icons \
  images; do
  mkdir -p "$STAGE/$(dirname "$p")"
  cp -R "$p" "$STAGE/$p"
done

find "$STAGE" -name '.DS_Store' -delete
find "$STAGE" -type d -exec chmod 755 {} +
find "$STAGE" -type f -exec chmod 644 {} +
# POSIX touch -t; the stamp comes from GNU date -d, falling back to BSD date -r.
STAMP="$(date -u -d "@$EPOCH" +%Y%m%d%H%M.%S 2>/dev/null || date -u -r "$EPOCH" +%Y%m%d%H%M.%S)"
find "$STAGE" -exec touch -h -t "$STAMP" {} +

rm -f "$ROOT/$OUT"
cd "$STAGE"
# vendor/ itself is not listed (only its allowlisted files), matching the previous zip.
find . -mindepth 1 | sed 's|^\./||' | grep -vx 'vendor' | LC_ALL=C sort | zip -X -@ "$ROOT/$OUT"
cd "$ROOT"
unzip -l "$OUT"
