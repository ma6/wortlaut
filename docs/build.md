# Build: `.dmg` für Apple Silicon

## Voraussetzungen

Wie in [entwicklung.md](entwicklung.md): Xcode Command Line Tools, Rust
(stable), Node.js 22+, `cmake`. Einmalig:

```sh
npm install
scripts/fetch-ffmpeg.sh       # ffmpeg/ffprobe als LGPL-Build, Lizenzhinweise
scripts/fetch-sherpa-onnx.sh  # Sprechertrennung, statisch gelinkt
scripts/fetch-onnxruntime.sh  # libonnxruntime.dylib für die Namenserkennung
```

Für die Lizenzhinweise zusätzlich `cargo-about` und `cargo-deny`:

```sh
cargo install cargo-about --locked --features cli
cargo install cargo-deny --locked
```

## Lizenzhinweise

`THIRD_PARTY_NOTICES.md` im Repo-Wurzelordner listet alles, was die App
ausliefert: Rust-Crates (cargo-about, `src-tauri/about.toml`,
`about.hbs`), npm-Pakete (nur `dependencies`), whisper.cpp, ONNX Runtime,
ffmpeg und die Modelle. Die Datei ist eingecheckt und wird gebündelt.

```sh
scripts/make-notices.sh
```

Nach jeder Änderung an Abhängigkeiten neu erzeugen. `scripts/check-licenses.sh`
warnt, wenn sich `package-lock.json` oder `Cargo.lock` seither geändert
haben (Fingerabdruck im Kommentar oben in der Datei).

## Bauen

```sh
scripts/check-licenses.sh
npm run tauri build
```

Ergebnis in `src-tauri/target/release/bundle/`:

- `macos/Wortlaut.app`
- `dmg/Wortlaut_<version>_aarch64.dmg`

Die erste Release-Build dauert wegen whisper.cpp einige Minuten.

**Im Bundle** (`Contents/`):

- `MacOS/`: die App, `ffmpeg`, `ffprobe`
- `Frameworks/libonnxruntime.dylib`
- `Resources/`: `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/ffmpeg/`,
  `licenses/onnxruntime/`

„Über Wortlaut“ (App-Menü) zeigt Icon (`static/app-icon.png`, Kopie von
`src-tauri/icons/128x128@2x.png`), Version, Links zu GitHub und
martin-gude.com (`src/lib/links.ts`, öffnen im Browser) sowie Lizenz und
Drittlizenzen aus `Resources/` (Befehl `licence_text`).

## Signatur

Ohne Apple-Developer-Account signiert Tauri ad hoc
(`bundle.macOS.signingIdentity: "-"` in `tauri.conf.json`). Auf Apple
Silicon muss jede App signiert sein, ad hoc reicht zum Starten. Notarisiert
ist die App damit nicht.

Prüfen:

```sh
codesign --verify --deep --strict --verbose=2 src-tauri/target/release/bundle/macos/Wortlaut.app
```

## Erster Start auf einem anderen Mac

Eine heruntergeladene `.dmg` trägt das Quarantäne-Flag, Gatekeeper blockiert
die App beim ersten Öffnen:

1. Im Hinweis „Fertig“ wählen.
2. Systemeinstellungen → Datenschutz & Sicherheit, nach unten scrollen,
   bei Wortlaut „Dennoch öffnen“ wählen und mit dem Passwort bestätigen.

Seit macOS 15 reicht Rechtsklick → Öffnen dafür nicht mehr. Auf dem
Build-Rechner selbst gibt es kein Quarantäne-Flag; zum Testen setzen:

```sh
xattr -w com.apple.quarantine "0081;$(printf %x $(date +%s));Safari;" /Applications/Wortlaut.app
```

## Ausliefern

Releases gibt es auf GitHub, installiert wird über die `.dmg` oder den
Homebrew-Tap `ma6/homebrew-tap` (#23). Eine Release entsteht lokal mit
einem Skript und nur nach ausdrücklicher Zustimmung:

1. Version gleich setzen in `src-tauri/tauri.conf.json`,
   `src-tauri/Cargo.toml` und `package.json` (mit `Cargo.lock` und
   `package-lock.json`), dazu Release-Notes `docs/releases/X.Y.Z.md`
   (englisch, nur die Neuerungen). Committen und pushen.
2. ```sh
   scripts/release.sh X.Y.Z
   ```
   Das Skript prüft zuerst: `main` sauber und gleich `origin/main`, Tag und
   Release gibt es noch nicht, Versionen gleich, Notes vorhanden,
   `scripts/check-licenses.sh`. Dann baut es, prüft die Signatur und bildet
   die SHA-256. Erst nach der Rückfrage „veröffentlichen? [j/N]“:
   - Tag `vX.Y.Z` setzen und pushen,
   - Release mit der `.dmg`; an die Notes hängt es Installation und SHA-256,
   - die `.dmg` wieder laden und die SHA-256 vergleichen,
   - `scripts/update-cask.sh` schreibt den Cask in den Tap und pusht.
3. Testen: `brew update`, `brew install --cask ma6/tap/wortlaut` (oder
   `brew upgrade --cask wortlaut`). Wortlaut muss ohne Rückfrage starten.

### Homebrew-Tap

- Repo `ma6/homebrew-tap`, Cask `Casks/wortlaut.rb`. Installiert wird mit
  `brew install --cask ma6/tap/wortlaut`.
- Die Vorlage liegt hier in `packaging/homebrew/wortlaut.rb.template`
  (`@VERSION@`, `@SHA256@`). Änderungen am Cask nur dort, dann
  `scripts/update-cask.sh X.Y.Z <sha256>` mit der aktuellen Version, um ihn
  neu zu schreiben.
- Prüfen ohne Push:
  ```sh
  scripts/update-cask.sh --dry-run /tmp/tap X.Y.Z <sha256>
  brew style /tmp/tap/Casks/wortlaut.rb
  ```
  Nach einer Release zusätzlich `brew audit --cask --online ma6/tap/wortlaut`.
  Seit Homebrew 7 lädt `brew info` oder `brew audit` Casks aus fremden Taps
  erst nach `brew trust ma6/tap`. `brew install --cask ma6/tap/wortlaut`
  vertraut dem Cask selbst, Nutzende brauchen den Schritt nicht.
- Der Cask entfernt im `postflight` das Quarantäne-Flag
  (`xattr -dr com.apple.quarantine`), sonst müsste man nach jeder
  Installation und jedem Update „Dennoch öffnen“ wählen. Wer den Tap
  installiert, hat sich für die Quelle entschieden; die Prüfsumme im Cask
  sichert den Download. `caveats` und README sagen es offen. Die `.dmg` von
  Hand behält das Flag. In `homebrew/cask` käme so ein Cask nicht, das
  bräuchte ohnehin Notarisierung.
- `zap` löscht Modelle, Profile und Einstellungen
  (`~/Library/Application Support/com.martin-gude.wortlaut` und Co.), nicht
  die Transkripte.

Notarisierung bräuchte einen Apple-Developer-Account und wäre ein eigenes
Ticket.
