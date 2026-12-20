# Priorisierung und Planung

Welches Ticket wann drankommt, steht nur in den
[Issues](https://github.com/ma6/wortlaut/issues), nicht hier. „Vor oder
nach 1.0“ ist kein Kriterium, die Labels `v1` und `nach-v1` gibt es nicht
mehr.

| Label | Bedeutung |
|---|---|
| `prio-a` | Als Nächstes |
| `prio-b` | Später |
| `prio-c` | Zuletzt |
| `später` | geplant, noch nicht terminiert |

Der Rest der Datei hält Entscheidungen und Begründungen zu einzelnen
Themen fest. Der Dateiname stammt aus der ersten Planung und bleibt, weil
Tickets darauf verlinken.

## Erste Einteilung (2026-12-15)

Bis auf #17 umgesetzt. Beschreibung der einzelnen Tickets:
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

## Annotation und Übersetzung (2026-12-16)

Grenze: Wortlaut beschreibt, *was* gesagt wurde und *wie*, nicht, was es
bedeutet. Codes, Themen und Highlights für die Auswertung baut Wortlaut
nicht; `==…==` ist für unsichere Wörter belegt.

- **#71 Transkriptions-Marken:** feste Liste in eckigen Klammern
  (`[lacht]`, `[unverständlich]`, `[überlappend]`, `[anonymisiert]`), per
  Menü und Kurzbefehl. Sprache der Oberfläche, beim Lesen beide Sprachen,
  nie nachträglich übersetzt. Whisper liefert solche Angaben nur
  gelegentlich und uneinheitlich; sie werden vereinheitlicht, nicht
  automatisch erkannt.
- **#72 Arbeitsnotizen:** HTML-Kommentare, beim Export wählbar, nie in der
  pseudonymisierten Fassung.
- **#73 Erfundene Texte in Stille** („Untertitel im Auftrag des ZDF“)
  erkennen.
- **Später, kein Ticket: automatische Übersetzung.** Grenzfall: keine
  Auswertung, aber ein neuer Text mit eigener Fehlerquelle; Füllwörter,
  unsichere Stellen und Pausen lassen sich nicht sinnvoll mitübersetzen.
  Whisper übersetzt nur ins Englische und schlechter als Transkribieren
  plus Übersetzen. Lokale Modelle brauchen eine Lizenzprüfung (NLLB ist
  nicht kommerziell, Opus-MT schwächer), Apples Übersetzung gibt es nur
  auf dem Mac. Falls doch: nur als übersetzte Kopie neben dem Original,
  im Front-Matter gekennzeichnet, nie im Editor.

## Exporte nach Notion und Confluence

#75–#77, Plan in [exporte.md](exporte.md).
