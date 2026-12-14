#!/usr/bin/env bash
# Downloads ONNX Runtime (MIT) for the name recognition (#12) with a pinned
# SHA-256 and puts libonnxruntime.dylib where the app loads it from:
# src-tauri/vendor/onnxruntime/ (development) and, via
# bundle.macOS.frameworks, Contents/Frameworks in the app. The licence
# texts go to src-tauri/licenses/onnxruntime/.
#
# The version must match what the ort crate expects (ort 2.0.0-rc.9:
# ONNX Runtime 1.20). It is loaded at run time, not linked: sherpa-onnx
# already links its own copy statically.
#
# Usage: scripts/fetch-onnxruntime.sh
set -euo pipefail

VERSION="1.20.1"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/src-tauri/vendor/onnxruntime"
LICENSE_DIR="$ROOT/src-tauri/licenses/onnxruntime"
TRIPLE="$(rustc -vV | sed -n 's/^host: //p')"

case "$TRIPLE" in
  aarch64-apple-darwin)
    NAME="onnxruntime-osx-arm64-${VERSION}"
    SHA256="b678fc3c2354c771fea4fba420edeccfba205140088334df801e7fc40e83a57a"
    LIB="lib/libonnxruntime.${VERSION}.dylib"
    ;;
  *)
    echo "Für $TRIPLE ist noch keine Prüfsumme hinterlegt (siehe #20, #21, #22)." >&2
    exit 1
    ;;
esac

URL="https://github.com/microsoft/onnxruntime/releases/download/v${VERSION}/${NAME}.tgz"
mkdir -p "$OUT" "$LICENSE_DIR"
TARGET="$OUT/libonnxruntime.dylib"
STAMP="$OUT/VERSION"

if [[ -f "$TARGET" && -f "$STAMP" && "$(cat "$STAMP")" == "$VERSION" ]]; then
  echo "ONNX Runtime $VERSION ist schon vorhanden."
  exit 0
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "Lade ONNX Runtime $VERSION (ca. 8 MB) …"
curl -fL --retry 3 -o "$WORK/ort.tgz" "$URL"
if ! echo "$SHA256  $WORK/ort.tgz" | shasum -a 256 -c --status; then
  echo "Prüfsumme stimmt nicht. Das Archiv wurde verworfen." >&2
  exit 1
fi
tar -xzf "$WORK/ort.tgz" -C "$WORK"
cp "$WORK/$NAME/$LIB" "$TARGET"
cp "$WORK/$NAME/LICENSE" "$LICENSE_DIR/LICENSE"
cp "$WORK/$NAME/ThirdPartyNotices.txt" "$LICENSE_DIR/ThirdPartyNotices.txt"
echo "$VERSION" > "$STAMP"
echo "ONNX Runtime $VERSION liegt in ${OUT#$ROOT/}."
