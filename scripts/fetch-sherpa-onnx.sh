#!/usr/bin/env bash
# Downloads the prebuilt static sherpa-onnx libraries (speaker separation,
# includes onnxruntime) with a pinned SHA-256 and puts the archive where the
# sherpa-onnx-sys build script looks for it (SHERPA_ONNX_ARCHIVE_DIR, set in
# src-tauri/.cargo/config.toml). Without this, the build script would download
# the archive itself, unverified.
#
# The version must match the sherpa-onnx crate in src-tauri/Cargo.toml.
# New version: update VERSION and the SHA-256 per platform from the GitHub
# release (asset "digest"), then run the script again.
#
# Usage: scripts/fetch-sherpa-onnx.sh
set -euo pipefail

VERSION="2.0.4"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/src-tauri/vendor/sherpa-onnx"
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"

case "$TRIPLE" in
  aarch64-apple-darwin)
    NAME="sherpa-onnx-v${VERSION}-osx-arm64-static-lib.tar.bz2"
    SHA256="9ad41dac6b0dec78a6750a494eb596c9eadce91e0f232bfe1b361b1ced7cd25e"
    ;;
  *)
    echo "Für $TRIPLE ist noch keine Prüfsumme hinterlegt (siehe #20, #21, #22)." >&2
    exit 1
    ;;
esac

URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/v${VERSION}/${NAME}"
mkdir -p "$OUT"
FILE="$OUT/$NAME"

check() { echo "$SHA256  $1" | shasum -a 256 -c --status; }

if [[ -f "$FILE" ]] && check "$FILE"; then
  echo "sherpa-onnx $VERSION ist schon vorhanden."
  exit 0
fi

echo "Lade sherpa-onnx $VERSION (ca. 23 MB) …"
curl -fL --retry 3 -o "$FILE.part" "$URL"
if ! check "$FILE.part"; then
  rm -f "$FILE.part"
  echo "Prüfsumme stimmt nicht. Das Archiv wurde verworfen." >&2
  exit 1
fi
mv "$FILE.part" "$FILE"
echo "sherpa-onnx $VERSION liegt in ${OUT#$ROOT/}."
