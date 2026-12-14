#!/usr/bin/env bash
# Checks that every dependency we ship has a license compatible with MIT.
# Rust: cargo-deny (policy in src-tauri/deny.toml). npm: production deps only,
# because dev tooling is not shipped. Runs locally, no CI needed.
set -euo pipefail
cd "$(dirname "$0")/.."

ALLOW="MIT;MIT-0;Apache-2.0;BSD-2-Clause;BSD-3-Clause;ISC;Zlib;0BSD;Unlicense;CC0-1.0;MPL-2.0;Python-2.0;BlueOak-1.0.0"

if ! cargo deny --version >/dev/null 2>&1; then
  echo "cargo-deny fehlt. Installiere es mit: cargo install cargo-deny --locked" >&2
  exit 1
fi

echo "Rust-Abhängigkeiten …"
(cd src-tauri && cargo deny check licenses)

echo "npm-Abhängigkeiten (nur die ausgelieferten) …"
npx --yes license-checker-rseidelsohn@4 --production --excludePrivatePackages --onlyAllow "$ALLOW" --summary

echo "Alle Lizenzen sind mit MIT vereinbar."
