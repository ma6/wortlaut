# Entwicklung

## Voraussetzungen (macOS, Apple Silicon)

- Xcode Command Line Tools: `xcode-select --install`
- Rust (stable): `brew install rust` oder über rustup
- Node.js 22 oder neuer
- Für die Lizenzprüfung: `cargo install cargo-deny --locked`

Ab #3 und #5 kommen ffmpeg (wird per Skript geladen) und `cmake` (für
whisper.cpp, `brew install cmake`) hinzu.

## Starten

```sh
npm install
npm run tauri dev
```

Das öffnet die App mit Hot Reload für die Oberfläche. Änderungen am Rust-Code
lösen einen Neustart aus.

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
static/theme-init.js     setzt Theme und Plattform vor dem ersten Zeichnen
src-tauri/               Rust-Kern
  src/lib.rs             Fenster, Plugins, Befehle
  src/menu.rs            natives Menü, übersetzt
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
