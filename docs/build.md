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

„Über Wortlaut“ (App-Menü) zeigt Version, Lizenz und Drittlizenzen aus
`Resources/` (Befehl `licence_text`).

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

Es gibt keinen Deploy-Workflow. Die `.dmg` entsteht lokal; ein
Release-Workflow (GitHub Releases, Notarisierung) wäre ein eigenes Ticket.
