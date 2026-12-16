# Nach v1: Priorisierung

Stand 2026-12-15. Die acht Tickets mit Label `nach-v1` sind in A und B
geteilt (Labels `prio-a`, `prio-b`). A wird in einem Paket umgesetzt,
Reihenfolge #35 → #25 → #15 → #16, weil der Stapel die Exportformate
nutzt. Beschreibung der einzelnen Tickets:
[v1-transkription.md](v1-transkription.md), Abschnitt „Tickets und
Reihenfolge“.

| Prio | Ticket | Warum |
|---|---|---|
| A | #35 Sprecherwechsel mitten im Satz | Betrifft jedes Transkript, Nacharbeit heute hoch |
| A | #25 Aufnahme ab Zeitstempel anhören | Kern beim Korrigieren: unsichere Stellen prüfen |
| A | #15 SRT, WebVTT, TXT | Untertitel und Klartext für Clips und andere Tools |
| A | #16 Stapelverarbeitung | Eine ganze Studie in einem Durchgang |
| B | #18 Zoom/Teams-VTT importieren | Praktisch, aber Nebenweg zur eigenen Transkription |
| B | #17 Eine Tonspur pro Person | Selten verfügbar, viel Aufwand |
| B | #27 Gemischtsprachige Interviews | Aufwendig, braucht zweisprachige Testaufnahme |
| B | #19 Video per Link (yt-dlp) | Wartung von yt-dlp, kein Interview-Kern |

## Paket A in Kürze

- **#35:** Nach der bestehenden Glättung zwei Schritte in `diarize.rs`:
  kurze Läufe (< 1 s) mitten im Satz gehen an die Nachbarperson, innerhalb
  eines Satzes gewinnt die Person mit mindestens 60 % der Wörter. Ganze
  kurze Sätze („Ja.“) bleiben.
- **#25:** Aufnahme neben der `.md` suchen oder einmal wählen (lokal
  gemerkt), Wiedergabe über das Asset-Protokoll, sonst über eine WAV.
  Klick auf Zeitstempel, Wiedergabeleiste, Menü „Wiedergabe“.
- **#15:** Gemeinsame Cue-Struktur, Exporter SRT, WebVTT, TXT; aus
  Wortzeiten (nach der Transkription, Profiloption) oder geschätzt aus der
  `.md` (Menü „Ablage → Exportieren …“).
- **#16:** Mehrere Dateien öffnen startet den Stapel: ein Profil, Ziel
  neben der Aufnahme oder in einem Ordner, Status pro Datei, Abbrechen,
  nie überschreiben. Benennen danach im Editor.

## Überarbeiten und Sprachwechsel (2026-12-16)

- **#58 Unsichere Stellen überarbeiten:** Die App sammelt alle `==…==`,
  springt zur ersten und nach jeder Entscheidung zur nächsten; Liste nach
  Wortlaut gruppiert, Anhören ab geschätzter Stelle.
- **#59 Korrekturen ins Glossar:** „Alle ersetzen“ im Transkript, „Für
  Profil … merken“ legt Glossar-Eintrag und Ersetzung `falsch → richtig`
  an; Ersetzungen wirken nach jeder Transkription.
- **#60 Sprachwechsel:** Gemischte Sprachen erkennen auch Wechsel über die
  Zeit (Blöcke, unsichere Stück für Stück); im Editor „Stelle neu
  transkribieren“.
