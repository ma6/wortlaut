# Entwicklung

## Voraussetzungen (macOS, Apple Silicon)

- Xcode Command Line Tools: `xcode-select --install`
- Rust (stable): `brew install rust` oder über rustup
- Node.js 22 oder neuer
- Für die Lizenzprüfung: `cargo install cargo-deny --locked`

Ab #5 kommt `cmake` hinzu (für whisper.cpp, `brew install cmake`).

## Starten

```sh
npm install
scripts/fetch-ffmpeg.sh     # einmalig, baut ffmpeg/ffprobe (ca. 1 Minute)
npm run tauri dev
```

Ohne die ffmpeg-Sidecars in `src-tauri/binaries/` bricht der Rust-Build ab.

Das öffnet die App mit Hot Reload für die Oberfläche. Änderungen am Rust-Code
lösen einen Neustart aus.

## ffmpeg

`scripts/fetch-ffmpeg.sh` lädt den Quellcode einer festen ffmpeg-Version
(Prüfsumme im Skript), baut daraus statische, kleine Programme (je ca. 2,5 MB)
und legt sie als `src-tauri/binaries/ffmpeg-<target-triple>` und
`ffprobe-<target-triple>` ab. Aktiviert sind nur Audio-Decoder, die
Container der unterstützten Formate und der WAV-Export. Das Skript bricht ab,
wenn die Build GPL- oder nonfree-Teile enthält, und schreibt die LGPL-Hinweise
nach `src-tauri/licenses/ffmpeg/`.

Neue ffmpeg-Version: `VERSION` und `SHA256` im Skript anpassen, die Signatur
(`.asc`) mit dem FFmpeg-Release-Key prüfen, dann `scripts/fetch-ffmpeg.sh --force`.

## Testdaten

```sh
brew install yt-dlp
scripts/fetch-testdata.sh
```

Lädt zwei Interviews (Deutsch, Englisch; Creative Commons BY) sowie ein
Video mit und eines ohne Ton nach `testdata/`, dazu WAV-Ausschnitte von
4 Minuten und eine kaputte Datei. `testdata/` ist in `.gitignore` und darf
nicht eingecheckt werden. Ein Rust-Test (`sidecars_probe_and_convert_testdata`)
nutzt die Dateien und überspringt sich, wenn sie fehlen.

## Prüfen

```sh
npm test                    # Unit-Tests der Oberfläche (vitest)
npm run check               # Svelte- und TypeScript-Prüfung
cd src-tauri && cargo test  # Rust-Tests
cargo clippy --all-targets  # Rust-Lints (in src-tauri)
scripts/check-licenses.sh   # alle Abhängigkeiten MIT-kompatibel?
```

## Aufbau

```text
src/                     Oberfläche (SvelteKit, nur Client, kein SSR)
  routes/+layout.svelte  lädt Styles, Einstellungen, Theme, Sprache
  routes/+page.svelte    Hauptfenster
  routes/settings/       Einstellungsfenster (eigenes natives Fenster)
  lib/i18n/              Texte de/en, t()
  lib/format.ts          Zahlen, Größen, Zeiten je Sprache
  lib/settings.svelte.ts Einstellungen (tauri-plugin-store, fensterübergreifend)
  lib/theme.ts           hell/dunkel inkl. nativem Fenster-Theme
  lib/platform.ts        Plattform-Erkennung und Verhaltensunterschiede
  lib/styles/            tokens.css, base.css, platform/<os>.css
  lib/import/            Datei öffnen: Zustände, Texte, Typen
  lib/components/        Svelte-Komponenten (ImportPanel)
static/theme-init.js     setzt Theme und Plattform vor dem ersten Zeichnen
src-tauri/               Rust-Kern
  src/lib.rs             Fenster, Plugins, Befehle
  src/menu.rs            natives Menü, übersetzt
  src/audio.rs           ffprobe/ffmpeg-Sidecars: prüfen, nach WAV umwandeln
  binaries/              ffmpeg/ffprobe pro Target-Triple (nicht eingecheckt)
  tauri.conf.json        gemeinsame Konfiguration
  tauri.macos.conf.json  macOS: Overlay-Titelleiste, Transparenz für Vibrancy
  deny.toml              Lizenz-Allowlist für Rust
```

## Gestaltung

- Komponenten verwenden nur die semantischen Variablen aus
  `src/lib/styles/tokens.css` (`--surface`, `--text`, `--accent`,
  `--space-*` …), nie feste Werte.
- Jede Plattform hat eine eigene Theme-Datei mit hell und dunkel:
  `platform/macos.css` jetzt, `windows.css` und `linux.css` später (#20, #21).
  `data-platform` und `data-theme` am `<html>` wählen die Werte aus.
- Verhalten, das sich je Plattform unterscheidet (⌘ vs. Strg, Reihenfolge
  der Dialog-Buttons), steht in `src/lib/platform.ts`.
- Keine Mac-exklusiven APIs ohne Ersatz. Mac-Spezifisches in Rust steht
  hinter `#[cfg(target_os = "macos")]`.
- Texte: siehe [docs/sprache.md](sprache.md).

## Einstellungen

Gespeichert in `settings.json` im App-Datenordner (über
`tauri-plugin-store`). Werte, die vor dem ersten Zeichnen gebraucht werden
(Darstellung, Sprache), spiegelt die App zusätzlich in `localStorage`, weil
`theme-init.js` synchron laufen muss.
