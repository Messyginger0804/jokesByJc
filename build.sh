#!/usr/bin/env sh
# Packages the extension for the Chrome Web Store.
# Allowlist of runtime files only: no .git, node_modules, tests, scripts, docs or editor settings.
# The zip is reproducible: the same commit gives the same bytes. Files are staged in a temp
# dir with fixed mtimes and modes, listed in sorted order, and zipped with no extra attributes.
# SOURCE_DATE_EPOCH overrides the timestamp (default: the last commit time).
# npm run check:package verifies the result.
set -eu
cd "$(dirname "$0")"

OUT="jokesByJc-extension.zip"
EPOCH="${SOURCE_DATE_EPOCH:-$(git log -1 --format=%ct)}"
ROOT="$PWD"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

for p in \
  manifest.json \
  background.js \
  popup.html \
  popup.js \
  jokes.js \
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
find "$STAGE" -exec touch -h -d "@$EPOCH" {} +

rm -f "$ROOT/$OUT"
cd "$STAGE"
# vendor/ itself is not listed (only its allowlisted files), matching the previous zip.
find . -mindepth 1 | sed 's|^\./||' | grep -vx 'vendor' | LC_ALL=C sort | zip -X -@ "$ROOT/$OUT"
cd "$ROOT"
unzip -l "$OUT"
