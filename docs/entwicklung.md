# Entwicklung

## Voraussetzungen (macOS, Apple Silicon)

- Xcode Command Line Tools: `xcode-select --install`
- Rust (stable): `brew install rust` oder über rustup
- Node.js 22 oder neuer
- `cmake` für whisper.cpp: `brew install cmake`
- Für die Lizenzprüfung: `cargo install cargo-deny --locked`

**Fehler „'mutex' file not found“ beim Bau von whisper-rs-sys:** Ein Rest
alter Command Line Tools in `/Library/Developer/CommandLineTools/usr/include/c++/v1`
(nur wenige Einträge) verdeckt die C++-Header des SDK. Den Ordner löschen
(`sudo rm -rf /Library/Developer/CommandLineTools/usr/include/c++`) oder die
Command Line Tools neu installieren. Vorübergehend hilft
`export CXXFLAGS="-nostdinc++ -isystem $(xcrun --show-sdk-path)/usr/include/c++/v1"`.

## Starten

```sh
npm install
scripts/fetch-ffmpeg.sh     # einmalig, baut ffmpeg/ffprobe (ca. 1 Minute)
scripts/fetch-sherpa-onnx.sh  # einmalig, lädt sherpa-onnx (23 MB, geprüft)
scripts/fetch-onnxruntime.sh  # einmalig, lädt ONNX Runtime (8 MB, geprüft)
npm run tauri dev
```

Ohne die ffmpeg-Sidecars in `src-tauri/binaries/` und das sherpa-onnx-Archiv in
`src-tauri/vendor/` bricht der Rust-Build ab.

Das öffnet die App mit Hot Reload für die Oberfläche. Änderungen am Rust-Code
lösen einen Neustart aus.

## ffmpeg

`scripts/fetch-ffmpeg.sh` lädt den Quellcode einer festen ffmpeg-Version
(Prüfsumme im Skript), baut daraus statische, kleine Programme (je ca. 5 MB)
und legt sie als `src-tauri/binaries/ffmpeg-<target-triple>` und
`ffprobe-<target-triple>` ab. Aktiviert sind Audio-Decoder, die
Container der unterstützten Formate und der WAV-Export fürs Transkribieren,
dazu für Clips (#103) AAC in M4A. Unter macOS kommen Video-Decoder (H.264,
HEVC, MPEG-4, VP8, VP9, ProRes, MJPEG), Skalierung und der H.264-Encoder
von VideoToolbox mit MP4 dazu; VideoToolbox gehört zum System, x264 (GPL)
bleibt draußen. Unter Windows und Linux gibt es deshalb nur Audio-Clips. Das Skript bricht ab,
wenn die Build GPL- oder nonfree-Teile enthält, und schreibt die LGPL-Hinweise
nach `src-tauri/licenses/ffmpeg/`.

Neue ffmpeg-Version: `VERSION` und `SHA256` im Skript anpassen, die Signatur
(`.asc`) mit dem FFmpeg-Release-Key prüfen, dann `scripts/fetch-ffmpeg.sh --force`.

## sherpa-onnx

Die Sprechertrennung nutzt das Crate `sherpa-onnx` (k2-fsa, Apache-2.0), das
vorgebaute statische Bibliotheken samt onnxruntime (MIT) einbindet. Sein
Build-Skript würde das Archiv beim Bauen ungeprüft von GitHub laden. Deshalb
lädt `scripts/fetch-sherpa-onnx.sh` es mit fester SHA-256 nach
`src-tauri/vendor/sherpa-onnx/`, und `src-tauri/.cargo/config.toml` zeigt
`SHERPA_ONNX_ARCHIVE_DIR` dorthin.

Neue Version: Crate-Version in `Cargo.toml` und `VERSION` im Skript gleich
setzen, die SHA-256 aus dem GitHub-Release (Feld „digest“ des Archivs)
eintragen, Skript ausführen.

## ONNX Runtime und Namenserkennung

