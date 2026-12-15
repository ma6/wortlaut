#!/usr/bin/env bash
# Builds, publishes and verifies a release, then updates the Homebrew cask
# (#23). Runs locally on a Mac with Apple Silicon; see docs/build.md.
#
#   scripts/release.sh <version>
#
# Nothing leaves this Mac before the question "veröffentlichen?".
set -euo pipefail
cd "$(dirname "$0")/.."

version="${1:?Version fehlt, z. B. 0.2.0}"
tag="v$version"
notes="docs/releases/$version.md"
dmg="src-tauri/target/release/bundle/dmg/Wortlaut_${version}_aarch64.dmg"
app="src-tauri/target/release/bundle/macos/Wortlaut.app"

fail() {
  echo "$1" >&2
  exit 1
}

# --- Checks ---------------------------------------------------------------

[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Version muss X.Y.Z sein: $version"
[[ "$(uname -m)" == "arm64" ]] || fail "Nur auf Apple Silicon bauen."
[[ "$(git branch --show-current)" == "main" ]] || fail "Nicht auf main."
[[ -z "$(git status --porcelain)" ]] || fail "Es gibt ungesicherte Änderungen."
git fetch --quiet origin
[[ "$(git rev-parse HEAD)" == "$(git rev-parse origin/main)" ]] || fail "main ist nicht gleich origin/main."
git rev-parse -q --verify "refs/tags/$tag" >/dev/null && fail "Tag $tag gibt es schon."
gh release view "$tag" >/dev/null 2>&1 && fail "Release $tag gibt es schon."
[[ -f "$notes" ]] || fail "Release-Notes fehlen: $notes"

conf="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' src-tauri/tauri.conf.json)"
cargo="$(sed -n 's/^version = "\(.*\)"$/\1/p' src-tauri/Cargo.toml | head -1)"
npm="$(node -p 'require("./package.json").version')"
for found in "$conf" "$cargo" "$npm"; do
  [[ "$found" == "$version" ]] || fail "Versionen passen nicht: tauri.conf.json $conf, Cargo.toml $cargo, package.json $npm"
done

scripts/check-licenses.sh

# --- Build ----------------------------------------------------------------

npm run tauri build
codesign --verify --deep --strict "$app"
[[ -f "$dmg" ]] || fail "Keine .dmg: $dmg"
sha="$(shasum -a 256 "$dmg" | cut -d ' ' -f 1)"

body="$(mktemp)"
trap 'rm -f "$body"' EXIT
cat "$notes" > "$body"
cat >> "$body" <<EOF

## Install

With [Homebrew](https://brew.sh):

\`\`\`sh
brew install --cask ma6/tap/wortlaut
\`\`\`

Or download \`Wortlaut_${version}_aarch64.dmg\` below, open it and drag Wortlaut into Applications.

Wortlaut is not notarised by Apple. The Homebrew cask removes the quarantine flag, so Wortlaut opens without asking. With the \`.dmg\`, macOS blocks it the first time: click **Done**, then open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to Wortlaut.

SHA-256 of the \`.dmg\`:

\`\`\`
$sha
\`\`\`

Licences of all included software and models: **Wortlaut → About Wortlaut** or \`THIRD_PARTY_NOTICES.md\`.
EOF

echo
echo "Gebaut: $dmg"
echo "SHA-256: $sha"
read -r -p "Release $tag veröffentlichen (Tag, GitHub-Release, Cask)? [j/N] " answer
[[ "$answer" == "j" || "$answer" == "J" ]] || fail "Abgebrochen, nichts veröffentlicht."

# --- Publish --------------------------------------------------------------

git tag -a "$tag" -m "Wortlaut $version"
git push --quiet origin "$tag"
gh release create "$tag" "$dmg" --title "Wortlaut $version" --notes-file "$body" --verify-tag

check="$(mktemp -d)"
gh release download "$tag" --pattern "$(basename "$dmg")" --dir "$check"
downloaded="$(shasum -a 256 "$check/$(basename "$dmg")" | cut -d ' ' -f 1)"
rm -rf "$check"
[[ "$downloaded" == "$sha" ]] || fail "Die geladene .dmg hat eine andere SHA-256: $downloaded"

scripts/update-cask.sh "$version" "$sha"
echo "Fertig: Wortlaut $version."
