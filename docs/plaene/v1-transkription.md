# Plan: Transkriptions-App für UX-Interviews (v1)

Freigegeben am 2026-12-14.

## Context

Nutzerinterviews (UX) als Video oder Audio sollen lokal transkribiert und als
Markdown abgelegt werden. Die Auswertung der Interviews passiert außerhalb
dieser App; sie ist nur der Einsatzkontext, kein Funktionsumfang. Das
Markdown soll sich deshalb gut weiterverarbeiten lassen. Die Sprechenden werden
getrennt, und jeder Person kann man einen Namen geben. Die Oberfläche gibt es
auf Deutsch und Englisch. Als Eingabesprachen sind Deutsch und Englisch
voreingestellt, weitere lassen sich hinzufügen. Der Fokus liegt auf macOS
(nur Apple Silicon). Windows und Linux sollen später ohne Neuschreiben
möglich sein.
Ausgabeformate: v1 erzeugt Markdown und JSON. SRT, WebVTT und TXT folgen
direkt danach in einem eigenen Ticket. Eine Auswertung gehört grundsätzlich
nicht in diese App.

Getroffene Entscheidungen: **Tauri 2 + whisper.cpp + sherpa-onnx**,
**App = nur Transkript**, **nur Apple Silicon**.

## Architektur

```text
Svelte-UI (de/en)  ──Tauri-Commands/Events──►  Rust-Kern
                                               ├─ ffmpeg-Sidecar: Video/Audio → 16 kHz mono WAV
                                               ├─ whisper-rs (whisper.cpp, Metal): Text + Wort-Zeitstempel
                                               ├─ sherpa-onnx (pyannote-seg + Sprecher-Embedding): wer spricht wann
                                               ├─ Merge: Segmente ↔ Sprecher per max. Überlappung
                                               └─ Export: Markdown + JSON (danach SRT/VTT/TXT)
```