Die Namenserkennung für die Pseudonymisierung (#12) läuft mit GLiNER multi
v2.1 (Apache-2.0) über das Crate `gline-rs` (Apache-2.0) und `ort`.

- **Laufzeit:** sherpa-onnx linkt onnxruntime statisch. Eine zweite,
  gelinkte Kopie würde kollidieren, deshalb nutzt `ort` das Feature
  `load-dynamic` und lädt `libonnxruntime.dylib` erst zur Laufzeit.
  `scripts/fetch-onnxruntime.sh` lädt die Version, die `ort` 2.0.0-rc.9
  erwartet (1.20.1), mit fester SHA-256 nach `src-tauri/vendor/onnxruntime/`.
  In der App liegt sie unter `Contents/Frameworks` (`bundle.macOS.frameworks`).
  `ORT_LIB_LOCATION` in `.cargo/config.toml` hält das Build-Skript von `ort`
  davon ab, selbst Binaries zu laden.
- **Modell:** fp16-Fassung (580 MB) plus `tokenizer.json`, geladen über die
  Modellverwaltung (Art `names`, optional). Die int8-Fassung ist kleiner,
  liefert aber für eindeutige Namen nur 0,06 bis 0,38 statt 0,95.
- **Befehl** `find_entities(texts)` (`src-tauri/src/names.rs`): Labels
  `person`, `organization`, `location`, Schwelle 0,5, in Gruppen zu 8 Texten
  mit Fortschritt über `names://progress`. Das Modell bleibt nach dem ersten
  Laden im Speicher. Etwa 75 ms pro Satz auf einem M2.
- Test mit Modell:
  `TT_GLINER=<Ordner mit model_fp16.onnx und tokenizer.json> cargo test --release -- --ignored finds_names_with_the_model`

## App-Icon

Quelle sind zwei SVGs in `src-tauri/icons/source/`: deutsche
Anführungszeichen „ “ in Pfirsich `#F2B8A0` auf Aubergine `#3A2340`.

- `wortlaut.svg`: 1024 × 1024 mit dem unter macOS üblichen Rand um die
  abgerundete Fläche. Daraus entstehen `icon.icns` (macOS) und die PNGs, die
  Linux und `tauri dev` verwenden.
- `wortlaut-full.svg`: dieselbe Fläche ohne Rand (`viewBox="0 0 100 100"`).
  Daraus entstehen `icon.ico`, `Square*Logo.png` und `StoreLogo.png` für
  Windows, wo Icons ihre Fläche füllen.

Nach einer Änderung an den SVGs alle Icons neu erzeugen und einchecken:

```sh
scripts/make-icons.sh
```

Das Skript ruft zweimal `tauri icon` auf und löscht die mit erzeugten
Android- und iOS-Icons.

## Modelle

Die Modelle werden nicht mit der App ausgeliefert, sondern in den
Einstellungen geladen, nach `<App-Daten>/models/`, unter macOS
`~/Library/Application Support/com.martin-gude.wortlaut/models/`.

Bis 0.1.x hieß die Kennung `me.ma6.wortlaut` (#50). Beim Start zieht
`src-tauri/src/migrate.rs` App-Daten (Modelle, Profile, `settings.json`)
und Cache in die neuen Ordner um, wenn es dort noch nichts gibt. Damit das
vor dem ersten Lesen der Einstellungen passiert, legt `setup` das
Hauptfenster selbst an (`"create": false` in `tauri.conf.json` und
`tauri.macos.conf.json`, das die Fensterliste ganz ersetzt). Ältere
Daten unter `me.ma6.text-transcription` (vor #28) zieht die App nicht um.

- Katalog mit URL, Größe, SHA-256 und Lizenz: `src-tauri/src/models.rs`
  (`CATALOG`). Ein neues Modell braucht alle vier Angaben; ein Test prüft
  den Katalog.
- Downloads landen zuerst in `<datei>.part`, werden fortgesetzt (HTTP-Range)
  und erst nach geprüfter Prüfsumme umbenannt. Eine vorhandene Datei mit
  richtiger Größe gilt als installiert.
- Vor dem Download prüft die App den freien Speicherplatz.
- Netztest: `cd src-tauri && cargo test -- --ignored` lädt das kleinste
  Modell (6 MB), bricht ab, setzt fort und prüft die Prüfsumme.

| Modell | Zweck | Größe | Lizenz |
|---|---|---|---|
| large-v3-turbo | Spracherkennung, genau (Standard) | 1,6 GB | MIT |
| small | Spracherkennung, schnell | 488 MB | MIT |
| pyannote-segmentation-3.0 | Sprechertrennung: wer spricht wann | 6 MB | MIT |
| 3D-Speaker CAM++ (VoxCeleb) | Sprechertrennung: Stimmen unterscheiden | 30 MB | Apache-2.0 |

## Transkription

`src-tauri/src/transcribe.rs` ruft whisper.cpp über `whisper-rs` auf, unter
macOS mit Metal. Der Rust-Build kompiliert whisper.cpp mit, beim ersten Mal
dauert das einige Minuten.

- Eingabe ist die WAV aus `audio::prepare`, Ergebnis ein `Transcript` mit
  Segmenten und Wörtern (Zeiten in Sekunden, Wahrscheinlichkeit pro Wort =
  kleinste der Tokens). Es bleibt im Speicher, bis #8 es speichert.
- `Options` (Rust) ist, was whisper braucht: Modell, Sprache und `prompt`.
  Alles, was man vor dem Transkribieren wählt, steht in
  `TranscriptionOptions` (`src/lib/options.ts`); Profile (#13) speichern
  diese Struktur. Neue Optionen kommen dort hinzu.
- **Profile (#13):** Eine JSON-Datei pro Profil in
  `<App-Daten>/profiles/<id>.json` mit `{name, options}`.
  `src-tauri/src/profiles.rs` speichert nur: IDs aus `[a-z0-9-]`,
  atomares Schreiben, kaputte Dateien werden beim Lesen übersprungen,
  „standard“ wird nicht gespeichert (#67, `Protected`), nur gelöscht. Die Werte prüft
  `src/lib/profiles/profiles.ts` (`validateProfile`: was fehlt oder kaputt
  ist, fällt auf den Standard zurück). `ProfileOptions` sind
  `TranscriptionOptions` plus Sprache, Modell, Sprecherzahl, Rollen in
  Sprechreihenfolge, Studie und Moderation.
  - „Standard“ ist fest (#67), damit es immer ein funktionierendes Profil
    gibt: `profiles/store.svelte.ts` berechnet es bei jedem `reload`
    (`standardProfile`, Modell aus `settings.whisperModel`; die Einrichtung
    ruft `modelChanged`), `update` und `put` lassen es aus. Eine
    `standard.json` älterer Versionen übernimmt `takeOver` einmal: weicht
    sie von den Vorgaben ab (`standardToKeep`), wird sie zum Profil
    „Standard (eigene)“ (war Standard vorausgewählt, dann die Kopie), danach
    gelöscht. Einstellungen › Profile zeigt Standard in einem
    `<fieldset disabled>`, die Profilwahl beim Import bietet dafür kein
    „Profil aktualisieren“.
  - Einstellungen › Profile (#80) ist wie die Verbindungen aufgebaut
    (`settings/DrillDown.svelte`): `ProfilesSection.svelte` listet die
    Profile als Zeilen (Name, „Vorausgewählt“, Sprache · Modell), „Neues
    Profil …“ kopiert Standard und öffnet die Kopie.
    `profiles/ProfilePage.svelte`: Name, Sprache, Modell, Personen, Rollen,
    Studie, Moderation als Zeilen, darunter `OptionsForm` (auch im Import),
    dann Duplizieren und Löschen; jede Änderung wird sofort gespeichert.
  - Der Store meldet Änderungen per Event `profiles://changed` an alle
    Fenster.
  - Welches Profil vorausgewählt ist, steht in der Einstellung
    `defaultProfile`.
  - Der Importer arbeitet auf einer Kopie (`applyProfile`); `changed`
    vergleicht sie mit dem Profil für die Markierung „geändert“. Beim
    Öffnen einer neuen Aufnahme gilt wieder das Profil. Die Sprache zählt
    nur als geändert, wenn sie von Hand gewählt wurde, nicht durch die
    Erkennung.
  - Das Modell für Spracherkennung und Transkription kommt aus dem Profil
    (`importer.model`), nicht mehr aus den Einstellungen.
  - Rollen und Studie/Moderation belegen nach der Transkription Personen und
    Interview vor; der Profilname steht als `transcription.profile` im
    Front-Matter, seine Kennung als `transcription.profile_id` (#64).
- **Glossar und Modus (#10):** `src/lib/transcribe/prompt.ts` baut den
  `initial_prompt`. Im Modus „wörtlich“ beginnt er mit einem Satz voller
  Füllwörter (nur de/en), sonst schreibt Whisper sie nicht. Danach folgt das
  Glossar, gekürzt auf 600 Zeichen (Whisper liest höchstens 224 Tokens).
  „Geglättet“ entfernt Füllwörter erst beim Export
  (`src/lib/export/fillers.ts`, Listen je Sprache); der Zwischenstand behält
  sie.
- **Ersetzungen (#59):** `TranscriptionOptions.replacements` (Profil,
  `OptionsForm`, eine Regel pro Zeile `falsch → richtig`).
  `src/lib/transcribe/replace.ts`: `applyReplacements` ersetzt nach jeder
  Transkription Wortfolgen (ohne Groß/Klein, ganze Wörter, Satzzeichen nur
  außen) durch ein Wort mit Wahrscheinlichkeit 1, also ohne Markierung.
- **Nachbearbeitung der Spracherkennung:** `src/lib/transcribe/clean.ts`,
  `cleanTranscript` läuft nach jeder Transkription (`pipeline.ts` zweimal,
  Sprache einer Person neu, „Stelle neu transkribieren“): erfundene Sätze
  (#73) → Marken (#71) → Ersetzungen (#59).
  - **Erfundenes (#73):** Whisper hat aus Untertiteln gelernt und schreibt
    in Stille deren Abspann. Ganze Segmente, die auf `CREDITS` passen
    („Untertitel im Auftrag des ZDF“, Amara.org, „Copyright WDR …“), fallen
    weg; `Transcript.removed` zählt sie, das Front-Matter schreibt
    `transcription.removed_phrases`. Video-Schlüsse (`ENDINGS`: „Vielen Dank
    fürs Zuschauen“, „Thank you.“) sagen Menschen auch, deshalb nur bei
    `noSpeechProbability ≥ 0.6` und dann nur als unsicher (Wahrscheinlichkeit
    0), damit das Überarbeiten sie findet. Ein Satz, der die Worte nur
    enthält, bleibt. `replaceInMarkdown` ersetzt im offenen Transkript (nicht in den
  Köpfen, `==…==` drumherum fällt weg).
- **Lesehilfen (#11):** `src/lib/export/turntext.ts` setzt jeden
  Redebeitrag aus seinen Wörtern zusammen. Wörter unter der Schwelle
  (Standard 0,5) werden `==Wort==`, Nachbarn teilen sich eine Markierung,
  Satzzeichen bleiben außen. Lücken ab der Schwelle (Standard 3 s) werden
  `[Pause 6 s]`; eine Pause vor einem Sprecherwechsel steht am Anfang des
  nächsten Beitrags. Die Lücken werden vor dem Entfernen der Füllwörter
  gemessen, damit ein gestrichenes „ähm“ keine Pause wird. Im Front-Matter
  steht `reading_aids` mit den Schwellen.
- Das geladene Modell bleibt im Speicher, bis ein anderes gebraucht wird.
- Spracherkennung (`detect_language`): Whisper selbst hört nur die ersten
  30 Sekunden. Die App nimmt stattdessen bis zu fünf 30-Sekunden-Fenster bei
  10, 30, 50, 70 und 90 % der Aufnahme, überspringt Fenster mit fast nur
  Stille, mittelt die Wahrscheinlichkeiten und wählt nur unter den
  Eingabesprachen aus den Einstellungen. Mit turbo dauert das auf einem M2
  etwa 8 Sekunden. Der Integrationstest prüft, dass Deutsch hinter 40 Sekunden
  englischem Smalltalk als Deutsch erkannt wird.
- Abbrechen setzt ein Flag, das whisper.cpp regelmäßig abfragt.
  `set_abort_callback_safe` aus whisper-rs 0.16 ist fehlerhaft und wird nicht
  benutzt.
- Die umgewandelten WAV-Dateien liegen in `<App-Cache>/audio/`. Sie werden
  gelöscht, wenn die Datei verworfen oder eine neue geöffnet wird, und beim
  Start der App.
- Test mit echtem Modell und Testdaten:
  `cd src-tauri && cargo test --release -- --ignored transcribes_testdata --nocapture`
  (Modell per `TT_MODEL=small` wählbar). Auf einem M2 braucht turbo für
  4 Minuten Ton etwa 25 Sekunden.

## Transkripte importieren (#18)

Transkripte von anderswo werden zu einem normalen Wortlaut-Transkript.

- **Lesen:** `read_transcript_source` (`src-tauri/src/textimport.rs`) liest
  höchstens 20 MB. `.docx` wird entpackt: nur `word/document.xml`, mit
  Grenze, über `zip` und `quick-xml`; Absätze werden Zeilen, `w:tab` und
  `w:br` bleiben. Alles andere kommt als UTF-8.
- **Umwandeln** (`src/lib/import/transcripts.ts`, rein):
  - `markdownToText` und `rtfToText` machen aus Exporten von Google Docs
    Text. Eine `.md` mit `transcription` im Front-Matter ist ein eigenes
    Transkript und öffnet den Editor.
  - `parseTranscript` erkennt WebVTT (`<v Name>` von Teams, `Name: ` von
    Zoom, gleiche Personen nacheinander werden ein Beitrag), Google Meet
    (Zeitmarken-Zeilen, Kopf mit Titel, Schlusszeile mit Dauer) und Text
    mit `Name: …`. Namen: bis 5 Wörter, groß geschrieben (außer „von“,
    „de“ …). In langen Texten zählt ein einzelnes Wort, das nur einmal vor
    einem Doppelpunkt steht, als Satzanfang.
  - `timing`: `exact`, `approximate` (Meet: letzte Zeitmarke davor) oder
    `none` (`[00:00:00]`, die Kopfzeile jedes Beitrags braucht eine Zeit:
    Umbenennen, Pseudonymisierung und Untertitel lesen sie).
  - `toMerged` nummeriert die Personen nach erstem Auftreten; Redezeit nur
    bei exakten Zeiten.
- **Ansicht:** `textimport.svelte.ts` und `TranscriptImport.svelte`:
  Profil (Rollen, Modus, Studie, Moderation, Zusatzformate; SRT/VTT nur mit
  Zeiten), Sprache für die Füllwörter (Profil oder `guessLanguage`),
  Speichern mit `write_transcript`, dann Editor.
- **Front-Matter:** `transcription.imported_from`, `timing`; kein Modell,
  keine Lesehilfen. `source` ist die importierte Datei, beim Einfügen
  fehlt es. `recording_candidate` nimmt `source` nur, wenn es eine
  Aufnahme ist.

## Gemischte Sprachen (#27, #60)

Option `mixedLanguages` (Profil, `OptionsForm`). Ablauf in
`src/lib/transcribe/pipeline.ts`, `transcribeMixed`:

1. Erst die Sprechertrennung abwarten (sonst laufen beide wie gewohnt
   parallel). Schlägt sie fehl, geht es ohne Personen in einer Sprache
   weiter.
2. Pro Person `detect_language_in` über alles, was sie sagt, nur unter den
   Eingabesprachen.
3. Abschnitte über die Zeit (#60), `src/lib/transcribe/regions.ts`:
   - `chunksFor`: aufeinanderfolgende Abschnitte einer Person (Lücken unter
     1,5 s) werden Stücke von 3 bis 30 s; kürzere werden nicht erkannt.
   - Eine Erkennung kostet mit turbo etwa 1,6 s, egal ob 5 oder 30 s Ton
     (der Encoder rechnet immer 30 s). Deshalb erst `blocksFor`: Stücke einer
     Person bis 30 s Sprache innerhalb von 2 Minuten, zusammengefügt erkannt.
     Nur Blöcke unter 0,95 (`unsureChunks`) werden Stück für Stück erkannt.
     Beides über `detect_languages_in` (Rust, ein Aufruf pro Durchgang,
     Modell und WAV einmal geladen, Fortschritt `transcribe://detect-progress`
     auf 0–0,6 und 0,6–1, abbrechbar wie `transcribe`). Etwa 3 Minuten pro
     Stunde Aufnahme.
   - `chunkLanguages`: Ein Stück wechselt zur erkannten Sprache ab 0,8
     (unter 8 s ab 0,9) und nur zu einer Eingabesprache. Ein unsicheres
     Stück zwischen zwei sicheren derselben anderen Sprache übernimmt sie,
     wenn die Erkennung dorthin neigt (Insel beim Wechsel des ganzen
     Interviews).
   - `regionsOverTime`: Abschnitte bekommen die Sprache ihrer Person, Teile
     in einem Stück dessen Sprache (lange Abschnitte werden an Stückgrenzen
     geteilt); gleiche Nachbarn werden eins, Stücke unter 3 s gehen an den
     längeren Nachbarn, Grenzen liegen in der Mitte der Lücke, die Bereiche
     decken 0 bis Ende ab. `buildRegions` ist derselbe Weg ohne Stücke.
4. `transcribe_regions` (Rust) transkribiert jeden Bereich in seiner Sprache
   mit eigenem Prompt, verschiebt die Zeiten und setzt `Segment.language`.
   Bei nur einer Sprache läuft das normale `transcribe`.

Die Sprache einer Person ändern (`importer.setLanguage`): Bereiche mit
`regionsOverTime` neu bauen (Stücke und Erkennungen hält `MixedResult`,
erkannte Stellen bleiben also), nur die geänderten (`changedRegions`) neu
transkribieren, ihre Segmente ersetzen (`replaceSegments`), neu
zusammenführen.

Front-Matter: `language` ist die längste Sprache, `languages` alle (nur bei
mehr als einer), `speakers[].language`, `transcription.mixed_languages`.
Füllwörter richten sich nach der Sprache der Person.

**Stelle neu transkribieren** (#60, Editor, „Bearbeiten → Stelle neu
transkribieren …“, ⇧⌘R, `RetranscribeDialog.svelte`): Die Ansicht nennt die
Redebeiträge der Auswahl (`selectedTurns`: Zeitstempel bis zum Ende des
Absatzes bzw. Kopfzeilen im Quelltext), `src/lib/document/retranscribe.ts`
(rein) liefert Zeitraum (eigener Zeitstempel bis zum nächsten, der letzte
bis `duration`), Wörter pro Beitrag und den neuen Body. Aufnahme über
`player.locate` (wie die Wiedergabe), `prepare_audio`, ein Bereich an
`transcribe_regions`, Ersetzungen des Profils, Text mit `renderTurnText`
und Modus/Glossar/Lesehilfen aus `transcription`
(`session.transcriptionSettings`). Eingesetzt per `replaceBody` (ein
Undo-Schritt), `session.addLanguage` ergänzt `languages`. Nicht bei
pseudonymisierten Fassungen, Importen ohne genaue Zeiten oder während
einer anderen Transkription.

Integrationstests: `cargo test --release --lib mixed -- --ignored --nocapture`
mit `testdata/mixed-interview.wav`; kurze Stücke (5 und 10 s, deutsch und
englisch, sichere Ergebnisse müssen stimmen):
`cargo test --release --lib short_stretches -- --ignored --nocapture`.

## Sprechertrennung

`src-tauri/src/diarize.rs` erkennt mit sherpa-onnx (pyannote-Segmentierung +
CAM++-Stimmerkennung), wer wann spricht. Sie läuft parallel zur Transkription
auf der CPU, etwa 14 Sekunden für 4 Minuten Ton auf einem M2.

- Die Personenzahl ist wählbar (Standard 2). Bei „unbekannt“ entscheidet eine
  Schwelle (`UNKNOWN_SPEAKERS_THRESHOLD`, 0,7). Mit dem Standardwert 0,5
  fand sherpa-onnx in den Testinterviews 3 und 5 statt 2 Personen.
- Fensterverschiebung 0,25 statt 0,1: halbe Laufzeit, praktisch gleiche
  Segmente.
- sherpa-onnx lässt sich nicht abbrechen. Abbrechen verwirft das Ergebnis,
  ein neuer Lauf wartet auf den alten.
- `merge` ordnet **jedes Wort** der Person mit der größten Überlappung zu,
  weil Whisper-Segmente über Sprecherwechsel hinweglaufen. Daraus entstehen
  Redebeiträge (`Turn`). Wer zuerst spricht, ist Person 1. Ein einzelnes
  kurzes Wort zwischen zwei Wörtern einer anderen Person wird ihr zugeschlagen.
- Whisper-Wortzeiten reichen oft in die Pause davor, dadurch kamen Wechsel
  ein bis zwei Wörter zu spät („… important. Do | you ever go …“). Ein
  Wechsel höchstens drei Wörter nach einem Satzende rückt deshalb auf das
  Satzende.
- Satzweise geglättet (#35): Ein Lauf unter 1 s, der weder an einer
  Satzgrenze beginnt noch endet, geht an die Nachbarperson mit dem längeren
  Lauf (`absorb_short_runs`). In einem abgeschlossenen Satz übernimmt eine
  Person mit mindestens 60 % der Wörter die übrigen, wenn deren Läufe
  jeweils kürzer als 2,5 s sind (`majority_per_sentence`). Ein Satz aus
  einem Wort („Yes.“) bleibt eigener Redebeitrag, auch beim Glätten
  einzelner Wörter. Im englischen Testinterview: Wechsel mitten im Satz
  von 28 auf 0, Redebeiträge von 76 auf 48.
- Test mit echten Modellen:
  `cd src-tauri && cargo test --release -- --ignored separates_speakers --nocapture`,
  Wechsel mitten im Satz zählen: `TT_WAV=<16-kHz-WAV> cargo test --release
  -- --ignored mid_sentence --nocapture`

## Einrichtung beim ersten Start

`SetupPanel.svelte` erscheint im Hauptfenster statt des leeren Zustands,
solange `setupDone` in `settings.json` fehlt **und** ein
Spracherkennungsmodell oder die Sprechertrennung fehlt (`setupNeeded` in
`src/lib/setup.ts`). Entschieden wird einmal pro Start: Ist alles da, setzt
die App `setupDone` still. Die Eingabesprachen werden mit Systemsprache plus
Englisch vorbelegt (`initialInputLanguages`), aber nur, wenn sie nie
gespeichert wurden.

Zum Testen: App beenden, `setupDone` (und für die Vorbelegung
`inputLanguages`) aus `settings.json` löschen, die beiden kleinen
Sprechertrennungs-Modelle aus `models/` beiseitelegen, App starten.

## Personen und Export

Nach der Transkription vergibst du Namen und Rollen (`PeopleList.svelte`).
Das ändert nur Anzeige und Export, nie die Transkription.

- **Hörprobe:** `speaker_sample` schneidet aus dem umgewandelten WAV im
  Audio-Cache höchstens 8 s ab dem Beginn des längsten Redebeitrags und
  schickt die Bytes roh (`tauri::ipc::Response`). Abgespielt wird über eine
  Blob-URL, daher `media-src 'self' blob:` in der CSP.
- **Markdown:** `src/lib/export/markdown.ts` erzeugt die Datei als reine
  Funktion, Front-Matter mit `yaml` (YAML-1.1-Quoting, damit `00:14:05` oder
  `no` Text bleiben). Rollen stehen als Kennungen (`moderator`,
  `participant`, `observer`) drin, gleiche Namen werden zusammengefasst.
  Snapshot-Tests in `src/lib/export/__snapshots__/`; nach einer gewollten
  Formatänderung `npx vitest run -u`.
- **Interview-Angaben (#9):** Studie, ID der teilnehmenden Person,
  Moderation und Aufnahmedatum (`src/lib/export/interview.ts`,
  `InterviewForm.svelte`, im Import und im Editor). Das Datum kommt aus
  `creation_time` (ffprobe), sonst aus `modifiedMs` der Datei; Jahre vor
  1991 gelten als nicht gestellte Kamerauhr. Die Schlüssel stehen in fester
  Reihenfolge (`KEY_ORDER` in `frontmatter.ts`); `setField` fügt fehlende an
  der passenden Stelle ein, leere werden entfernt.
- **Speichern:** `write_transcript` in `src-tauri/src/document.rs` schreibt
  atomar (temporäre Datei, dann `rename`) und gibt die SHA-256 zurück. Beim
  nächsten Speichern prüft es, ob die Datei noch diese Prüfsumme hat, sonst
  `changedOnDisk` und die App fragt vor dem Überschreiben.
- **Zwischenstand:** bis zum ersten Speichern liegt das Ergebnis als
  `<App-Cache>/transcripts/<id>.transcript.json` (mit Wortzeiten). Es wird
  nach dem ersten Speichern und beim Verwerfen gelöscht; ab dann zählt die
  `.md`.

## Namensvorschläge

`src/lib/names/detect.ts` sucht ohne Modell nach Namen im Interview (#34).
Es arbeitet auf `{speaker, text}`-Beiträgen, im Import aus `merged.turns`,
im Editor aus dem Text (`turns.ts` liest die Kopfzeilen
`**Name** [hh:mm:ss]`).

- **Hinweise:** Starke Vorstellungen („mein Name ist“, „ich heiße“, „my name
  is“, „call me“) zählen 2, schwache („ich bin (die)“, „I'm“, „this is“) 1,
  nur in den ersten 3 Beiträgen einer Person. Eine Anrede („Danke, X“,
  „Hallo X“, „Thanks, X“) in den ersten 5 Minuten zählt 1 für die nächste
  sprechende Person.
- **Kandidaten:** ein oder zwei Wörter mit Großbuchstaben, danach ein
  Satzzeichen, „und“/„and“ oder das Ende. Die Auslöser sind in jeder
  Schreibung erlaubt, die Namen nicht: deshalb kein `i`-Flag, sonst passt
  `\p{Lu}` auch auf Kleinbuchstaben. Eine Ausschlussliste und deutsche
  Berufsendungen („-erin“, „-ent“ …) filtern Rollen und Wörter.
- **Vorschlag** nur ab 2 Punkten, bei genau einem Namen pro Person und wenn
  niemand anderes denselben Namen bekommt. „Søren“ und „Søren Kühn“ zählen
  als derselbe Name, die längere Form gewinnt.
- Angezeigt unter leeren Namensfeldern (`NameHint.svelte`), im Editor nur
  bei „Person n“. Übernommen wird erst per Klick.

## Transkript-Format (#82)

Das Dateiformat ist festgeschrieben: [format.md](format.md) (englisch, für
Nutzende und fremde Werkzeuge), Version 1 steht als `transcription.format`
in jeder neuen Datei (`FORMAT_VERSION` in `src/lib/export/markdown.ts`).
Innerhalb einer Version kommen Felder und Werte nur hinzu. Ein neues Feld
braucht einen Eintrag in `src/lib/export/format.ts` (Pfad, Art, erlaubte
Werte, „since“) und eine Zeile in `docs/format.md`; sonst schlägt
`format.test.ts` fehl. Der Test schreibt jede Art von Datei (transkribiert,
Link, Import mit allen Timings, gemischte Sprachen, pseudonymisiert, mit
eigenen Begriffen) und prüft jedes Feld gegen die Liste, die Liste gegen
die Doku und dass unbekannte Felder das Bearbeiten überstehen.

## Pseudonymisierung

`src/lib/pseudonym/pseudonym.ts` (rein, getestet) macht aus einem
Transkript eine pseudonymisierte Kopie (#12). Das Original wird nur
gelesen; nur eigene Begriffe werden dort unter `pseudonyms:` gespeichert.

- **Pseudonym pro Person:** die ID der teilnehmenden Person, sonst die
  Rolle in der Sprache der App, bei mehrfacher Rolle nummeriert
  („Moderation 1“, „Moderation 2“), ohne Rolle „Person n“.
- **Begriffe** (`buildTerms`): Namen der Personen mit Vor- und Nachnamen
  allein (ohne „von“, „de“ …), Namen aus der Vorstellung (#34), eigene
  Begriffe, dann Funde des Modells (Personen „Person A, B …“,
  Organisationen, Orte). Schon abgedeckte Funde fallen weg.
- **Fundstellen** (`findOccurrences`): ganze Wörter, längere Schreibweisen
  zuerst, Genitiv („Sørens“, „Søren's“) gehört zum Treffer. Kopfzeilen
  `**Name** [hh:mm:ss]` werden nicht als Fundstelle geführt, sondern als
  Ganzes ersetzt.
- **Kopie** (`pseudonymise`): Platzhalter in eckigen Klammern im Text,
  ohne Klammern in Kopfzeilen und `speakers`. `source` und `pseudonyms`
  entfallen, `moderator` wird zum Pseudonym, ein Titel mit Namen oder dem
  Dateinamen wird „Interview P07“, Glossareinträge mit Namen fallen weg,
  dazu kommt `pseudonymized: true`.
- **Ablauf** (`src/lib/pseudonym/review.svelte.ts`,
  `PseudonymReview.svelte`): Button im Editor oder Menü „Datei →
  Pseudonymisierte Fassung speichern …“ (`menu://pseudonymise`), mit der
  Option „Pseudonymisierte Fassung anbieten“ auch direkt nach dem ersten
  Speichern. Die Liste entsteht sofort aus bekannten Namen, das Modell
  läuft danach im Hintergrund und ergänzt sie. Ausgelassene Stellen und
  geänderte Platzhalter bleiben dabei erhalten. Gespeichert wird mit
  `write_transcript` ohne Prüfsumme in eine eigene Datei, nie über das
  Transkript. Danach öffnet `+page.svelte` die Kopie (`openCopy` →
  `openTranscript`, #81): das Original wird geschrieben und geschlossen,
  die Kopie steht in der Seitenleiste. Geht das Öffnen schief, bleibt die
  Liste mit „Im Finder zeigen“.
- Der Editor bewahrt `[Firma]` und andere Anmerkungen in Klammern als
  eigenen Knoten (`note` in `syntax.ts`), damit remark sie nicht maskiert.

## Editor

Gespeicherte Transkripte öffnet `TranscriptEditor.svelte`: links der Text in
Milkdown (`MarkdownEditor.svelte`), ohne Werkzeugleiste, rechts die
Seitenleiste „Details“ (Titel, Aufnahme, Interview, Personen). Beide scrollen
für sich. Die `.md` ist immer die maßgebliche Fassung.

- **Leiste (#61):** Ansicht, „Überarbeiten“, „…“ und „Details“. „…“
  („Weitere Aktionen“) öffnet ein natives Menü (`Menu.new`/`popup` aus
  `@tauri-apps/api/menu`) unter dem Button: Person zuweisen, Stelle neu
  transkribieren (nur wenn möglich), Pseudonymisierte Fassung, Senden an, Im
  Finder zeigen. Alle stehen auch im App-Menü.
- **Details (#41, #52):** `detailsOpen` in `settings.json` blendet sie ein und
  aus, per Button in der Leiste oben oder „Darstellung → Details
  einblenden“ (`CheckMenuItem`, `menu://details`). Den Haken hält das
  Hauptfenster über `set_menu_checked` synchron. Unter 46rem Breite
  (Container Query) stehen die Details über dem Text, beides scrollt
  gemeinsam.
- **Quelltext (#42):** `editorView` (`formatted`/`source`) wählt zwischen
  Milkdown und `SourceEditor.svelte` (wachsende `textarea`, nur der Text
  ohne Front-Matter). Umschalter in der Leiste oben, „Darstellung →
  Quelltext anzeigen“ (⌘/, `menu://source`). Beide erfüllen `TextHandle`;
  vor dem Wechsel übernimmt `TranscriptEditor` den Text der alten Ansicht
  (`current()`), die neue startet aus `session.currentBody()`. Milkdown
  läuft dann wieder mit `preserveSourceCtx`, unveränderte Blöcke bleiben
  gleich. Umbenennen im Quelltext: `renameSpeakerInMarkdown` in
  `src/lib/document/editor/rename.ts`. Jede Ansicht hat ihre eigene
  Undo-Historie.
- **Personen im Text (#47):** `speakers.ts` findet die Köpfe
  (`speakerHeads`, auch für `renameSpeakerInDoc`) und rahmt den Namen per
  Decoration (`.speaker`, beim Bearbeiten `.speaker--active`). Das Plugin
  merkt sich den Namen beim Betreten; verlässt der Cursor ihn oder verliert
  der Editor den Fokus, ruft es `onrename(alt, neu)`, nicht bei jedem
  Tastendruck. Ein geleerter Name kommt zurück, Tippen darin bleibt fett.
  Der Quelltext macht dasselbe zeilenweise (`headLineAt`,
  `headNameOfLine`, `setHeadName`). `session.renameByName` führt es auf
  `rename(index, neu)` zurück: Front-Matter, Details und alle Köpfe; der
  Name einer anderen Person führt beide zusammen.
- **Person zuweisen (#93):** Bearbeiten › „Person zuweisen …“ (⇧⌘P,
  `annotate:speaker` → `menu://annotate`), „…“ und Rechtsklick auf einen
  Namen (`onmenu` in `speakers.ts`, nur formatiert) öffnen ein natives Menü
  mit allen Personen und „Neue Person“. `assignTurns`
  (`src/lib/document/assign.ts`, rein) arbeitet für beide Ansichten auf dem
  Markdown: Cursor = ganzer Redebeitrag, Auswahl = auf ganze Wörter und
  Einheiten (`==…==`, `[…]`, Notizen) erweitert und abgetrennt. Ein
  abgetrenntes Stück geht in den Nachbarabsatz über, wenn der schon der
  Person gehört; ganze Redebeiträge werden nie zusammengefügt, damit sich
  mehrere vertauschte nacheinander korrigieren lassen. Zeiten schätzt
  `estimateTime` ohne Vorlauf. Milkdown findet die Auswahl im Markdown über
  zwei Markierungszeichen in einer Kopie des Dokuments (`markdownRange`) und
  setzt das Ergebnis per `replaceDocTr`; `asAssignment` sagt dem
  Personen-Plugin, dass der neue Name kein Umbenennen ist, auch bei ⌘Z.
  `session.assign` verschiebt `talk_time`/`talk_share` (`talk.ts`) und merkt
  sie sich je Abfolge der Köpfe (`headSignature`): ⌘Z und Wiederholen holen
  sie zurück, eine neue Person verschwindet dabei wieder. Nach einem
  Umbenennen gilt das Gemerkte nicht mehr.
- **Person davor oder danach (#94):** ⌥⌘↑ / ⌥⌘↓
  (`annotate:speaker-previous` / `-next`). `towards` in `assign.ts`
  bestimmt Bereich und Person: die Auswahl, sonst alles vor bzw. ab dem
  Cursor, im Namen oder am Textanfang der ganze Redebeitrag; Ziel ist die
  nächste *andere* Person. `assignTo` führt beide Wege auf `assignTurns`
  zurück. Dessen `caret` ist die Teilungsstelle im Markdown; Milkdown findet
  sie mit `docPosition`.

- **Überarbeiten (#58):** Die App sucht die unsicheren Stellen selbst und
  führt von einer zur nächsten. `src/lib/review/review.ts` (rein):
  `uncertainSpans` findet `==…==` im Markdown, `estimateTime` schätzt die
  Zeit (Zeitstempel des Beitrags plus Anteil nach Zeichen bis zum nächsten,
  2 s Vorlauf), `groupSpans` fasst gleichen Wortlaut zusammen.
  `review.svelte.ts` (`Review`) hält Liste, aktuelle Stelle und Gesamtzahl und
  springt nach „Wort behalten“ oder „Korrigieren“ automatisch weiter. Beide
  Ansichten erfüllen `ReviewTarget`: Milkdown über
  `src/lib/document/editor/review.ts` (`docSpans`, Marke entfernen bzw. Text
  ersetzen als je eine Transaktion, aktuelle Stelle als Decoration
  `.uncertain--current`), der Quelltext über `execCommand("insertText")`
  (damit ⌘Z greift) und eine unsichtbare Kopie des Texts hinter der
  `textarea`, die nur die aktuelle Stelle markiert. `ReviewBar.svelte` über
  der Wiedergabe, `ReviewList.svelte` statt der Details. Menü „Bearbeiten“
  (`review:*` → `menu://review`): ⇧⌘U, ⌘G/⇧⌘G, ⌘↩, ⌥⌘L. „Beim Springen
  anhören“ ist die Einstellung `reviewAutoPlay`.
  Beim Korrigieren (#59): „Alle n Stellen ersetzen“ (`Review.correctAll`,
  `replaceInMarkdown`, dann `replaceBody` der Ansicht: Milkdown ersetzt per
  `replaceDocTr` nur die geänderten Blöcke, der Quelltext nur den geänderten
  Bereich, je ein Undo-Schritt) und „Für Profil … merken“: richtiges Wort ins
  Glossar, Regel in `replacements` des Profils, das `profileOf`
  (`src/lib/profiles/profiles.ts`, #64) findet: über `profile_id`, bei
  älteren Dateien über den Namen; ist es weg, `null` und kein „Merken“
  (nie still ein anderes Profil). Ohne Profilangabe das vorausgewählte.
  Nie in „Standard“ (#67, `rememberTarget`): dann ins vorausgewählte
  Profil, und ist das auch Standard, „In neuem Profil merken“
  (`profileStore.ownCopy`: Kopie „Standard (eigene)“, wird vorausgewählt).
  „Stelle neu transkribieren“ nimmt Modell und Ersetzungen weiter aus dem
  Profil des Transkripts (`profileOf`), auch aus Standard.
- **Treue:** `src/lib/document/frontmatter.ts` trennt das Front-Matter ab
  und ändert es über ein `yaml`-`Document` (Reihenfolge, Kommentare,
  unbekannte Schlüssel bleiben). Unverändert wird es als Originaltext
  zurückgeschrieben. Milkdown läuft mit `preserveSourceCtx`: Jeder Block,
  der nicht bearbeitet wurde, bleibt Byte für Byte gleich.
- **Eigene Syntax** (`src/lib/document/editor/syntax.ts`): Zeitstempel
  `[00:12:34]` und Pausen `[Pause 6 s]` sind eigene Inline-Knoten mit
  eigenem remark-Handler, der sie wörtlich schreibt. Sonst würde remark die
  Klammern maskieren (`\[`). Der Handler hat ein `peek`, damit ein
  Zeilenumbruch direkt davor nicht zum Leerzeichen wird (remark hält eine
  Zeile, die mit `[` beginnt, sonst für eine mögliche Linkdefinition).
  `==unsicher==` ist eine Markierung. Die Round-trip-Tests in
  `roundtrip.test.ts` laufen mit `happy-dom`. `configureTranscript(ctx)`
  gehört in `.config()` jedes Transkript-Editors: Milkdowns eigener
  `text`-Handler schlägt remark-Erweiterungen, deshalb wird er umhüllt,
  damit `#tag` am Zeilenanfang nicht zu `\#tag` wird.
- **Marken (#71):** `src/lib/transcribe/marks.ts`, feste Liste `MARKS`
  (`laugh` … `redacted`), Texte in `marks.*` der i18n-Dateien, geschrieben
  in der Oberflächensprache (`markText`), erkannt in beiden (`markOf`), nie
  übersetzt. Im Editor ein `note`-Knoten mit Klasse `note--mark`.
  Bearbeiten › „Marke einfügen …“ (⇧⌘M, `annotate:mark` → `menu://annotate`)
  öffnet ein natives Popup an der Cursorstelle (`caretPoint`, im Quelltext
  über die Kopie hinter dem Textfeld), `insertMark` setzt sie mit den
  nötigen Leerzeichen (`spaced` in `src/lib/document/annotate.ts`).
  `normalizeMarks` (`clean.ts`) macht aus Whispers `(lacht)`, `[LAUGHTER]`,
  `*seufzt*` (auch über bis zu vier Wörter) eine Marke mit
  Wahrscheinlichkeit 1. TXT und Untertitel behalten Marken.
- **Notizen (#72):** im Markdown `<!-- Text -->` mitten im Turn-Text.
  `remarkTranscript` macht aus inline-`html`-Knoten, die nur ein Kommentar
  sind, den Knoten `comment` (atom, Darstellung als Etikett); andere HTML
  bleibt HTML. `src/lib/document/annotate.ts`: `noteText` (eine Zeile, `--`
  wird `–`, damit der Kommentar nicht früh endet), `notesIn`,
  `withoutNotes`, `notePlace`: nie in eine Kopfzeile und nie an den
  Zeilenanfang (eine Zeile mit `<!--` am Anfang wäre in CommonMark ein
  HTML-Block und zerrisse den Absatz), sondern hinter das erste Wort.
  Bearbeiten › „Notiz hinzufügen …“ (⇧⌘K, `annotate:note`) öffnet
  `NoteDialog.svelte`; Doppelklick auf eine Notiz (`onnote`) ebenso zum
  Ändern oder Löschen. Beide Editoren haben `insertNote`, `noteSpans`,
  `setNote`; die Liste in den Details liest `notesIn` aus dem Text und
  springt über `showSpan`. `plainText` (TXT, SRT, VTT) und `pseudonymise`
  lassen Notizen weg, `textsForModel` liest sie nicht.
- **Kontextmenüs (#110):** `src/lib/contextmenu.ts` öffnet native Menüs
  (`popup`, Trenner als `null`, `tidy` räumt sie auf; Ausschneiden/Kopieren/
  Einsetzen als `PredefinedMenuItem`, damit sie an die WebView gehen).
  `installFallback` (in `+layout.svelte`) unterdrückt sonst das WebView-Menü
  („Neu laden“), außer in Eingabefeldern und im Dev-Build; mit markiertem
  Text bleibt nur „Kopieren“. Im Text: `transcriptMenu`
  (`src/lib/document/menu.ts`, rein, getestet) bestimmt die Einträge, der
  Listener auf `.text` in `TranscriptEditor.svelte` wartet einen Tick (WebKit
  markiert beim Rechtsklick das Wort) und setzt per `placeCaret` den Cursor,
  wenn außerhalb der Auswahl geklickt wurde (nur formatiert; das Textfeld
  macht das selbst). Der Sprechernamen-Handler in `speakers.ts` kommt zuerst
  und hat das Ereignis dann schon behandelt. Seitenleiste und Stapel haben je
  eigene kleine Menüs.
- **Umbenennen** ändert das Front-Matter und alle Kopfzeilen
  `**Name** [hh:mm:ss]` als ein Schritt (`rename.ts`), also mit
  Rückgängig.
- **Speichern** (`src/lib/document/session.svelte.ts`): 800 ms nach der
  letzten Änderung, atomar, mit Prüfsumme. Öffnen schreibt nie.
- **Schließen (#95):** ⌘W (`close`) und ⇧⌘W (`close-window`) wirken auf das
  Fenster im Vordergrund (`on_menu_event` in `lib.rs`). Nur ⌘W im
  Hauptfenster schickt `menu://close` statt zu schließen, denn ohne
  Hauptfenster endet die App. `closeFile` in `+page.svelte` schließt das
  Transkript und nimmt es aus der Seitenleiste, wie das ×, oder schließt die Prüfung der pseudonymisierten Fassung, sonst nichts.
  `session.closeSafely` holt den neuesten Text aus der Ansicht, speichert und
  lässt bei Konflikt, gelöschter Datei oder Speicherfehler offen. Das × der
  Seitenleiste nutzt es auch, schließt aber gelöschte Dateien trotzdem.
- **Änderungen von außen:** `watch_transcript` (Crate `notify`) beobachtet
  den Ordner der Datei, weil andere Editoren beim Speichern die Datei
  ersetzen. Ohne eigene offene Änderungen lädt der Editor still neu, sonst
  erscheint der Konflikthinweis. Der Listener von Milkdown meldet einen neu
  geladenen Text verzögert. Deshalb zählt nur ein Text als Änderung, der
  sich vom bekannten unterscheidet.
- **Gelöscht oder verschoben:** Der Text bleibt erhalten, mit „Erneut
  speichern“ oder „Speichern unter …“.
- **Seitenleiste:** `recentTranscripts` in `settings.json`, höchstens 10.
  Die Liste bewegt sich nicht von selbst (#48, `src/lib/document/recent.ts`):
  Neue Pfade kommen oben dazu, bekannte bleiben an ihrem Platz,
  „Speichern unter“ ersetzt an derselben Stelle (`replaceRecent`).
  Umsortieren per Ziehen (Pointer-Events, nicht HTML5-Drag-and-drop, damit
  es nicht mit dem Datei-Drop von Tauri kollidiert) oder ⌥↑/⌥↓
  (`moveRecent`, mit Ansage). Das × nimmt einen Eintrag aus der Liste
  (#49, `removeFromList` in `+page.svelte`): Ein offenes Transkript wird
  vorher gespeichert und geschlossen (`session.close()` speichert per
  `flush`), die Datei bleibt.
  Die Import-Ansicht bleibt im Hintergrund montiert, damit eine laufende
  Transkription weiterläuft, während ein Transkript offen ist.

## Untertitel und Text (#15)

- `src/lib/export/cues.ts` liest Redebeiträge aus dem Markdown-Body
  (`turnBlocks`, Kopf `**Name** [hh:mm:ss]` oder nur `[hh:mm:ss]`), macht
  daraus Klartext (ohne `==`, Fett, Pausen) und teilt in Stücke von
  höchstens 2 × 42 Zeichen: an Satzgrenzen, dann an Kommas, dann an
  Wörtern. Die Zeit eines Beitrags wird nach Zeichen auf die Stücke
  verteilt. Ein Beitrag endet am nächsten Zeitstempel, der letzte bei
  `duration`; direkt nach der Transkription an seinem echten Ende
  (`ends` aus `merged.turns`).
- `subtitles.ts`: SRT (`Name: ` am ersten Stück eines Beitrags), WebVTT
  (`<v Name>` an jedem Stück), TXT. `write.ts` schreibt neben die `.md`
  (`write_export` in Rust nimmt nur `.srt`, `.vtt`, `.txt`; `files_exist`
  für die Rückfrage vor dem Überschreiben).
- Wege: Option `extraFormats` in `TranscriptionOptions` (Profil, „Zusätzlich
  speichern als“) beim Speichern im Import, und „Datei → Exportieren …“
  (⇧⌘E, `menu://export`, `ExportDialog.svelte`) im Editor.

## Nach Notion und Confluence senden (#75–#77)

Plan: [plaene/exporte.md](plaene/exporte.md).

- **Schlüsselbund:** `src-tauri/src/secrets.rs` (Crate `keyring`) legt die
  Tokens im Schlüsselbund ab (Windows: Anmeldeinformationsverwaltung, Linux:
  Secret Service), Dienst `com.martin-gude.wortlaut`, ein Konto pro
  Verbindung: `notion:<id>` bzw. `confluence:<id>` (Id aus `[a-z0-9-]`,
  höchstens 40 Zeichen), damit mehrere Notion-Workspaces nebeneinander gehen.
  Befehle `secret_set` (leer = entfernen), `secret_exists`,
  `secret_delete`; das Frontend liest einen Token nie zurück. Test gegen den
  echten Schlüsselbund: `cargo test -- --ignored keeps_a_token`.
- **Teile:** `src/lib/export/remote/parts.ts` (rein) macht aus dem Body
  Beiträge (`speaker`, `time`, Absätze) aus Stücken `text`, `uncertain`
  (`==…==`), `mark` (#71, über `markOf`) und `pause`. Notizen (#72) entfernt
  schon `withoutNotes`, Fett/Kursiv wird zu Text, maskierte Zeichen
  (`\[Firma\]`) bleiben Text. `splitLong` teilt lange Absätze nach Sätzen.
  `fields.ts` liefert die Angaben aus dem Front-Matter (Titel, Studie,
  Teilnehmende Person, Moderation, Datum, Dauer, Sprache, Personen,
  pseudonymisiert) als Text und je nach Art als Datum, Zahl (Minuten), Liste
  oder Ja/Nein.
- **HTTP** (`src-tauri/src/remote/mod.rs`): `request` wartet 340 ms
  zwischen zwei Aufrufen (Notion erlaubt etwa 3 pro Sekunde), wiederholt nach
  429/529 laut `Retry-After` (höchstens 3-mal, je höchstens 30 s) und bricht
  ab, sobald `cancel_remote` kommt. Fehler als `RemoteError`: `noToken`,
  `unauthorized`, `forbidden`, `notFound`, `exists`, `offline`,
  `certificate`, `rateLimited`, `tooLarge`, `cancelled`, `invalidAddress`,
  `other`.
  Fortschritt über `remote://progress` (`{done, total}`). Tests laufen gegen
  einen kleinen Server im Test (`remote::testserver`).
- **Notion** (`remote/notion.rs`, Header `Notion-Version: 2026-12-01`). Jeder
  Befehl bekommt die Verbindung (`connection`) und liest deren Token selbst:
  `notion_check` (`/users/me`), `notion_databases` (`/search` nach
  `data_source`), `notion_pages` (`/search` nach `page`, ohne Zeilen von
  Datenbanken), `notion_columns` (`/data_sources/{id}`),
  `notion_create_database` (`POST /databases` unter einer freigegebenen Seite,
  Eltern `page_id`, `is_inline`, damit sie auf der Seite als Tabelle steht;
  oben im Workspace lehnt Notion interne Integrationen ab;
  Spalten aus dem Frontend, gibt `data_sources[0].id` zurück), `notion_send`:
  `POST /pages` mit Eltern `data_source_id`, Spalten und dem ersten Teil als
  `markdown` (`markdown_version: "v2"`), dann jeder weitere Teil per
  `PATCH /pages/{id}/markdown` (`insert_content` am Ende). Schlägt ein Teil
  fehl oder wird abgebrochen, kommt die halbe Seite in den Papierkorb
  (`in_trash`). Test mit echtem Token:
  Test gegen das echte Notion mit dem Token, das in der App gespeichert ist
  (Schlüsselbund; macOS fragt einmal nach Zugriff), legt die Seite
  „Wortlaut-Test“ an: `TT_NOTION_ACCOUNT=notion:<id> cargo test -- --ignored notion_live --nocapture`
  (`TT_NOTION_DS=<id>` wählt die Datenbank).
- **Confluence** (`remote/confluence.rs`, #76 Cloud, #77 Data Center). Die
  Befehle bekommen die Verbindung und `site` (`{url, flavor, email}`);
  `base_url` lässt nur https zu (http nur für `localhost`), bei Cloud fällt
  ein `/wiki` am Ende weg. Cloud meldet sich mit Basic Auth (E-Mail und
  API-Token) an und legt Seiten über REST v2 an (`POST /wiki/api/v2/pages`,
  `spaceId`, `parentId`, `representation: storage`), Labels danach über v1
  (`POST /wiki/rest/api/content/{id}/label`; scheitert das, steht die Seite
  trotzdem, der Dialog sagt es). Data Center nimmt ein persönliches
  Zugriffstoken (Bearer) und hat nur v1 (`POST /rest/api/content` mit
  `space.key`, `ancestors`; Labels danach wie bei Cloud über v1, denn
  Data Center 9 übergeht `metadata.labels` beim Anlegen). Für beide über v1:
  `confluence_check` (`user/current`, anonym gilt als abgelehnt),
  `confluence_spaces` (Cloud v2 `spaces` mit Cursor, DC `space`, höchstens
  1000, nach Name), `confluence_pages` (CQL `content/search`, Wörter als
  Präfix, sonst die zuletzt geänderten 25). `confluence_send` sucht erst per
  CQL nach einer Seite gleichen Titels im Space (`exists`, auch bei 400
  „already exists“) und gibt `_links.base` + `_links.webui` als Adresse
  zurück. Space-Key und Seiten-Ids werden vor dem Einsetzen in CQL und Pfade
  geprüft. Test gegen ein echtes Confluence mit dem Token aus der App:
  `TT_CONFLUENCE_ACCOUNT=confluence:<id> TT_CONFLUENCE_URL=… TT_CONFLUENCE_EMAIL=… cargo test -- --ignored confluence_live --nocapture`
  (ohne E-Mail Data Center, `TT_CONFLUENCE_SPACE` wählt den Space).
- **Zertifikate** (#77): reqwest vertraut den mitgelieferten Wurzeln
  (`webpki-roots`) und denen des Systems (`rustls-tls-native-roots`, auf
  macOS der Schlüsselbund). So geht ein Data Center hinter einer Firmen-CA,
  sobald die IT das Zertifikat auf dem Rechner eingerichtet hat; sonst
  kommt `certificate` mit einem Satz für die IT.
- **Confluence Data Center zum Testen** (#77): `scripts/confluence-dc.sh up`
  startet in einer eigenen colima-VM („wortlaut“, 4 CPUs, 6 GB, die
  Standard-VM bleibt unberührt) Confluence 9.2 mit Postgres
  (`scripts/confluence-dc/compose.yaml`, nur an 127.0.0.1). Datenbank und
  Lizenz sind voreingestellt: die öffentliche 3-Stunden-Lizenz von
  Atlassian („timebomb“) holt das Skript beim Start, sie liegt nicht im
  Repo. Beim ersten Start füllt das Skript den Einrichtungsassistenten aus
  (ein Knoten, leere Site, Benutzer in Confluence, Admin `admin` /
  `wortlaut`) und legt den Space „UX Research“ (`UXR`) mit der Seite
  „Interviews“ an. Zum Verbinden auf http://localhost:8090 anmelden, unter
  Profilbild › „Einstellungen“ › „Persönliche Zugriffstoken“ ein Token erstellen. Der Live-Test
  geht auch ohne App: `TT_CONFLUENCE_TOKEN=… TT_CONFLUENCE_URL=http://localhost:8090
  cargo test -- --ignored confluence_live --nocapture`.
  https://localhost:8443 ist dasselbe hinter Caddy mit eigener, nicht
  vertrauenswürdiger CA und zeigt den Zertifikatsfehler. `status`,
  `down` (Daten bleiben), `reset` (Daten weg).
- **Notion-Seite** (`src/lib/export/remote/notion.ts`, rein):
  `toNotionMarkdown` schreibt den Kopf als `**Name** \[00:12:34\]`,
  Unsicheres als `<span color="yellow_bg">` oder ohne Markierung (Einstellung
  `remoteUncertain`), Marken und Pausen grau, alles andere maskiert
  (`escapeText`, Zeilenanfang `-`, `1.`, `>`). Absätze über 1800 Zeichen
  werden geteilt (Notion: 2000 pro Text), höchstens 80 Beiträge bzw.
  60 000 Zeichen pro Aufruf. `notionProperties` füllt die Titelspalte und
  die zugeordneten Spalten nach ihrer Art (`title`, `rich_text`, `select`,
  `multi_select`, `date`, `number`, `checkbox`; `columnsFor`), Kommas fallen
  in Auswahl-Optionen weg. `suggestMapping` schlägt Spalten nach deutschen
  und englischen Namen vor.
- **Confluence-Seite** (`src/lib/export/remote/confluence.ts`, rein, #76/#77):
  `toStorage` schreibt Storage Format (XHTML): zuerst das Makro
  „Seiteneigenschaften“ (`details`) mit einer Tabelle aller Angaben außer dem
  Titel (Datum als `<time>`), damit ein Seiteneigenschaften-Bericht alle
  Interviews einer Studie auflistet; dann die Beiträge als `<p><strong>Name
  </strong> [00:12:34]</p>`, Unsicheres gelb hinterlegt oder ohne Markierung,
  Marken und Pausen grau. `escapeXml` entfernt Zeichen, die XML nicht erlaubt.
  `pageLabels`: „interview“ und die Studie als Label (`label`: klein, `-`
  statt Leerzeichen, nur Buchstaben, Ziffern, `_`, `-`).
- **Verbindungen und Ziele** (`src/lib/export/remote/targets.ts`, rein): eine
  Verbindung ist ein Notion-Workspace (`{id, kind: "notion", label}`) oder
  eine Confluence-Site (`{id, kind: "confluence", label, url, flavor,
  email}`; `flavorOf`: `*.atlassian.net` ist Cloud, alles andere Data
  Center) in `settings.connections`, Token unter `<kind>:<id>`, beliebig
  viele nebeneinander („Kunde 1“, „Kunde 2“). Ein Ziel (`settings.targets`)
  ist eine Notion-Datenbank (`{id, connection, label, dataSource,
  mapping}`) oder ein Confluence-Space (`{…, spaceKey, spaceId, parent,
  parentTitle}`, `isConfluenceTarget`), `settings.lastTarget` ist im Dialog
  vorausgewählt. `removeConnection` nimmt die Ziele mit.
- **Einstellungen › Verbindungen** (#79), aufgebaut wie die
  macOS-Systemeinstellungen: `ConnectionsSection.svelte` zeigt gruppierte
  Zeilen (Name, „Notion · Status“, „›“); ein Klick öffnet die Unterseite an
  derselben Stelle (Zustand `view`, kein Dialog, kein neues Fenster), oben
  „‹ Zurück“ (`settings/PageHeader.svelte`, setzt den Fokus auf den
  Titel), Escape geht eine Seite zurück. Bewegung, Escape und die Zeilen-Stile
  (`.rows`, `.row`, `.row--link`, `.row__meta`, `.chevron`) liegen in
  `settings/DrillDown.svelte`, das auch die Profile (#80) nutzen. Vorwärts gleitet die Seite von
  rechts herein, zurück von links, beim Öffnen des Bereichs gar nicht (`--duration-page`, 320 ms, bei „Bewegung
  reduzieren“ 0). Unterseiten: `ConnectionPage`
  (Name, Ziele als Zeilen, Token ersetzen: das neue Token wird erst unter
  einem Probekonto geprüft, Verbindung entfernen), `TargetPage` (Name,
  Spalten zuordnen, Ziel entfernen), `AddConnectionPage` (Integration
  anlegen mit Knopf zu `NOTION_INTEGRATIONS_URL`, Token, Name; danach direkt
  `AddTargetPage`; für Confluence Adresse, je nach Art E-Mail und API-Token
  mit Knopf zu `ATLASSIAN_API_TOKENS_URL` oder ein Zugriffstoken mit Knopf
  zu `confluenceTokensUrl`). `ConfluenceTargetForm`: Space wählen, darin
  optional eine Elternseite suchen. Status immer in Worten (`connections/status.ts`). Die
  Logik liegt im Store `src/lib/export/remote/connections.svelte.ts` (Status
  je Verbindung, Anlegen, Datenbank anlegen, Ziele ändern); ein abgelehntes
  Token kommt wieder aus dem Schlüsselbund. `TargetForm`: **neue Datenbank**
  (`databaseSchema`: eine Spalte passender Art pro Angabe, Namen aus
  `send.fields.*`, Zuordnung steht damit sofort) unter einer freigegebenen
  Seite, ohne Seite eine Anleitung zum Freigeben, die Liste lädt beim
  Zurückkehren ins Fenster neu; oder **bestehende Datenbank**
  (`suggestMapping`).
- **Senden** (`SendDialog.svelte`, `send.svelte.ts`): „Datei → Senden an …“
  (`send` → `menu://send`) und „…“ im Editor. Der Dialog wählt das Ziel
  (`targetName`: „Interviews · Kunde 1“); ohne Ziel führt er in die
  Einstellungen. Ist das Transkript nicht pseudonymisiert, steht ein Hinweis
  mit „Pseudonymisierte Fassung …“ im Dialog, und vor dem Senden fragt
  `confirmNames`. Spalten werden vor jedem Senden frisch geladen; fehlende
  nennt der Dialog. Für Confluence baut der Dialog das Storage Format
  (`toStorage`, Namen der Eigenschaften aus `send.fields.*`) und die Labels
  und ruft `confluence_send`. `errorText` macht aus jedem `RemoteError` einen Satz mit
  dem nächsten Schritt; Escape bricht ein laufendes Senden ab.

## Stapel (#16)

- `src/lib/import/batch.svelte.ts`: Liste mit Zustand pro Datei
  (`waiting`, `running`, `done`, `failed`, `skipped`, `cancelled`), läuft
  nacheinander: `probe_file` → `prepare_audio` (Spur 0) →
  `transcribeAndSeparate` (`src/lib/transcribe/pipeline.ts`, gemeinsam mit
  dem Einzelimport; bei Sprache „automatisch“ vorher `detect_language`) →
  `renderMarkdown` → `write_transcript` → Zusatzformate mit
  `writeExports(…, "never")` → `discard_audio`.
- Ziel und Name: `batch-paths.ts` (`batchTarget`, `candidates`), der erste
  freie Name laut `files_exist`, nie überschreiben.
- Mehr als eine Aufnahme (Dialog oder Ablegen) öffnet in `+page.svelte`
  die Ansicht `batch` (`BatchPanel.svelte`). Solange der Stapel läuft,
  startet keine Einzeltranskription und umgekehrt; whisper und die
  Sprechertrennung laufen nur einmal gleichzeitig.
- Die Seitenleiste zeigt unter „In Arbeit“ den Einzelimport (solange
  `importer.phase` nicht `idle`/`error` und nicht gespeichert ist) und den
  Stapel (solange er Dateien hat); ein Klick führt zur Ansicht zurück.

## Dateien vom System (#83)

- `bundle.fileAssociations` in `tauri.conf.json` meldet `.md`/`.markdown`
  mit Rolle „Editor“ und Rang „Alternate“ an: Wortlaut steht unter „Öffnen
  mit“, wird aber nie von selbst Standard. Nur auf dem Mac
  (`tauri.macos.conf.json`, ersetzt die Liste ganz) kommen Aufnahmen
  (`public.audiovisual-content`) und `txt`/`vtt`/`docx`/`rtf` mit Rang
  „None“ dazu: Das Dock-Symbol nimmt sie an, „Öffnen mit“ zeigt sie nicht.
  Die Transkript-Formate brauchen eigene `contentTypes` (`public.text`,
  docx): Tauri setzt sonst nur Text und RTF, und macOS übergeht die Endungen,
  sobald Inhaltstypen da sind.
  Windows kennt keinen Rang, deshalb dort nur Markdown.
- macOS meldet Finder, „Öffnen mit“ und Dock als `RunEvent::Opened`
  (`run` in `lib.rs`). `src-tauri/src/opened.rs` hält die Pfade fest, bis
  das Hauptfenster zuhört: Es hört erst auf `app://open-files` und holt dann
  mit `take_opened_files`, was bis dahin kam (Kaltstart per Doppelklick).
  Danach gehen Pfade direkt als Event. Ist das Hauptfenster zu, entsteht es
  neu (`create_main_window`) und sammelt wieder.
- Windows und Linux geben Dateien beim Start als Argumente; vorhandene
  Dateien aus `std::env::args()` gehen denselben Weg. Eine schon laufende
  Instanz bekommt sie dort noch nicht (bräuchte das Single-Instance-Plugin).
- Im Fenster nimmt `openFromSystem` (`routes/+page.svelte`) denselben Weg
  wie Ablegen: `openPaths`, während eines Imports nur eine einzelne `.md`.
  Ein ungespeicherter Text-Import wird nur nach Rückfrage ersetzt
  (`TextImport.openFile`), auch beim Ablegen und über ⌘O.
- Testen geht nur mit der gebauten App (`tauri build --bundles app`), nicht
  mit `tauri dev`: Erst das Bundle hat die Einträge in `Info.plist`.

## Links mit yt-dlp (#19)

- `src-tauri/src/ytdlp.rs`: yt-dlp liegt unter `<App-Daten>/tools/yt-dlp`,
  geladen aus `github.com/yt-dlp/yt-dlp/releases/latest/download/<asset>`
  (`asset_name` je Plattform) und geprüft gegen `SHA2-256SUMS` desselben
  Releases. Nicht gebündelt, also nicht in den Lizenzhinweisen; geladen wird
  nur nach einem Klick (Import oder Einstellungen → Komponenten).
- Die Version steht nach der Installation in `tools/yt-dlp.version`
  (`known_version`). yt-dlp startet als gepacktes Python-Programm in 2 bis
  3 s, deshalb fragt `status` es nur, wenn die Datei fehlt, und merkt sich
  die Antwort (#86).
- `fetch_link` startet yt-dlp ohne Shell, die URL nach `--`, mit
  `--ignore-config --no-cookies --no-cookies-from-browser --no-playlist`,
  `--fixup never` (die Fixups brauchen ffmpeg-Optionen, die der schlanke
  LGPL-Build nicht hat),
  Format `bestaudio[ext=m4a]/bestaudio/best` (m4a spielt WebKit selbst) und
  dem ffmpeg-Sidecar. Fortschritt und Ergebnis kommen über eigene
  `--progress-template`- und `--print after_move:`-Zeilen; Fehler ordnet
  `classify` der letzten `ERROR:`-Zeile zu. Download in
  `<Cache>/links/<Zeit>/`, beim Start geleert.
- Danach läuft der normale Import mit der Datei (`importer.openLink`).
  Front-Matter: `source` = URL, `source_title`, `source_channel`;
  Pseudonymisierung entfernt alle drei. „Tonspur behalten“ kopiert beim
  Speichern nach `<md-Name>.<ext>` (`keep_link_audio`), `find_recording`
  sucht bei einer URL genau dort.

## Wiedergabe (#25)

- `src/lib/playback/player.svelte.ts` (Store), `PlayerBar.svelte` unter
  dem Text (immer da, solange ein Transkript offen ist; dieselben Aktionen
  wie das Menü), Menü „Wiedergabe“ (`playback:*` → `menu://playback`).
- Eine pseudonymisierte Fassung (`pseudonymized: true`, `meta().pseudonymized`)
  hat keine Wiedergabe: kein Kontext für den Player, keine Leiste, Klick auf
  Zeitstempel und Menü tun nichts außer einem Hinweis. Die Originalaufnahme
  darf so gelöscht werden.
- Die Aufnahme sucht `find_recording` in Rust: der Dateiname aus `source`
  neben der `.md`, sonst ein früher gewählter Pfad aus `recordings` in
  `settings.json`. Gefunden wird sie für das Asset-Protokoll freigegeben
  (`asset_protocol_scope().allow_file`, Scope sonst leer; CSP `media-src`
  mit `asset:`). Tauri-Feature `protocol-asset`.
- WebKit spielt mp4, m4a, mov, mp3, wav, aac und flac selbst. Andere
  Formate (oder ein Ladefehler) laufen über die WAV aus `prepare_audio`,
  die beim Schließen der Wiedergabe gelöscht wird.
- Klick auf einen Zeitstempel (Plugin `playOnClick` in
  `MarkdownEditor.svelte`), „Ab Zeitstempel abspielen“ nimmt den letzten
  Zeitstempel bis zum Ende des Absatzes bzw. der Zeile
  (`timestampAtCursor`, `src/lib/playback/time.ts`).

## Testdaten

```sh
brew install yt-dlp
scripts/fetch-testdata.sh
```

Lädt zwei Interviews (Deutsch, Englisch; Creative Commons BY) sowie ein
Video mit und eines ohne Ton nach `testdata/`, dazu WAV-Ausschnitte von
4 Minuten, `mixed-interview.wav` (abwechselnd je 20 s Deutsch und Englisch,
#27) und eine kaputte Datei. Das schlanke ffmpeg hat keinen `concat`-Filter
und kein Roh-PCM; das Skript hängt deshalb die Samples von WAV-Stücken
hinter einen Kopf und lässt ffmpeg die Länge korrigieren. `testdata/` ist in `.gitignore` und darf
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

## Build

`.dmg`, Signatur, Lizenzhinweise und erster Start auf einem anderen Mac:
siehe [build.md](build.md).

## Aufbau

```text
src/                     Oberfläche (SvelteKit, nur Client, kein SSR)
  routes/+layout.svelte  lädt Styles, Einstellungen, Theme, Sprache
  routes/+page.svelte    Hauptfenster
  routes/settings/       Einstellungsfenster (eigenes natives Fenster)
  routes/about/          „Über Wortlaut“: Icon, Version, Links, Lizenz, Drittlizenzen
  lib/links.ts           Adressen außerhalb der App (GitHub, Website, Release)
  lib/update/            Updates: suchen, laden, neu starten (#56)
  lib/i18n/              Texte de/en, t()
  lib/format.ts          Zahlen, Größen, Zeiten je Sprache
  lib/settings.svelte.ts Einstellungen (tauri-plugin-store, fensterübergreifend)
  lib/theme.ts           hell/dunkel nach dem System
  lib/platform.ts        Plattform-Erkennung und Verhaltensunterschiede
  lib/styles/            tokens.css, base.css, platform/<os>.css
  lib/import/            Datei öffnen: Zustände, Texte, Typen; Stapel (#16);
                         Transkripte von anderswo (transcripts.ts, #18)
  lib/transcribe/        Transkription und Sprechertrennung (pipeline.ts), Bereiche je Sprache (regions.ts), Texte
  lib/link/              yt-dlp und Links (#19)
  lib/models/            Modell-Liste, Status-Texte
  lib/export/            Personen, Redeanteil, Markdown-Export
  lib/profiles/          Options-Profile: prüfen, Store über alle Fenster
  lib/document/          Front-Matter, Editor-Syntax, offene Datei (Autosave, Wächter)
  lib/components/        Svelte-Komponenten (ImportPanel, PeopleList, …)
static/theme-init.js     setzt Theme und Plattform vor dem ersten Zeichnen
src-tauri/               Rust-Kern
  src/lib.rs             Fenster, Plugins, Befehle
  src/menu.rs            natives Menü, übersetzt
  src/update.rs          Updates, die sich beim Beenden selbst installieren
  src/ytdlp.rs           yt-dlp laden, Tonspur eines Links holen (#19)
  src/migrate.rs         Umzug der Ordner von der alten Kennung (#50)
  src/textimport.rs      Text aus Transkriptdateien, .docx entpacken (#18)
  src/audio.rs           ffprobe/ffmpeg-Sidecars: prüfen, nach WAV umwandeln
  src/models.rs          Modellkatalog, Download mit Prüfsumme und Fortsetzen
  src/transcribe.rs      Spracherkennung mit whisper.cpp, Wörter mit Zeiten
  src/diarize.rs         Sprechertrennung, Zuordnung der Wörter zu Personen
  src/document.rs        Transkript lesen, speichern, beobachten; Zwischenstand, Hörprobe
  src/profiles.rs        Options-Profile als JSON-Dateien
  binaries/              ffmpeg/ffprobe pro Target-Triple (nicht eingecheckt)
  tauri.conf.json        gemeinsame Konfiguration
  tauri.macos.conf.json  macOS: Overlay-Titelleiste, Transparenz für Vibrancy
  deny.toml              Lizenz-Allowlist für Rust
```

**Fenster:** Einstellungen und „Über“ öffnet Rust (`open_settings`,
`open_about`). Ihr Titel steht auf dem Mac nicht in der Titelleiste
(`hidden_title`), nur im Menü „Fenster“ und für VoiceOver.

**Befehle und Hauptthread (#86):**
- Ein `#[tauri::command]` ohne `async` läuft auf dem Hauptthread, und solange er läuft, zeichnet das Fenster nicht.
- Befehle mit Platten-, Netz-, Prozess- oder Schlüsselbundzugriff sind deshalb `async`.
- Was länger dauern kann (große Dateien lesen oder kopieren, ein Programm starten), läuft zusätzlich über `blocking(…)` in `lib.rs`, also auf dem Blocking-Pool.
- Synchron bleiben nur Fenster- und Menübefehle, reine Berechnungen und `cancel_*`.
- Weil Befehle so gleichzeitig laufen können, schreiben alle Dateien der App über `document::write_atomic`. Die Temp-Datei hat einen eindeutigen Namen und wird erst danach umbenannt.

**Beenden (#92):** Bei `RunEvent::Exit` (Fenster schließen, ⌘Q, Neustart nach
einem Update) gibt `transcribe::release` den zwischengespeicherten
Whisper-Kontext frei. Eine laufende Transkription wird vorher abgebrochen und
bekommt bis zu 5 s, ihre Kopie loszulassen. Sonst lebt der Kontext bis nach
`exit`, und ggml bricht beim statischen Abbau seines Metal-Geräts ab
(`GGML_ASSERT([rsets->data count] == 0)`), mit Absturzbericht.
Eine laufende Sprechertrennung (sherpa-onnx) lässt sich nicht anhalten; endet
der Prozess unter ihr, wirft ONNX in ihrem Thread eine Ausnahme. `exit_cleanly`
in `lib.rs` wartet deshalb bis zu 2 s (`diarize::wait_idle`) und beendet den
Prozess sonst mit `libc::_exit` ohne die statischen Aufräumroutinen. Beim
Neustart nach einem Update (`ExitRequested` mit `RESTART_EXIT_CODE`) nicht:
Tauri startet erst nach dem `Exit`-Ereignis neu.

## Gestaltung

- Komponenten verwenden nur die semantischen Variablen aus
  `src/lib/styles/tokens.css` (`--surface`, `--text`, `--accent`,
  `--space-*` …), nie feste Werte.
- Akzentfarbe: `--accent` nur für Flächen mit `--accent-text` darauf
  (abgedunkelt für weiße Schrift), `--accent-ink` für Text, Links und
  Linien auf Fenster und Flächen (im Dunkelmodus aufgehellt, #45).
- Jede Plattform hat eine eigene Theme-Datei mit hell und dunkel:
  `platform/macos.css` jetzt, `windows.css` und `linux.css` später (#20, #21).
  `data-platform` und `data-theme` am `<html>` wählen die Werte aus.
- Verhalten, das sich je Plattform unterscheidet (⌘ vs. Strg, Reihenfolge
  der Dialog-Buttons), steht in `src/lib/platform.ts`.
- Keine Mac-exklusiven APIs ohne Ersatz. Mac-Spezifisches in Rust steht
  hinter `#[cfg(target_os = "macos")]`.
- Texte: siehe [docs/sprache.md](sprache.md).

## Einstellungen

Das Fenster (`routes/settings/+page.svelte`, #38) hat links die Bereiche
Profile, Eingabesprachen, Komponenten, Verbindungen, Darstellung und Updates
(ARIA-Tabs, ↑/↓, Pos1, Ende), rechts nur den gewählten. `open_settings` nimmt
optional `section` (`profiles`, `languages`, `models`, `connections`,
`appearance`, `updates`): Ein neues Fenster öffnet `settings?section=…`, ein
offenes bekommt das Event `settings://section`. Der Import springt so bei
fehlendem Modell zu „Komponenten“. Die Kennung heißt weiter `models`, auch
seit der Bereich „Komponenten“ heißt (#85): Sie wird nirgends gespeichert,
und Rust (`SETTINGS_SECTIONS`) muss nicht mitziehen.

**Ein Muster für alle Bereiche (#90):** Jeder Bereich ist aufgebaut wie die
macOS-Systemeinstellungen: Titel, Einleitung, dann Gruppen aus Zeilen. Die
Klassen stehen in `src/lib/styles/settings.css` (nur unter `.settings`):
`.pane` für einen Bereich, `.rows-group` mit optionalem `.rows__title` und
`.rows__note`, `.rows` als Kasten, `.row` als Zeile (Beschriftung links,
Bedienelement rechts), `.row__text` mit `.row__label` und `.row__hint` für
mehrzeilige Zeilen, `.row__actions` für Buttons. Eine Einstellung mit einem
Wert steht direkt in der Zeile. Nur wenn es zu einem Eintrag Details gibt
(Profil, Verbindung, Ziel), wird die Zeile ein `.row--link` mit `.chevron`
und öffnet eine Unterseite über `DrillDown` und `PageHeader`. Keine eigenen
Kästen und Innenränder in den Bereichen.

**Darstellung (#39):** `transcriptZoom` (0,8 bis 2, `src/lib/zoom.ts`) setzt
CSS `zoom` um den Editortext; die Details behalten ihre Größe. Das Menü „Darstellung“
schickt `menu://zoom` (`in`/`out`/`reset`) ans Hauptfenster. Weil ⌘= auf
deutschen Tastaturen ⇧ braucht, fängt das Hauptfenster ⌘+/⌘=/⌘−/⌘0 auch
selbst ab; eine zweite Aktion innerhalb von 80 ms wird verworfen, falls
Menü und Taste denselben Anschlag sehen.

**Schrift (#40):** `transcriptFont` (`system`, `serif`, `rounded`, `mono`)
wählt `--font-transcript-<wahl>` für den Editortext. Die Stapel stehen in
`tokens.css`, für macOS in `platform/macos.css` (New York, SF Pro Rounded);
`ui-serif` und `ui-rounded` fallen auf anderen Systemen zurück.

Gespeichert in `settings.json` im App-Datenordner (über
`tauri-plugin-store`): Eingabesprachen, das Modell aus der Einrichtung
(Startwert für das Profil „Standard“) und das vorausgewählte Profil
(`defaultProfile`). Die Profile selbst liegen als eigene Dateien daneben,
siehe „Transkription“.

Farbschema (`colourScheme`: `system`/`light`/`dark`) und Sprache der
Oberfläche (`uiLanguage`: `system`/`de`/`en`) stehen unter „Darstellung“,
Standard ist jeweils „System“ (#43, nach #30). `theme.ts`
(`applyColourScheme`) setzt `data-theme` und das native Fenster-Theme
(`setTheme`, `null` = System) und folgt bei „System“ `prefers-color-scheme`
live. Während des Wechsels sind Übergänge abgeschaltet
(`data-theme-switching`), sonst bleiben Buttons in Fenstern im Hintergrund
sekundenlang in der alten Farbe. Die Systemsprache meldet Rust
(`system_locale`), weil `navigator.language` im Webview der
App-Bundle-Sprache folgt. Das Menü baut Rust beim Start in der
Systemsprache; weicht die gewählte Sprache ab oder ändert sie sich, baut
das Hauptfenster es über `set_menu_language` neu, die Häkchen
(`CHECK_IDS`) werden übernommen. Für das erste Zeichnen spiegelt
`settings.svelte.ts` `colourScheme` und `uiLanguage`, `+layout` die
Systemsprache (`systemLocale`) in `localStorage`, weil `theme-init.js`
synchron laufen muss. Der frühere Wert `appearance` wird beim Start
gelöscht.

**Updates (#56):** `checkForUpdates` (Standard an). `lib/update/updater.svelte.ts`
hält den Zustand (`idle`, `checking`, `current`, `available`,
`downloading`, `ready`, `failed`) und ruft `check()` von
`@tauri-apps/plugin-updater` auf. Das Hauptfenster sucht einmal nach dem
Laden der Einstellungen, still und nicht im Dev-Modus; ein Fehler (offline)
zeigt nichts. Der Hinweis steht unten in der Seitenleiste. Vor dem
Neustart fragt `install()` nach, wenn eine Transkription, ein Stapel oder
ein Download läuft (`running`) oder ein Transkript ungespeichert ist
(`unsaved`), und schreibt den offenen Editor (`session.flush()`). Danach
`download()`, `install()`, `relaunch()` (`tauri-plugin-process`). Fehler
werden nach Ursache erklärt (`.dmg` schreibgeschützt, fehlende Rechte,
Signatur). „Jetzt suchen“ im Einstellungsfenster sucht dort; findet es
etwas, schickt es `update://found` ans Hauptfenster, das dann selbst sucht
und den Hinweis zeigt.

Mit `installUpdates` (Standard an, wirkt nur zusammen mit `checkForUpdates`)
installieren sich Updates selbst: Die stille Suche im Hauptfenster gibt den
Fund an `update_prepare` (`update.rs`), das ihn im Hintergrund lädt, prüft und
im Speicher hält (Zustände `preparing`, `prepared`). `install_prepared` ersetzt
die App bei `RunEvent::Exit`, vor `exit_cleanly`, das den Prozess sofort beenden kann;
„Jetzt neu starten“ löst nur den Neustart aus. Es kommt nie ein Passwortdialog:
Darf die App sich nicht selbst ersetzen, bleibt es beim Hinweis mit
„Installieren“. Scheitert das Installieren beim Beenden, steht die Version in
`update-failed.txt` im Datenordner und wird nur noch von Hand angeboten.
Ausschalten verwirft das Geladene (`update_discard`). Nur macOS. Will eine App
einen anderen Zeitpunkt, ruft sie `install_prepared` bzw. den Neustart dort auf.

Schlüssel, `latest.json` und Release: siehe
[build.md](build.md#updates).
„Installieren“ im Einstellungsfenster (#69) schickt `update://install` ans
Hauptfenster (es kommt nach vorn: `unminimize`, `show`, `setFocus`) und
schließt die Einstellungen. Das Hauptfenster ruft `installRequested()`:
kennt es das Update noch nicht (Suche beim Start aus), sucht es erst, dann
`install()` mit derselben Nachfrage. Dafür die Rechte
`core:window:allow-close`, `-set-focus`, `-show` und `-unminimize`.
