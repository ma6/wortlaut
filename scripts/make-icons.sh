#!/usr/bin/env bash
# Generates all app icons from the SVG sources in src-tauri/icons/source/.
#
# - wortlaut.svg (with the usual macOS margin around the rounded square):
#   macOS (icon.icns) and the PNGs used by Linux and by `tauri dev`.
# - wortlaut-full.svg (no margin): Windows (icon.ico, Square*Logo, StoreLogo),
#   where icons fill their area.
#
# Usage: scripts/make-icons.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ICONS="$ROOT/src-tauri/icons"
SOURCE="$ICONS/source"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

cd "$ROOT"
npx tauri icon "$SOURCE/wortlaut.svg" -o "$ICONS" >/dev/null 2>&1
npx tauri icon "$SOURCE/wortlaut-full.svg" -o "$TMP" >/dev/null 2>&1
cp "$TMP/icon.ico" "$TMP"/Square*Logo.png "$TMP/StoreLogo.png" "$ICONS/"

# No mobile version.
rm -rf "$ICONS/android" "$ICONS/ios"
echo "Icons erzeugt in ${ICONS#$ROOT/}."
