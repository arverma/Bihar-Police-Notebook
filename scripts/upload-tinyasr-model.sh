#!/usr/bin/env bash
# Upload the TinyASR Hindi model to our Cloudflare R2 bucket (one-time, and again whenever
# MODEL_REVISION in editor/js/tinyasr/config.js changes).
#
#   scripts/upload-tinyasr-model.sh <bucket>
#
# Needs: wrangler logged in to the Cloudflare account that owns the bucket
# (`npx wrangler login`), curl, shasum. The object path must match config.js:
#   tinyasr/<MODEL_REVISION>/hi-mr-ur.tzf.gz
# After uploading, set MODEL_CDN_BASE in editor/js/tinyasr/config.js to the bucket's
# public URL (custom domain recommended) and apply scripts/r2-cors.json to the bucket.
set -euo pipefail

BUCKET="${1:?usage: $0 <r2-bucket-name>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIG="$ROOT/editor/js/tinyasr/config.js"

REVISION="$(sed -n "s/^export const MODEL_REVISION = '\([0-9a-f]*\)';.*/\1/p" "$CONFIG")"
EXPECTED_SHA="$(sed -n "s/^ *sha256: '\([0-9a-f]\{64\}\)',/\1/p" "$CONFIG" | head -1)"
[ -n "$REVISION" ] && [ -n "$EXPECTED_SHA" ] || { echo "could not read revision/sha from $CONFIG" >&2; exit 1; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FILE=hi-mr-ur.tzf.gz
echo "Downloading $FILE @ $REVISION from Hugging Face…"
curl -fL --progress-bar -o "$TMP/$FILE" \
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/$REVISION/models/$FILE"

# config.js pins the SHA-256 of the DECOMPRESSED model (the browser checks the same).
ACTUAL_SHA="$(gunzip -c "$TMP/$FILE" | shasum -a 256 | cut -d' ' -f1)"
if [ "$ACTUAL_SHA" != "$EXPECTED_SHA" ]; then
  echo "checksum mismatch: expected $EXPECTED_SHA, got $ACTUAL_SHA" >&2
  exit 1
fi
echo "Checksum OK."

npx --yes wrangler r2 object put "$BUCKET/tinyasr/$REVISION/$FILE" \
  --file "$TMP/$FILE" \
  --content-type application/gzip \
  --cache-control "public, max-age=31536000, immutable" \
  --remote

echo "Uploaded. Public path: tinyasr/$REVISION/$FILE"
