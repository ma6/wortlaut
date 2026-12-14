# Plan: v1 fertigstellen (#9, #10, #11, #34, #12, #13, #14)

Freigegeben am 2026-12-14.

## Context

Für v1 fehlen noch sechs Tickets, dazu kommt #34. Alle Pläne wurden
gemeinsam abgenommen, gebaut wird am Stück, getestet am Ende gemeinsam.
Die Grundlage ist [v1-transkription.md](v1-transkription.md).

**Reihenfolge:** #9 → #10 → #11 → #34 → #12 → #13 → #14.
- Profile (#13) kommen spät, weil sie alle Optionen der Tickets davor
  speichern.
- #12 nutzt die Namenserkennung aus #34.

**Gemeinsame Grundlage:**
- Neu ist `src/lib/options.ts` mit `TranscriptionOptions`. Dort stehen
  Sprache, Modell, Sprecherzahl, Modus, Glossar, beide Schwellen,
  Pseudonymisierung, Studie und Moderation, dazu `DEFAULT_OPTIONS`.
- #10 bis #12 hängen ihre Felder dort an. #13 speichert genau diese Struktur
  als Profil.
- Die Optionen wählst Du vor dem Transkribieren in einer neuen Komponente
  `OptionsForm.svelte`. Sie steht im Importbereich unter „Weitere Optionen“
  (aufklappbar) und wird in #13 auch für die Profilverwaltung verwendet.
- Der Export bleibt in TypeScript (`src/lib/export/markdown.ts`). Er hat
  jedes Wort mit Zeit und Wahrscheinlichkeit (`turn.words`). In Rust ändert
  sich nur, dass ein Prompt an Whisper geht.

---

## #9 Interview-Metadaten und Transkriptionsinfo

- **Felder:**
  - Studie (`study`)
  - ID der teilnehmenden Person (`participant`, z. B. „P07“)
  - Moderation (`moderator`)
  - Aufnahmedatum (`recorded`, ISO-Datum)

  Sie stehen nach dem Transkribieren als Block „Interview“ über der
  Personenliste und im Editor als bearbeitbares Formular. Leere Felder
  kommen nicht ins Front-Matter.
- **Aufnahmedatum vorbelegt:**
  - aus `probe.creationTime`, umgerechnet in das lokale Datum
  - sonst aus dem Änderungsdatum. Dafür bekommt `ProbeResult` in
    `src-tauri/src/audio.rs` das neue Feld `modifiedTime`.
- **Front-Matter in fester Reihenfolge:** title, study, participant,
  moderator, recorded, source, duration, language, speakers, transcription.
- Der Block `transcription:` bekommt `profile`, `mode`, `glossary` und
  `reading_aids`, sobald es sie gibt (ab #10, #11, #13). `model`,
  `diarization`, `app` und `created` gibt es schon.
- **`frontmatter.ts`** bekommt `setField(key, value | null)`. Fehlende
  Schlüssel werden an der richtigen Stelle der festen Reihenfolge eingefügt,
  unbekannte Schlüssel bleiben, wo sie sind. `meta()` liest die neuen Felder.
- **Tests:** Snapshots `named`/`unnamed`/`plain` mit den neuen Feldern;
  `setField` (Einfügen, Ändern, Löschen); Kommentare bleiben erhalten.
- **Commits:**
  1. `[#9] feat(import): prefill the recording date`
  2. `[#9] feat(export): interview details in the front matter`

## #10 Glossar und Modus wörtlich/geglättet

- **Glossar:**
  - Begriffe eingeben, einer pro Zeile, im OptionsForm.
  - Whisper bekommt sie als `initial_prompt`.
  - Rust: `Options` bekommt `prompt: Option<String>`, das an
    `params.set_initial_prompt` geht. Den Prompt baut TypeScript
    (`buildPrompt(options, language)`, getestet).
- **Wörtlich:**
  - Der Prompt beginnt mit einem kurzen Satz voller Füllwörter (de: „Ähm,
    also, äh, ich mein, hm …“, en: „Um, uh, so, hmm …“), damit Whisper
    sie behält. Danach folgt das Glossar.
- **Geglättet:**
  - Der Export entfernt Füllwörter auf Wortebene und räumt Kommas und
    Großschreibung am Satzanfang auf.
  - Die Listen stehen in `src/lib/export/fillers.ts`:
    - de: äh, ähm, öh, öhm, hm, hmm, ehm
    - en: uh, um, uhm, er, erm, hmm, mm
  - Zustimmung („mhm“) und Wörter mit eigener Bedeutung („like“, „also“)
    bleiben stehen.
- **Front-Matter:** `mode: verbatim | smoothed` und `glossary: […]`.
- **Standard:** wörtlich, Glossar leer.
- **Tests:** Prompt-Bau; Füllwörter entfernen mit Satzzeichen und
  Großschreibung („Ähm, also ich …“ → „Also ich …“); nichts zu viel
  entfernt.
- **Commits:**
  1. `[#10] feat(transcribe): pass a glossary prompt to whisper`
  2. `[#10] feat(export): smoothed mode without filler words`

## #11 Lesehilfen: unsichere Stellen und Pausen

- **Text aus Wörtern:** Der Export setzt den Text eines Redebeitrags aus
  `turn.words` zusammen, mit der neuen Funktion
  `renderTurnText(words, aids)`. Sie markiert unsichere Wörter, entfernt
  Füllwörter (#10) und fügt Pausen ein, in einem Durchgang.
- **Unsichere Stellen:**
  - Wörter mit einer Wahrscheinlichkeit unter der Schwelle (Standard 0,5)
    werden zu `==Wort==`.
  - Benachbarte unsichere Wörter bilden eine gemeinsame Markierung
    (`==zwei Wörter==`).
  - Satzzeichen bleiben außerhalb der Markierung.
- **Pausen:**
  - Lücken zwischen Wörtern ab der Schwelle (Standard 3 s) werden zu
    `[Pause 6 s]` (ganze Sekunden).
  - Liegt die Pause vor einem Sprecherwechsel, steht sie am Anfang des
    nächsten Beitrags.
- **Einstellbar:** Beide Schwellen lassen sich im OptionsForm einzeln
  abschalten (Schalter plus Zahl).
  - Front-Matter: `reading_aids: {uncertain_below: 0.5, pauses_from: 3}`.
    Was abgeschaltet ist, fehlt dort.
- Der Editor zeigt beides schon richtig an (Syntax aus #24).
- **Tests:**
  - Markieren und Zusammenfassen
  - Pausen in einem Beitrag und beim Sprecherwechsel
  - beide Schwellen abgeschaltet: Text wie bisher
  - Round trip der neuen Snapshots im Editor byte-genau
- **Commit:** `[#11] feat(export): mark uncertain words and long pauses`

## #34 Namen aus der Vorstellung vorschlagen

- **Neues Modul** `src/lib/names/detect.ts`, rein und getestet, ohne
  Modell. Es arbeitet auf `{speaker, text}[]` und läuft deshalb im Import
  *und* im Editor. Dort werden die Beiträge aus den Zeilen
  `**Name** [hh:mm:ss]` gelesen.
- **Hinweise mit Gewicht:**
  - *Stark (2):* Vorstellungen in den ersten 3 Beiträgen einer Person:
    - de: „mein Name ist X“, „ich heiße X“
    - en: „my name is X“, „call me X“
  - *Schwach (1):*
    - de: „ich bin (der/die)? X“
    - en: „I'm X“, „I am X“
  - *Anrede (1):* „Danke, X“, „Hallo X“, „Hi X“, „Thanks, X“ in den ersten
    5 Minuten. Das ist ein Hinweis auf die *nächste* sprechende Person
    (bei 2 Personen: die andere).
- **Wann ein Name als Kandidat gilt:**
  - X ist ein Wort mit Großbuchstaben am Anfang (Unicode), optional mit
    einem zweiten Wort danach.
  - Dahinter folgt ein Satzende, ein Komma, „und“/„and“ oder das Ende des
    Beitrags.
  - Eine Ausschlussliste filtert Rollen, Berufe, Nationalitäten,
    Wochentage und Monate (z. B. „Designerin“, „Product Owner“,
    „Deutsch“).
- **Vorschlag:**
  - nur wenn die Summe für eine Person mindestens 2 ist, der Name eindeutig
    ist und nicht schon zu einer anderen Person passt
  - Sonst kommt kein Vorschlag.
- **Oberfläche:**
  - Unter einem *leeren* Namensfeld steht „Vorschlag: Søren“ mit dem
    Fundsatz als Zitat und dem Button „Übernehmen“. Das gilt für
    `PeopleList.svelte` (Import) und die Personentabelle im Editor.
  - Nichts wird ungefragt eingetragen.
- **Tests:**
  - Beispielsätze de/en
  - Fehlalarme: „Ich bin Designerin“, „I'm Sure“
  - Anrede an die andere Person
  - kein Vorschlag bei Widerspruch
- **Commits:**
  1. `[#34] feat(names): detect names from introductions`
  2. `[#34] feat(ui): suggest names for people`

## #12 Pseudonymisierung (mit lokalem Erkennungsmodell)

- **Grundsatz:** Die Originaldatei bleibt unverändert, mit Namen. Es
  entsteht eine **eigene pseudonymisierte Datei** `<name>-pseudonym.md`.
- **Pseudonym pro Person:**
  - Moderation → „Moderation“, Beobachtung → „Beobachtung“
  - Teilnehmende Person → ihre ID aus #9 („P07“), ohne ID „Teilnehmende
    Person“
  - Gibt es eine Rolle mehrfach, wird durchnummeriert („Moderation 2“).
  - Englischer Export: „Moderator“, „Participant“, „Observer“.
- **Fundstellen im Text,** aus drei Quellen:
  1. *Bekannte Namen:* Name, Vorname allein, Nachname allein, jeweils mit
     Genitiv (Sørens, Søren's, Søren’s). Dazu Namen aus #34, auch wenn die
     Kopfzeile nur „Person 1“ sagt.
  2. *Erkennungsmodell (NER):* GLiNER multi v2.1 (Apache-2.0, mehrsprachig)
     findet Personen, Organisationen und Orte.
     - Für Personen, die zu keiner sprechenden Person passen, schlägt die
       App „[Person A]“, „[Person B]“ … vor. Für Organisationen „[Firma]“,
       für Orte „[Ort]“.
  3. *Eigene Begriffe:* Begriff plus Platzhalter, frei wählbar.
     - Sie werden im Front-Matter des Originals gespeichert
       (`pseudonyms: [{term, placeholder}]`), damit ein späterer Export
       sie wieder nutzt.
- **Modell:**
  - Optionaler Download in der Modellverwaltung wie Whisper, mit Prüfsumme.
    Er ist nicht Teil der Einrichtung.
  - Dateien:
    - `onnx-community/gliner_multi-v2.1` (int8, ca. 350 MB, plus
      `tokenizer.json` 16 MB)
    - `libonnxruntime.dylib` in der Version, die `ort` erwartet
  - Inferenz in Rust über das Crate `gline-rs` (Apache-2.0) mit
    `ort`-Feature `load-dynamic`.
    - Grund: sherpa-onnx bringt onnxruntime statisch mit. Eine zweite,
      fest gelinkte Kopie würde kollidieren.
    - Neues `src-tauri/src/names.rs` mit dem Befehl
      `find_entities(texts)`. Er arbeitet in Stücken pro Satz und meldet
      seinen Fortschritt per Event.
  - Ohne das Modell funktioniert alles mit Quelle 1 und 3. Die Prüfliste
    bietet dann den Download an.
- **Ablauf:**
  - **„Pseudonymisierte Fassung speichern …“** gibt es im Editor (Button
    und Menü „Ablage“).
  - Ist der Schalter „Pseudonymisieren“ für die Transkription an (Teil der
    Optionen und später des Profils), öffnet sich die Prüfliste direkt nach
    dem ersten Speichern.
- **Prüfliste** (eigene Ansicht, `PseudonymReview.svelte`):
  - Fundstellen gruppiert nach Begriff („Søren, 7 Stellen → Moderation“)
    und aufklappbar zu jeder Stelle mit Kontext.
  - Jede Stelle lässt sich einzeln übernehmen oder auslassen, jede Gruppe
    ganz.
  - Der Platzhalter ist änderbar, Begriffe lassen sich hinzufügen.
  - Deutlicher Hinweis: „Die Suche findet nicht jeden Namen. Lies die Datei
    vor dem Weitergeben durch.“
  - Danach der Speichern-Dialog.
- **Ausgabe:**
  - Kopfzeilen und `speakers` erhalten die Pseudonyme.
  - `moderator` wird zur Rolle.
  - Es entfallen `source` und der Dateiname, außerdem `title`, wenn er Namen
    oder den Dateinamen enthält. Dann heißt die Datei „Interview P07“.
  - Neu kommt `pseudonymized: true` dazu.
  - Platzhalter stehen in eckigen Klammern. Der Editor bewahrt sie ohne
    Escaping: neuer Knoten `placeholder` in `syntax.ts`.
- **Tests:**
  - Nach dem Export steht kein Name mehr in der Datei, auch keine Variante
    (Vorname, Nachname, Genitiv).
  - Ausgelassene Stellen bleiben stehen.
  - Das Original ist byte-gleich.
  - Ein Rust-Test für `names.rs` mit einem Beispielsatz läuft, wenn das
    Modell lokal liegt. Sonst wird er übersprungen, wie die
    Testdata-Tests.
- **Erster Schritt ist ein Machbarkeitstest:** `gline-rs` mit
  dynamisch geladener onnxruntime neben sherpa-onnx in einer Debug-Build.
  - Klappt das nicht, halte ich an und lege Dir eine Alternative vor
    (z. B. NER als eigener Sidecar-Prozess).
- **Commits:**
  1. `[#12] feat(names): find people, companies and places with a local model`
  2. `[#12] feat(export): pseudonymise transcripts`
  3. `[#12] feat(ui): review findings before saving the pseudonymised version`

## #13 Options-Profile

- **Speicherort:** Profile liegen als JSON in
  `<App-Daten>/profiles/<uuid>.json`, mit `{id, name, options}`.
  - Neues `src-tauri/src/profiles.rs` mit `list_profiles`, `save_profile`
    und `delete_profile`. Die IDs werden geprüft, die Dateien atomar
    geschrieben.
  - Die Werte prüft TypeScript. Unbekannte oder kaputte Werte fallen auf
    den Standard zurück.
- **„Standard“:**
  - Beim ersten Start angelegt mit `DEFAULT_OPTIONS` und dem Modell aus der
    Einrichtung.
  - Es ist nicht löschbar, aber änderbar.
  - Welches Profil Standard ist, steht in der neuen Einstellung
    `defaultProfile`.
- **Ein Profil enthält:**
  - Sprache, Modell, Sprecherzahl
  - Standardrollen (Rolle pro Person in Reihenfolge, z. B. Person 1 =
    Moderation)
  - Modus, Glossar, beide Schwellen
  - Pseudonymisieren
  - Studie, Moderation
- **Import:**
  - Oben steht die Auswahl „Profil“, das Standardprofil ist vorausgewählt.
  - Werte lassen sich für diese Datei ändern. Geänderte Felder sind mit
    einem Wort gekennzeichnet („geändert“).
  - Daneben „Als neues Profil speichern …“ und „Profil aktualisieren“.
  - Das Glossar ist pro Datei ergänzbar.
- **Einstellungen,** neuer Bereich „Profile“:
  - Liste der Profile, Bearbeiten mit demselben `OptionsForm`
  - Umbenennen, Duplizieren, „Als Standard verwenden“
  - Löschen mit den Buttons „Profil ‚X‘ löschen“ / „Profil behalten“
- **Front-Matter:** `transcription.profile` mit dem Profilnamen.
- **Modell:**
  - `settings.whisperModel` bleibt nur der Startwert für „Standard“.
  - Spracherkennung und Transkription nehmen das Modell des Profils.
- **Tests:**
  - Rust: Speichern, Laden, Löschen, ungültige ID
  - TypeScript:
    - Prüfen und Ergänzen fehlender Felder
    - Ändern pro Datei lässt das Profil unverändert
    - „Standard“ lässt sich nicht löschen
- **Commits:**
  1. `[#13] feat(profiles): store option profiles`
  2. `[#13] feat(ui): choose and manage profiles`

## #14 Build: .dmg für Apple Silicon

- **Konfiguration:** `bundle.macOS.signingIdentity: "-"` (ad hoc), Ziel
  `aarch64-apple-darwin`, Bundles `app` und `dmg`.
- **Lizenzhinweise:**
  - `scripts/make-notices.sh` erzeugt `THIRD_PARTY_NOTICES.md`:
    - Rust über `cargo-about` (Vorlage `about.hbs`, `about.toml`)
    - npm über `license-checker` (nur ausgelieferte Pakete)
    - feste Einträge für ffmpeg (LGPL, Version, Quelle), sherpa-onnx und
      onnxruntime sowie die geladenen Modelle
  - Die Datei wird eingecheckt. `check-licenses.sh` warnt, wenn sie veraltet
    ist.
- **Bundle-Ressourcen:** `LICENSE`, `THIRD_PARTY_NOTICES.md` und
  `licenses/ffmpeg/*`.
- **„Über Wortlaut“:** ein eigenes kleines Fenster (Route `/about`) statt
  des macOS-Standarddialogs, mit:
  - Version und MIT-Lizenz
  - „Drittlizenzen anzeigen“: Der Text wird aus den Ressourcen gelesen und
    scrollbar angezeigt.
  - Der Menüpunkt öffnet dieses Fenster.
- **`docs/build.md`:** Voraussetzungen, Fetch-Skripte, Build-Befehl, wo die
  `.dmg` landet.
  - *Erster Start ohne Developer-Account:* Systemeinstellungen →
    Datenschutz & Sicherheit → „Dennoch öffnen“. Seit macOS 15 reicht
    Rechtsklick → Öffnen nicht mehr.
- **README:** Abschnitt „Install“ auf die `.dmg` umstellen.
- **Commits:**
  1. `[#14] chore(build): bundle an ad-hoc signed dmg with licence notices`
  2. `[#14] feat(ui): about window with licences`

---

## Doku (in den jeweiligen Commits)

- `docs/entwicklung.md`: Options-Struktur, Export aus Wörtern,
  Namenserkennung, NER-Modell, Profile
- `docs/sprache.md`: Glossar um Profil, Pseudonym, Prüfliste, Vorschlag,
  wörtlich/geglättet und Lesehilfen erweitern
- `docs/plaene/v1-transkription.md`: Abschnitte anpassen (Pseudonymisierung
  mit Modell, Profile als Dateien)
- `README.md`: Optionen, Profile, Pseudonymisierung (mit dem Hinweis auf
  Unvollständigkeit), Namensvorschläge, das NER-Modell unter „Models and
  licences“, Installation per `.dmg`
- Issue #12 bekommt das Kriterium „optionales lokales Erkennungsmodell“.

## Test

**Während des Baus** läuft nach jedem Ticket:
- vitest, `npm run check`, `cargo test` und `cargo fmt`/`clippy`
- `check-licenses.sh`, sobald neue Abhängigkeiten dazukommen (gline-rs,
  ort, tokenizers, cargo-about)

**Am Ende gemeinsam** (Du klickst, ich prüfe Dateien und Screenshots):
1. **Import mit dem Profil „Standard“:**
   - Aufnahmedatum vorbelegt
   - Glossarbegriff wird richtig geschrieben
   - Front-Matter vollständig
2. **Geglättet gegen wörtlich:** dieselbe Aufnahme zweimal, die Füllwörter
   fehlen bzw. bleiben.
3. **Lesehilfen:** `==…==` und `[Pause …]` erscheinen im Editor richtig;
   abgeschaltet fehlen sie.
4. **Namensvorschläge** bei einem Ausschnitt mit Vorstellung, im Import
   und im Editor.
5. **Pseudonymisierte Fassung:**
   - Modell laden, Prüfliste, eine Stelle auslassen, speichern
   - `grep` nach allen Namen findet nur die ausgelassene Stelle
   - das Original ist unverändert (Hash)
6. **Profile:**
   - anlegen, ändern pro Datei (das Profil bleibt gleich), aktualisieren,
     duplizieren, löschen
   - „Standard“ lässt sich nicht löschen
   - der Profilname steht im Front-Matter
7. **`.dmg`:**
   - bauen, in `/Applications` kopieren, mit Quarantäne-Flag starten (über
     „Dennoch öffnen“)
   - Transkription läuft (Metal), „Über Wortlaut“ zeigt die Lizenzen

## Abschluss, Push, Deploy

- **Commits:**
  - Jeder Commit wird nach den Prüfungen direkt gepusht (fetch, rebase,
    push).
  - Kein Commit trägt `Closes`, weil getestet wird erst am Ende.
- **Nach dem gemeinsamen Test:**
  - Fehler, die wir finden, behebe ich in Commits mit Ticketnummer.
  - Danach schließe ich jedes Ticket mit `gh issue close #N` und einem
    Kommentar „gemeinsam getestet“.
- **Deploy:** gibt es keinen. Die `.dmg` entsteht lokal. Ein
  Release-Workflow wäre ein eigenes Ticket.

## Entscheidungen, die Du kennen solltest

- **Das Original behält die Namen.** Pseudonymisiert wird nur in eine eigene
  Datei. Der Schalter pro Transkription öffnet die Prüfliste nach dem
  Speichern automatisch.
- **NER-Modell in #12** (Deine Wahl):
  - Der Download ist optional (ca. 370 MB).
  - Ohne das Modell funktionieren die bekannten Namen und die eigenen
    Begriffe weiter.
- **#34 kommt ohne Modell aus.** Eine schwache Vorstellung allein („ich bin
  X“) reicht nicht für einen Vorschlag.
- **Füllwörter** werden nur beim Export entfernt. Das Transkript im
  Zwischenstand behält sie.
- **Lesehilfen und der geglättete Modus** wirken nur beim Erzeugen des
  Transkripts. Ein späteres Umschalten im Editor ist nicht vorgesehen.
- **„Über Wortlaut“** ist ein eigenes Fenster und nicht der Standarddialog
  von macOS, weil der keine langen Lizenztexte zeigen kann.
