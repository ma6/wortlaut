# Plan: Editor-Werkzeuge (prio-a, Dezember 2026)

Die fünf Tickets mit `prio-a` nach dem Brainstorming vom 2026-12-20. Alle
betreffen das Überarbeiten und Weiterverwenden eines Transkripts im Editor.
Reihenfolge: #96 → #97 → #98 → #99 → #103.

## Entscheidungen

- **#96:** Solange die Suchleiste offen ist, gehören ⌘G und ⇧⌘G der Suche,
  sonst wie bisher den unsicheren Stellen. Das Menü verschiebt die Kürzel
  mit, damit es immer das wahre Kürzel zeigt.
- **#99:** Zwei Menübefehle: „Als Zitat kopieren“ (⇧⌘C) und „Als
  pseudonymisiertes Zitat kopieren“ (⌥⇧⌘C).
- **#103:** Audio-Clips als M4A (AAC), Video-Clips mit Apples
  VideoToolbox neu kodiert, damit Anfang und Ende genau sitzen. Video nur
  unter macOS, Windows und Linux später.

## Gemeinsame Basis

- Beide Editoren liefern die Auswahl in Markdown-Offsets
  (`selection()`), genutzt von Zitat und Clip.
- Redebeiträge über `turnSpans` (`src/lib/document/retranscribe.ts`),
  Zeiten innerhalb eines Redebeitrags über `estimateTime`
  (`src/lib/review/review.ts`).

## #96 Suchen und Ersetzen

- Reine Suche mit geschützten Bereichen (Kopfzeile, Zeitstempel, Pausen,
  Notizen): solche Treffer werden gefunden, aber nicht ersetzt.
- Formatiert: ProseMirror-Plugin mit Dekorationen, Ersetzen als eine
  Transaktion (ein ⌘Z). Quelltext: Markierungen im Backdrop, Ersetzen als
  eine Eingabe (ein ⌘Z).
- Suchleiste über dem Text; Menü „Bearbeiten › Suchen“.

## #97 Wiedergabetempo

- 0,75- bis 2-fach, Tonhöhe bleibt (`preservesPitch`), in den Einstellungen
  gemerkt. Auswahl in der Wiedergabeleiste, Menü „Schneller“, „Langsamer“,
  „Normales Tempo“.

## #98 Laufenden Redebeitrag hervorheben

- Nur Dekoration, die Datei ändert sich nicht. Nur bei genauen Zeiten.
- Mitscrollen, außer in den letzten 3 Sekunden wurde gescrollt oder getippt.

## #99 Zitat kopieren

- Ohne Notizen und Markierungen unsicherer Wörter; Marken und Pausen
  bleiben. Mehrere Redebeiträge behalten ihre Personen.
- Pseudonymisiert: Namen wie in der pseudonymisierten Fassung, eigene
  Begriffe ersetzt.
- Zwischenablage über `tauri-plugin-clipboard-manager`, weil ein
  Menübefehl keine Nutzergeste ist.

## #103 Clip speichern

- ffmpeg zusätzlich mit Video-Decodern, AAC, `h264_videotoolbox`, MP4.
- Dialog: Anfang und Ende anpassen und anhören, Audio oder Video, Hinweis
  auf echte Stimmen und Gesichter. Kein Clip aus einer pseudonymisierten
  Fassung.
