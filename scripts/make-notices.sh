#!/usr/bin/env bash
# Writes THIRD_PARTY_NOTICES.md: the licences of everything the app ships.
# Rust crates via cargo-about (src-tauri/about.toml, about.hbs), npm packages
# via license-checker (production only), fixed entries for whisper.cpp,
# ONNX Runtime, ffmpeg and the models. The file is checked in and bundled;
# scripts/check-licenses.sh warns when the lock files changed since.
#
# Needs: cargo-about (cargo install cargo-about --locked --features cli),
# scripts/fetch-ffmpeg.sh and scripts/fetch-onnxruntime.sh run once.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! cargo about --version >/dev/null 2>&1; then
  echo "cargo-about fehlt. Installiere es mit: cargo install cargo-about --locked --features cli" >&2
  exit 1
fi
for f in src-tauri/licenses/ffmpeg/README.md src-tauri/licenses/onnxruntime/LICENSE; do
  [[ -f "$f" ]] || { echo "$f fehlt: erst scripts/fetch-ffmpeg.sh und scripts/fetch-onnxruntime.sh ausführen." >&2; exit 1; }
done

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "Rust-Crates …"
(cd src-tauri && cargo about generate --offline about.hbs -o "$WORK/rust.md" 2>/dev/null)

echo "npm-Pakete …"
npx --yes license-checker-rseidelsohn@4 --production --excludePrivatePackages --json --out "$WORK/npm.json" >/dev/null

WHISPER_LICENSE="$(cd src-tauri && cargo metadata --format-version 1 --offline 2>/dev/null |
  node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const p=JSON.parse(s).packages.find(p=>p.name==="whisper-rs-sys");console.log(require("path").dirname(p.manifest_path)+"/whisper.cpp/LICENSE")})')"

node scripts/make-notices.mjs "$WORK/rust.md" "$WORK/npm.json" "$WHISPER_LICENSE" > THIRD_PARTY_NOTICES.md
echo "Geschrieben: THIRD_PARTY_NOTICES.md ($(wc -c < THIRD_PARTY_NOTICES.md | tr -d ' ') Bytes)"
