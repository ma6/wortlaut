# Wortlaut

![](src-tauri/icons/128x128.png)

Wortlaut ist eine Desktop-App, die Interviews auf deinem Rechner
transkribiert. Sie macht aus einer Audio- oder Videoaufnahme ein Transkript
als Markdown, mit getrennten Personen und Zeitstempeln. Gedacht ist sie für
UX-Interviews. Die Aufnahmen verlassen dein Gerät nicht.

## Was Wortlaut kann

- **Aufnahmen öffnen:** mp4, mov, m4v, mkv, webm, avi, m4a, mp3, wav, aac,
  flac, ogg und opus, per Dialog oder Drag & Drop. Hat ein Video mehrere
  Tonspuren, wählst du eine aus.
- **Sprache erkennen:** Die Eingabesprache wird aus Stichproben der Aufnahme
  bestimmt, nur unter den Sprachen, die du in den Einstellungen angibst. Du
  kannst sie auch selbst festlegen.
- **Transkribieren:** mit [whisper.cpp](https://github.com/ggml-org/whisper.cpp),
  auf Apple Silicon über Metal. Zur Wahl stehen die Modelle „Genau“
  (large-v3-turbo) und „Schnell“ (small).
- **Personen trennen:** Parallel zur Transkription erkennt
  [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), wer wann spricht.
  Jedes Wort wird einer Person zugeordnet. Ein Wechsel kurz nach einem
  Satzende rückt auf das Satzende.
- **Personen benennen:** Hörprobe je Person, Name, Rolle (Moderation,
  Teilnehmende Person, Beobachtung) und Redeanteil. Personen mit demselben
  Namen werden zusammengefasst.
- **Speichern:** als `.md` mit YAML-Front-Matter. Ab dann ist die Datei die
  maßgebliche Fassung. Wurde sie außerhalb von Wortlaut geändert, fragt die
  App vor dem Überschreiben.
- **Oberfläche:** Deutsch und Englisch, hell und dunkel, beides nach dem
  System. Natives Menü, Fortschritt und Ergebnisse werden für Screenreader
  angesagt.

Wortlaut wertet Interviews **nicht** aus: keine Zusammenfassungen, keine
Codierung, keine Cloud. Das Transkript ist das Ergebnis, die Auswertung
machst du in deinen eigenen Werkzeugen.

### Beispiel

```markdown
---
title: interview-p07
source: interview-p07.mp4
duration: "00:47:12"
language: de
speakers:
  - name: Søren Kühn
    role: moderator
    talk_time: "00:14:05"
    talk_share: 0.3
  - name: Łucja Wiśniewska
    role: participant
    talk_time: "00:31:40"
    talk_share: 0.67
transcription:
  model: large-v3-turbo
  diarization: sherpa-onnx (pyannote-segmentation-3.0, campplus-voxceleb)
  app: Wortlaut 0.1.0
  created: "2026-12-14T17:30:00+01:00"
---

**Søren Kühn** [00:00:03]
Erzähl mal, wie du normalerweise einkaufst.

**Łucja Wiśniewska** [00:00:11]
Also meistens schaue ich zuerst in die Wunschliste.
```

## Datenschutz

- Aufnahmen und Transkripte bleiben auf deinem Rechner. Wortlaut hat keinen
  Server, kein Konto und keine Telemetrie.
- Das Netz braucht die App nur, um Modelle einmalig zu laden: die
  Whisper-Modelle und die Segmentierung von Hugging Face, die
  Stimmerkennung von GitHub. Jede Datei wird gegen eine feste SHA-256
  geprüft.
- Die umgewandelte Tonspur und der Zwischenstand vor dem ersten Speichern
  liegen im Cache der App. Die Tonspur wird gelöscht, sobald du eine andere
  Aufnahme öffnest, spätestens beim nächsten Start. Der Zwischenstand wird
  nach dem Speichern gelöscht.

## Stand

Wortlaut ist in Entwicklung und noch nicht als fertige App erhältlich. Was
bis zur ersten Version fehlt, steht im
[Plan für v1](docs/plaene/v1-transkription.md) und in den
[Issues](https://github.com/ma6/wortlaut/issues).

- **macOS** (Apple Silicon): Hauptplattform, läuft.
- **Windows und Linux:** vorgesehen, noch nicht gebaut.

## Selbst bauen

Du brauchst die Xcode Command Line Tools, Rust (stable), Node.js 22 oder
neuer und `cmake`. Dann:

```sh
npm install
scripts/fetch-ffmpeg.sh       # einmalig, baut ffmpeg und ffprobe
scripts/fetch-sherpa-onnx.sh  # einmalig, lädt sherpa-onnx (geprüft)
npm run tauri dev             # startet die App mit Hot Reload
```

Die Modelle lädst du danach in der App unter Einstellungen. Details,
Fehlerbehebung, Tests und der Aufbau des Codes stehen in
[docs/entwicklung.md](docs/entwicklung.md).

## Modelle

| Modell | Zweck | Größe | Lizenz |
| --- | --- | --- | --- |
| whisper large-v3-turbo | Spracherkennung, „Genau“ | 1,6 GB | MIT |
| whisper small | Spracherkennung, „Schnell“ | 488 MB | MIT |
| pyannote-segmentation-3.0 | Sprechertrennung: wann spricht jemand | 6 MB | MIT |
| CAM++ VoxCeleb (3D-Speaker) | Sprechertrennung: wer spricht | 30 MB | Apache-2.0 |

## Gebaut mit

- [Tauri 2](https://tauri.app) (Rust) und [Svelte 5](https://svelte.dev)
- [whisper-rs](https://codeberg.org/tazz4843/whisper-rs) für whisper.cpp
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) mit onnxruntime
- [FFmpeg](https://ffmpeg.org) als eigener, schlanker LGPL-Build zum
  Umwandeln der Tonspur (Hinweise in `src-tauri/licenses/ffmpeg/`)

Neue Abhängigkeiten brauchen eine Lizenz, die zu MIT passt. Das prüft
`scripts/check-licenses.sh`.

## Mitarbeiten

- Ablauf mit Ticket, Plan und Commit-Format: [docs/workflow.md](docs/workflow.md)
- Texte in der App, Anrede und Glossar: [docs/sprache.md](docs/sprache.md)
- Gestaltung: nur semantische Variablen aus `src/lib/styles/tokens.css`,
  hell und dunkel immer beide

## Lizenz

[MIT](LICENSE)
