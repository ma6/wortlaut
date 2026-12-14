# Wortlaut

Desktop-App (Tauri 2 + Svelte + Rust), die UX-Interviews lokal transkribiert
und als Markdown ablegt. Fokus macOS (Apple Silicon); Windows und Linux sind
vorgesehen. Auswertung der Interviews ist ausdrücklich nicht Teil der App.

- Plan und Tickets: [docs/plaene/v1-transkription.md](docs/plaene/v1-transkription.md)
- Setup, Befehle, Aufbau: [docs/entwicklung.md](docs/entwicklung.md)
- `.dmg` bauen, Lizenzhinweise: [docs/build.md](docs/build.md)
- Alle Texte (UI, Menü, Export): [docs/sprache.md](docs/sprache.md), Anrede „Du“
- `README.md` ist englisch und die einzige Info für Nutzende (keine Website):
  bei Änderungen an Bedienung, Formaten oder Modellen mitziehen
- Styles: nur semantische Variablen aus `src/lib/styles/tokens.css`, Plattform-
  Werte in `src/lib/styles/platform/<os>.css`, hell und dunkel immer beide
- Lizenz MIT: neue Abhängigkeiten müssen `scripts/check-licenses.sh` bestehen

## Arbeitsweise

Verbindlich für jede Änderung in diesem Projekt:

@docs/workflow.md