- **Frontend:** Svelte + TypeScript + Vite. i18n mit einfachen JSON-Wörterbüchern
  `src/lib/i18n/{de,en}.json`. Die Sprache folgt dem System (Deutsch, sonst
  Englisch) oder der Wahl unter Einstellungen › Darstellung (#43). Zahlen, Dauern, Datumswerte und Dateigrößen in der
  Oberfläche werden immer über einen Formatter je Sprache erzeugt, nie von Hand.
  Dafür wird `Intl` mit der Sprache der Oberfläche verwendet: 24-Stunden-Zeit
  und ein schmales geschütztes Leerzeichen zwischen Zahl und Einheit.
- **Audio:** ein statisches `ffmpeg` + `ffprobe` als Tauri-Sidecar in einer
  LGPL-Build. Unterstützte Eingabeformate ohne eigene Decoder:
  - Video: mp4, mov, m4v, mkv, webm, avi
  - Audio: m4a, mp3, wav, aac, flac, ogg, opus

  Vorher prüft ffprobe die Datei. Hat sie keine Tonspur, gibt es eine klare
  Fehlermeldung. Hat sie mehrere Tonspuren, wählt man eine aus.
  Die Pipeline arbeitet intern mit einer Liste von `Source`-Objekten
  (Datei oder URL + Spur + optionaler Sprecher). So passen Mehrspur-Aufnahmen,
  Stapelverarbeitung und Links später ohne Umbau hinein.
- **Transkription:** `whisper-rs` mit dem Feature `metal`. Die Modelle werden
  nicht mit der App ausgeliefert, sondern beim ersten Start nach
  `~/Library/Application Support/<app>/models` geladen.
  Standard ist `large-v3-turbo`, alternativ `small` als schnelle Option.
  Fortschritt wird per Tauri-Event gemeldet.
- **Sprachen:** In den Einstellungen gibt es eine Liste aktiver Eingabesprachen
  (Standard `de` und `en`). Aus allen Whisper-Sprachen lassen sich weitere
  hinzufügen. Pro Datei wählt man eine Sprache oder „automatisch erkennen“.
- **Sprechertrennung:** die Rust-Bindings von `sherpa-onnx` (offline speaker
  diarization). Die Modelle werden wie bei Whisper heruntergeladen.
  Optional kann man die Sprecherzahl angeben (Standard 2, „unbekannt“ =
  Clustering-Schwelle).
- **Sprechende benennen:** Die Liste „Person 1…n“ zeigt pro Person eine
  Hörprobe, ein Namensfeld und eine Rolle (Moderation / Teilnehmende Person /
  Beobachtung). Umbenennen erzeugt nur den Export neu, die Transkription läuft
  nicht erneut.
- **Interview-Metadaten:** Studie/Projekt, ID der teilnehmenden Person, Moderation und
  Aufnahmedatum werden pro Datei eingegeben. Das Aufnahmedatum ist aus den
  Metadaten der Datei vorbelegt (ffprobe `creation_time`, sonst Änderungsdatum
  der Datei).
- **Options-Profile:** Alle Optionen werden pro Transkription gewählt und
  lassen sich als benannte Profile speichern, z. B. „Interview DE
  wörtlich“ oder „Studie Onboarding (pseudonym)“. Ein Profil ist als
  Standard markiert und ist beim Öffnen einer neuen Datei vorausgewählt.
  - Ein Profil enthält: Sprache, Modell, Sprecherzahl, Standardrollen
    (z. B. Person 1 = Moderation), Modus wörtlich/geglättet, Glossar,
    Schwellen für unsichere Stellen und Pausen, Pseudonymisierung, Studie,
    Moderation und (später) Exportformate.
  - Im Transkriptionsdialog: Profil wählen, dann einzelne Werte für diese
    Datei überschreiben. Daneben gibt es „Als neues Profil speichern“ und
    „Profil aktualisieren“.
  - In den Einstellungen: Profile anlegen, umbenennen, duplizieren und
    löschen, und den Standard setzen.
  - Gespeichert als eine JSON-Datei pro Profil in
    `~/Library/Application Support/<app>/profiles/`. Ein vorinstalliertes
    Profil „Standard“ lässt sich ändern, aber nicht löschen.
  - Das verwendete Profil wird im Block `transcription:` des Front-Matter
    mit Namen festgehalten.
- **Transkriptionsoptionen (Teil eines Profils, pro Datei überschreibbar):**
  - *Glossar:* Fachbegriffe und Produktnamen gehen als `initial_prompt` an
    Whisper. Das Glossar gehört zum Profil und ist pro Datei ergänzbar.
  - *Wörtlich vs. geglättet:* Für „wörtlich“ bekommt Whisper einen Prompt mit
    Füllwörtern, damit es „ähm/äh/uh“ behält. Für „geglättet“ entfernt der
    Export Füllwörter über eine Liste je Sprache.
  - *Pseudonymisierung:* Eine eigene Datei `<name>-pseudonym.md` nutzt nur
    Rolle + ID (z. B. „Moderation“, „P07“) statt der Namen; das Original
    bleibt mit Namen. Der Quell-Dateiname wird weggelassen, weil er oft
    Namen enthält. Weitere Personen, Firmen und Orte findet optional ein
    lokales Erkennungsmodell (GLiNER), siehe `docs/plaene/v1-abschluss.md`.
- **Lesehilfen im Text:**
  - *Unsichere Stellen:* Wörter mit Token-Wahrscheinlichkeit unter einer
    Schwelle (Standard 0,5, einstellbar) werden als `==Wort==` markiert.
    Obsidian und viele Editoren zeigen das als Hervorhebung, sonst bleibt
    es lesbar.
  - *Pausen:* Lücken ab einer Schwelle (Standard 3 s) werden als
    `[Pause 6 s]` eingefügt, berechnet aus den Wort-Zeitstempeln.
- **Markdown-Format:** (Stand von damals; maßgeblich ist jetzt
  [docs/format.md](../format.md), #82)

  ```markdown
  ---
  title: Interview P07
  study: Onboarding 2027
  participant: P07
  moderator: Søren Kühn
  recorded: 2026-12-10
  source: interview-p07.mp4       # entfällt bei Pseudonymisierung
  duration: 00:47:12
  language: de
  speakers:
    - name: Søren Kühn
      role: moderator
      talk_time: 00:14:05
      talk_share: 0.30
    - name: Łucja Wiśniewska
      role: participant
      talk_time: 00:31:40
      talk_share: 0.67
  transcription:
    profile: Interview DE wörtlich
    model: large-v3-turbo
    mode: verbatim
    glossary: [Checkout, Wunschliste]
    diarization: sherpa-onnx (pyannote-segmentation-3.0, campplus-voxceleb)
    app: Wortlaut 0.1.0
    created: 2026-12-14T15:02:11+01:00
  ---

  **Søren Kühn** [00:00:03]
  Erzähl mal, wie du …

  **Łucja Wiśniewska** [00:00:11]
  Also meistens ähm … [Pause 6 s] … ich geh dann in die ==Wunschliste==.
  ```

  Werte im Front-Matter sind maschinenlesbar: ISO-Datum, Dauer als
  `hh:mm:ss`, Anteil als Bruch, Rollen als Kennungen (`moderator`,
  `participant`, `observer`; ohne Rolle entfällt `role`). Im Text und in der Oberfläche erscheinen sie
  formatiert je Sprache.

  Jedes Wort wird der Person mit der größten Überlappung zugeordnet (nicht
  ganze Whisper-Segmente, die laufen über Sprecherwechsel hinweg);
  aufeinanderfolgende Wörter derselben Person bilden einen Absatz. Die Redezeit wird aus der Diarisierung summiert; der Rest
  bis 100 % sind Pausen und Überlappungen.
- **Zwischenstand:** Bis zum ersten Speichern liegt das Ergebnis als
  `.transcript.json` im App-Cache (mit Zeiten pro Wort). Danach wird sie
  gelöscht, und die `.md` ist die einzige maßgebliche Fassung.

## Bearbeiten in der App (#24, ergänzt am 2026-12-14)

Die `.md` ist immer führend, auch wenn sie parallel in einem anderen Editor
(Obsidian, VS Code …) geändert wird. JSON als führende Fassung wurde
verworfen: Änderungen aus fremden Editoren gingen sonst verloren, und es
gäbe zwei Wahrheiten.

- **Editor:** Milkdown (`@milkdown/kit`, MIT), ohne Werkzeugleiste.
  Formatieren über Tastenkürzel und Markdown-Eingaberegeln.
- **Eigene Syntax** als remark-/Milkdown-Erweiterungen: Zeitstempel
  `[00:12:34]` (später klickbar, #25), `==unsicher==`, `[Pause 6 s]`.
- **Front-Matter** wird abgetrennt (`yaml`, ISC) und als Formular über dem
  Text gezeigt. Reihenfolge, Kommentare und unbekannte Schlüssel bleiben
  erhalten. Umbenennen einer Person ändert auch die `**Name**`-Zeilen.
- **Treue:** Öffnen schreibt nie. Unser Exportformat übersteht Laden und
  Speichern byte-genau. Fremdes Markdown darf nach einer Änderung leicht
  normalisiert werden.
- **Speichern:** automatisch 800 ms nach der letzten Änderung, atomar, mit
  Prüfsumme gegen Konflikte (`src-tauri/src/document.rs`).
- **Änderung von außen** (Watcher über `notify`): ohne eigene offene
  Änderungen still neu laden. Mit offenen Änderungen gibt es einen
  Konflikthinweis mit den Buttons „Fassung aus der Datei übernehmen“ und
  „Meine Fassung behalten“. Für gelöschte oder verschobene Dateien gibt es
  einen Hinweis.
- **Öffnen:** Menü „Ablage“ mit „Öffnen …“ (⌘O) für Aufnahmen und `.md`
  zugleich und „Neue Aufnahme …“ (⌘N). Die Seitenleiste zeigt die zuletzt
  geöffneten Transkripte. Nach dem ersten Speichern öffnet sich der Editor;
  die Hörprobe gibt es nur davor.
- **Untertitel (#15):** Direkt nach der Transkription entstehen sie aus
  dem Zwischenstand mit Zeiten pro Wort. Aus einer bearbeiteten `.md`
  entstehen sie mit geschätzten Zeiten pro Satz.

## Design und Sprache (Dessau)

- **Oberflächentexte** folgen dem Writing-Guide von Dessau
  (dessau.ma6.me/libs/dessau/reference/writing.html). Die Regeln kommen als
  `docs/sprache.md` ins Repo, mit Verweis auf das Original und den
  produktspezifischen Festlegungen (Ebene 3):
  - Buttons nennen die Handlung: „Transkribieren“, „Transkript speichern“,
    „Profil löschen“. Kein „OK“ und kein „Bestätigen“.
  - Fehler sagen, was nicht geht, und dann, was zu tun ist. Beispiel:
    „Diese Datei enthält keine Tonspur. Wähle eine Audio- oder Videodatei
    mit Ton.“
  - Ladezustände sagen, was passiert: „Tonspur wird umgewandelt …“,
    „Transkribiert … 42 %“, „Sprechende werden getrennt …“. Sie werden auch
    in einer Live-Region angesagt.
  - Leere Zustände erklären den Bereich und bieten die erste Handlung an.
  - Beim Löschen kein „Sind Sie sicher?“: Umfang und Folge nennen, z. B.
    „Profil ‚Onboarding‘ löschen“ oder „Profil behalten“.
  - Ein Begriff pro Konzept. Glossar in `docs/sprache.md`: Transkript,
    Profil, Sprechende/Person, Rolle, Studie, Glossar, Modell.
- **Geschlechtergerechte Sprache**, auch im Export: Die Rollen heißen
  „Moderation“, „Teilnehmende Person“ und „Beobachtung“, auf Englisch
  „Moderator“, „Participant“ und „Observer“. Unbenannte Personen heißen
  „Person 1, Person 2 …“ statt „Sprecher 1“.
- **Front-Matter-Schlüssel** sind englisch und stabil (`study`,
  `participant`, `moderator`, `speakers`, `role` …), damit Skripte sie
  unabhängig von der Oberflächensprache lesen können. Werte wie Rollen
  erscheinen in der Sprache des Exports.
- **Anrede:** „Du“ (kollegial). Englisch knapp und direkt mit „you“.
- **Visuelles Design: Mac-nativer Look.** Dessau gilt nur für Texte und
  Barrierefreiheit, nicht für die Optik.
  - Schrift: Systemschrift (`-apple-system` / SF Pro); Zeitstempel in
    `ui-monospace` (SF Mono).
  - Farben: macOS-Systemfarben über CSS (`AccentColor`, `Canvas`,
    `CanvasText`, `-apple-system-*`), damit die eingestellte Akzentfarbe
    übernommen wird.
  - Fenster: Tauri mit `titleBarStyle: Overlay` und Vibrancy für die
    Seitenleiste (`window-vibrancy`). Steuerelemente in macOS-Größe und
    -Abständen.
  - Native Elemente, wo Tauri sie bietet: Menüleiste (mit Einstellungen
    unter ⌘,), Datei-Dialoge, Benachrichtigung, wenn eine lange
    Transkription fertig ist.
  - **Dunkelmodus:** Die App unterstützt hell und dunkel vollständig. Sie
    folgt dem System, auch beim Umschalten im laufenden Betrieb, oder dem
    Farbschema unter Einstellungen › Darstellung (#43); Titelleiste und
    Vibrancy folgen mit. Jede Farbe ist
    für beide Modi definiert und auf Kontrast geprüft.
  - `prefers-reduced-motion` und erhöhter Kontrast werden respektiert.
  - Aus Dessau bleiben: Kontrast mindestens 4.5:1, jeder Status hat ein
    Wort und nicht nur eine Farbe, kein Großbuchstaben-Stil, sichtbarer
    Fokus, alle Funktionen per Tastatur erreichbar.
- **Plattform-Themes (Mac jetzt, Windows und Linux später):** Auf jeder Plattform
  soll die App wie dort üblich aussehen.
  - Komponenten verwenden nur semantische Variablen, z. B. `--surface`,
    `--text`, `--accent`, `--control-height`, `--radius` und `--font-ui`.
    Feste Werte stehen nie in Komponenten.
  - Die Werte liefern zwei Theme-Dateien: `src/lib/styles/platform/macos.css`
    und später `windows.css`, jeweils mit hell und dunkel. Beim Start setzt
    die App `data-platform` am `<html>`, abgefragt über das Tauri-Plugin
    `os`.
  - Plattformunterschiede im Verhalten liegen in einem kleinen Modul
    `src/lib/platform.ts`: Kurzbefehle ⌘ vs. Strg, Lage der Einstellungen,
    Reihenfolge der Dialog-Buttons (macOS: Hauptaktion rechts, Windows:
    Hauptaktion links).
  - Windows-Look für das spätere Ticket: Segoe UI Variable, Fluent-Farben
    und -Radien, Systemakzentfarbe, Mica-Hintergrund (`window-vibrancy`
    `apply_mica`), Windows-Titelleiste und Einstellungen unter
    „Datei → Einstellungen“ bzw. Strg+,.
- **Testdaten** in Unit-Tests und Beispielen: erfundene Namen mit Umlauten
  und Sonderzeichen (z. B. „Søren Kühn“, „Łucja Wiśniewska“), keine echten
  Personen.

## Tickets und Reihenfolge

Heutige Priorisierung (Labels `prio-a` bis `prio-c`): [nach-v1.md](nach-v1.md).

Jedes Ticket ist ein GitHub-Issue mit User Story und Akzeptanzkriterien
(siehe `docs/workflow.md`). Jedes Ticket bekommt eigene, kleine
Commits `[#N] type(scope): …`, direkt auf `main`.

1. **#2 Projektgerüst:** Tauri 2 + Svelte/TS, natives Fenster mit Menüleiste,
   Theme-Struktur mit semantischen Variablen und `platform/macos.css`
   (Systemschrift, Systemfarben), hell/dunkel inklusive Umschalter
   System/Hell/Dunkel, `platform.ts`,
   i18n de/en mit Sprachumschalter, `docs/sprache.md` (Schreibregeln und
   Begriffsglossar), `LICENSE` (MIT), `deny.toml` und
   `scripts/check-licenses.sh`, `.gitignore`, `docs/entwicklung.md` (Setup,
   `cargo tauri dev`).
2. **#3 Datei-Import:** Drag & Drop und Dateiauswahl mit Formatfilter,
   ffmpeg/ffprobe-Sidecar, Prüfung der Tonspuren mit Auswahl bei mehreren,
   Umwandlung nach WAV, Fehlermeldung bei nicht unterstützten Dateien.
3. **#4 Modellverwaltung:** Download mit Fortschritt, Prüfsumme, Modellwahl
   (turbo/small), Speicherort.
4. **#5 Transkription:** whisper-rs mit Metal, Wort-Zeitstempel, Fortschritt,
   Abbrechen.
5. **#6 Eingabesprachen:** Standard de/en, weitere hinzufügen und entfernen,
   Auswahl pro Datei inklusive „automatisch“ (Standard). Automatisch prüft
   mehrere über die Aufnahme verteilte Stellen statt nur der ersten 30 s,
   weil Interviews oft mit Stille oder Smalltalk beginnen. Die erkannte
   Sprache wird vor dem Start angezeigt und lässt sich ändern.
6. **#7 Sprechertrennung:** sherpa-onnx, Sprecherzahl optional, Zuordnung der
   Segmente zu Sprechern.
7. **#8 Sprechende benennen + Markdown-Export:** Namensfelder, Rollen, Hörproben,
   Vorschau, Redeanteil, Speichern als `.md` (ab dann führend).
   **#24 Transkripte in der App bearbeiten:** folgt direkt auf #8, siehe
   „Bearbeiten in der App“.
8. **#9 Interview-Metadaten + Modellinfo im Kopf:** Felder für Studie,
   ID der teilnehmenden Person, Moderation und Aufnahmedatum (vorbelegt),
   dazu der Block `transcription:` im Front-Matter.
9. **#10 Glossar + wörtlich/geglättet:** Glossar in den Einstellungen und pro
   Datei, Füllwort-Modus inklusive Füllwortlisten für de/en.
10. **#11 Lesehilfen:** Markierung unsicherer Stellen und Pausen, beide Schwellen
    einstellbar und abschaltbar.
11. **#12 Pseudonymisierung:** Schalter pro Datei; Export nur mit Rolle und ID,
    ohne Quell-Dateinamen. Auch im Interviewtext: Namen aus Vorstellung und
    Anrede werden durch dieselbe Rolle/ID ersetzt, weitere Begriffe (Personen,
    Firmen, Orte) mit eigenem Platzhalter. Vor dem Export eine Prüfliste
    aller Fundstellen; die Originalfassung bleibt unverändert. Die
    Namenserkennung teilt sich die Grundlage mit #34.
12. **#13 Options-Profile:** benannte Profile, ein Standardprofil, Auswahl und
    Überschreiben pro Transkription, Verwaltung in den Einstellungen.
    Die Tickets #5–#12 legen ihre Optionen schon in einer gemeinsamen
    `Options`-Struktur ab. Dieses Ticket baut darauf Speichern, Laden und die
    Oberfläche, ohne dass etwas umgebaut werden muss.
13. **#14 Build:** `.app`/`.dmg` für Apple Silicon, beschrieben in `docs/build.md`.
    Dazu `THIRD_PARTY_NOTICES.md` und die ffmpeg-Lizenzinfos im Bundle sowie
    der Dialog „Über“ mit allen Lizenzen.

14. **#15 Zusatzformate (direkt nach v1):** Export als SRT, WebVTT und TXT.
    Gebaut als weitere Exporter auf derselben Segmentstruktur wie Markdown
    und im Speichern-Dialog wählbar. Die gewählten Formate werden Teil des
    Profils. Untertitel aus einer bearbeiteten `.md` bekommen geschätzte
    Zeiten pro Satz.
15. **#16 Stapelverarbeitung (nach v1):** mehrere Dateien in eine Warteschlange,
    nacheinander mit einem Profil. Mit Status pro Datei, Abbrechen und
    automatischem Speichern neben der Quelle oder in einem Zielordner.
    Sprecher werden danach pro Datei benannt.
16. **#17 Eine Spur pro Sprecher (nach v1):** mehrere Audiodateien oder Tonspuren
    (z. B. Zoom „separate audio per participant“) je einem Sprecher zuordnen.
    Jede Spur wird einzeln transkribiert und über die Zeitstempel
    zusammengeführt, ohne Diarisierung.
17. **#18 Zoom/Teams-VTT importieren (nach v1):** ein vorhandenes Transkript mit
    Sprecherangaben einlesen und mit Namen, Rollen, Metadaten und Profil ins
    eigene Format bringen, ohne neu zu transkribieren. Unsichere Stellen und
    Pausen sind dann nur eingeschränkt möglich.
18. **#19 Video per Link (nach v1):** YouTube- und andere Links in ein Feld
    einfügen. Die App lädt mit `yt-dlp` nur die Tonspur, danach läuft die
    normale Pipeline.
    - *Keine Lizenzprüfung:* Für die Rechte am Video sind die Nutzenden
      zuständig. Die App prüft und fragt nichts dazu.
    - Videos mit DRM, Login-Pflicht oder privaten Inhalten werden nicht
      unterstützt; es gibt keine Cookies.
    - *Metadaten:* URL, Titel und Kanal kommen ins Front-Matter
      (`source`, `source_title`, `source_channel`). Bei Pseudonymisierung
      entfallen URL und Titel.
    - *yt-dlp:* Es wird nicht gebündelt, weil es wegen YouTube-Änderungen
      oft Updates braucht. Die App lädt beim ersten Bedarf das offizielle
      Release-Binary nach `Application Support`. Ein Knopf „yt-dlp
      aktualisieren“ holt die neueste Version, inklusive Prüfsumme.
    - Die geladene Tonspur ist temporär und wird nach der Transkription
      gelöscht, außer man wählt „Audio behalten“.

Für später, als eigene Tickets ohne Umsetzung jetzt:

- **#20 Windows-Version:** Build, `platform/windows.css` im Fluent-Look,
  Mica, Windows-Menü und -Kurzbefehle, whisper.cpp mit Vulkan oder CUDA
  statt Metal.
- **#21 Linux-Version:** Build als AppImage und `.deb` über den Tauri-Bundler,
  mit `platform/linux.css` im GNOME/Adwaita-Look (Systemschrift über
  `system-ui`, Adwaita-Farben und -Radien, hell/dunkel nach
  `prefers-color-scheme`). whisper.cpp läuft auf der CPU, mit Vulkan, wenn
  verfügbar. Gebaut wird in einem Docker-Container oder per manuellem
  GitHub-Workflow, weil sich Linux nicht vom Mac aus cross-kompilieren lässt.
  Der Mehraufwand ist klein, solange v1 plattformneutral bleibt (siehe
  Regel unten). Der eigentliche Aufwand ist das Testen in einer Linux-VM.
- **#22 Intel-Support.**
- **#25 Aufnahme ab Zeitstempel anhören** (nach v1): Klick auf einen
  Zeitstempel im Editor spielt die Aufnahme ab dieser Stelle.
- **#27 Gemischtsprachige Interviews** (nach v1): Sprache pro Person oder
  Abschnitt erkennen, nach der Sprechertrennung (#7).
- **#23 Installation über Homebrew:** eigener Tap `ma6/homebrew-tap` mit
  Cask, gespeist aus GitHub-Releases (manueller Release-Workflow). Ohne
  Notarisierung fragt macOS beim ersten Start nach; für die offizielle
  Homebrew-Sammlung wäre Notarisierung nötig.

**Regel für v1, damit Windows und Linux billig bleiben:** keine
Mac-exklusiven APIs ohne Ersatz. Vibrancy, Menüleiste und Benachrichtigungen
laufen über plattformübergreifende Tauri-Plugins und werden pro Plattform
bedingt eingeschaltet. Pfade kommen nur aus Tauri `path` (App-Daten,
Downloads), nie hart kodiert als `~/Library/…`. Sidecars wie ffmpeg werden
pro Ziel-Triple gebündelt (`ffmpeg-aarch64-apple-darwin`,
`-x86_64-unknown-linux-gnu`, `-x86_64-pc-windows-msvc.exe`).

Der Gesamtplan kommt zusätzlich nach `docs/plaene/v1-transkription.md` und wird
in den Tickets verlinkt.

## Lizenz: MIT

MIT ist mit allen verwendeten Teilen vereinbar. Geprüft:

| Teil | Lizenz | Folge für uns |
|---|---|---|
| Tauri, Svelte, Vite | MIT / Apache-2.0 | Hinweis mitliefern |
| whisper.cpp / whisper-rs | MIT / Unlicense | Hinweis mitliefern |
| Whisper-Modelle (OpenAI) | MIT | werden geladen, nicht gebündelt |
| sherpa-onnx, ONNX Runtime | Apache-2.0 / MIT | Hinweis + NOTICE mitliefern |
| pyannote segmentation-3.0 | MIT | wird geladen |
| Sprecher-Embedding 3D-Speaker | Apache-2.0 | wird geladen. Modelle mit CC-BY-NC oder unklarer Lizenz werden bewusst nicht genutzt. |
| ffmpeg | LGPL-2.1 (nur in dieser Build) | siehe unten |
| yt-dlp | Unlicense | wird zur Laufzeit geladen |
| Schriften | Systemschriften | nichts gebündelt |

- **ffmpeg** ist die einzige Stelle mit Pflichten:
  - Es muss eine Build sein, die nur LGPL nutzt, also ohne `--enable-gpl`
    und ohne `--enable-nonfree` (kein x264/x265; zum Dekodieren reichen
    die eingebauten Decoder).
  - ffmpeg läuft als eigenes Programm (Sidecar) und wird nicht in die App
    gelinkt. Das ist mit MIT unproblematisch.
  - Mitgeliefert werden der LGPL-Lizenztext, die genaue Version und ein
    Link auf den Quellcode dieser Version.
  - `scripts/fetch-ffmpeg.sh` lädt oder baut die Binaries reproduzierbar
    und prüft mit `ffmpeg -version`, dass `--enable-gpl` nicht gesetzt ist.
- **Absicherung:**
  - `cargo-deny` mit einer Lizenz-Allowlist (MIT, Apache-2.0, BSD,
    ISC, Unlicense, Zlib, MPL-2.0, Unicode) für Rust
  - `license-checker` mit derselben Liste für npm
  - `cargo-about` erzeugt `THIRD_PARTY_NOTICES.md`.

  Läuft lokal per `scripts/check-licenses.sh`, kein CI nötig.
- **In der App:** „Über Wortlaut“ zeigt die eigene MIT-Lizenz
  und die Drittlizenzen.
- **Copyright-Zeile in `LICENSE`:** der Name aus dem GitHub-Profil
  (`gh api user`); fehlt er dort, frage ich nach.

## Kritische Dateien (neu)

- `src-tauri/src/{audio,transcribe,diarize,merge,export,models,options,profiles}.rs`: Rust-Kern
- `src-tauri/tauri.conf.json`: Sidecar `ffmpeg`, Bundle-Einstellungen
- `src/routes/…`, `src/lib/i18n/{de,en}.json`: UI und Übersetzungen
- `docs/entwicklung.md`, `docs/build.md`, `docs/plaene/v1-transkription.md`

## Test / Verifikation

- **Rust-Unit-Tests** (`cargo test`) für `merge` (Überlappungszuordnung,
  Zusammenfassen von Absätzen) und `export` (Markdown-Snapshot,
  Zeitformat, Front-Matter, Redeanteil, Pausen- und Unsicherheits-Markierung,
  Füllwort-Filter, Pseudonymisierung ohne Namen und Dateinamen) sowie
  `profiles` (Speichern, Laden, Standard, Überschreiben pro Datei
  verändert das Profil nicht, „Standard“ ist nicht löschbar).
- **End-to-End** mit `cargo tauri dev` und den YouTube-Ausschnitten aus
  `testdata/` (2 Sprecher, Deutsch und Englisch). Geprüft wird:
  Sprecher getrennt, Namen umbenannt, `.md` korrekt, erneutes Öffnen und
  Bearbeiten der `.md` (auch parallel in einem anderen Editor).
- **UI** in beiden Sprachen sowie hell und dunkel einmal durchklicken. Dabei
  wird auch das Umschalten im laufenden Betrieb über die Systemeinstellungen
  und über den App-Schalter geprüft. Kontrast wird stichprobenartig mit dem
  Accessibility Inspector gemessen.
- **Build:** Die `.dmg` startet auf einem Apple-Silicon-Mac.

## Doku

`docs/entwicklung.md`, `docs/build.md`, der Plan unter `docs/plaene/`, und
`CLAUDE.md` bekommt einen kurzen Projektüberblick. Die Doku wird im jeweiligen
Commit mitgezogen.

## Deploy

Kein Deploy-Workflow. Gebaut wird lokal als `.dmg`. Ein GitHub-Release-Workflow
(manuell per `workflow_dispatch`) wäre bei Bedarf ein späteres Ticket.

## Entscheidungen zu den früheren offenen Fragen

1. **App-Name:** „Wortlaut“ (#28), in allen Sprachen gleich. Bundle-Identifier
   `me.ma6.wortlaut`. Bis dahin hieß die App mit Arbeitstitel
   „text-transcription“.
2. **Signieren:** kein Developer-Account. Die App wird nur ad hoc signiert
   (`codesign -s -`, das macht Tauri automatisch), damit macOS sie auf Apple
   Silicon nicht als „beschädigt“ meldet. Beim ersten Start: Rechtsklick →
   Öffnen, oder unter *Datenschutz & Sicherheit* „Dennoch öffnen“.
   Das wird in `docs/build.md` beschrieben.
3. **Testaufnahme:** ein öffentliches Interview-Video von YouTube, eins auf
   Deutsch und eins auf Englisch, mit 2 Sprechern.  Der Ablauf:
   - mit `yt-dlp` nur die Tonspur laden
   - mit ffmpeg einen Ausschnitt von 3–5 Minuten schneiden
   - im Ordner `testdata/` ablegen, der in `.gitignore` steht. Die Aufnahmen
     kommen also nicht ins Repo.
   - Die Quell-URLs und Zeitbereiche kommen in `testdata/README.md`
     (ebenfalls ignoriert) und ein Skript `scripts/fetch-testdata.sh`
     (eingecheckt), damit die Testdaten reproduzierbar sind.
   - Zusätzlich eine kurze synthetische Aufnahme mit macOS `say` (zwei
     Stimmen) als kleines, deterministisches Fixture für automatisierte
     Tests der Sprechertrennung.
