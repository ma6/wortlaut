# Wortlaut transcript format, version 1

A Wortlaut transcript is a Markdown file that people can read and edit, and
that tools can rely on. This page describes everything Wortlaut writes into
it. It is for people who process transcripts with their own scripts,
research tools or Obsidian, and for anyone who wants to know what a field
means.

```markdown
---
title: interview-p07
study: Onboarding 2027
participant: P07
moderator: Søren Kühn
recorded: "2026-12-10"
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
  format: 1
  profile: Onboarding 2027
  profile_id: onboarding-2027
  model: large-v3-turbo
  mode: verbatim
  glossary:
    - Checkout
  reading_aids:
    uncertain_below: 0.5
    pauses_from: 3
  diarization: sherpa-onnx (pyannote-segmentation-3.0, campplus-voxceleb)
  app: Wortlaut 0.7.0
  created: "2026-12-14T17:30:00+01:00"
---

**Søren Kühn** [00:00:03]
Erzähl mal, wie du normalerweise einkaufst.

**Łucja Wiśniewska** [00:00:11]
Also meistens [Pause 4 s] schaue ich zuerst in die ==Wunschliste==. [lacht]
<!-- nochmal reinhören -->
```

## The promise

- **Only additions.** Within version 1, new fields and new values may be
  added. No field is renamed or removed, and none changes its meaning. A
  file written today stays valid for every later Wortlaut.
- **Unknown fields stay.** When Wortlaut changes a file, it keeps fields it
  does not know, their order and YAML comments. You can add your own
  fields; a prefix such as `x_` keeps them apart from future Wortlaut
  fields.
- **Readers skip what they don't know.** Tools should ignore unknown fields
  and values instead of failing.
- **The version is in the file.** `transcription.format` is `1`. Files from
  Wortlaut before 0.7.0 have no `format` field; they are version 1 too.
  Wortlaut does not add the field to older files, because opening a file
  never changes it. A breaking change would be `format: 2`, and there is
  none planned.
- **Keys are identifiers.** Their spelling does not follow the app's
  British English (`pseudonymized`, `diarization`) and never changes.

## The file

- UTF-8, line breaks `\n` (Wortlaut keeps `\r\n` if a file has them).
- YAML front matter between two `---` lines at the very top, then the
  transcript text.
- Keys are always English, whatever language the interview or the app is
  in. Empty fields are left out rather than written empty.
- Values are quoted where YAML 1.1 would read them as something else:
  times (`"00:14:05"`), dates (`"2026-12-10"`) and words like `"no"` stay
  text in every YAML parser.

## Front matter

Kinds: *text*; *time* is `hh:mm:ss`; *date* is `YYYY-MM-DD`; *datetime* is
ISO 8601 with offset; *list* is a YAML list.

### Interview

| Field | Kind | | Meaning | Since |
|---|---|---|---|---|
| `title` | text | always | Title of the transcript. By default the recording's file name, the video's title or the imported transcript's title. | 0.1.0 |
| `pseudonymized` | `true` | optional | Only in a pseudonymised version (see below). | 0.1.0 |
| `study` | text | optional | Name of the study. | 0.1.0 |
| `participant` | text | optional | ID of the participant, such as `P07`. | 0.1.0 |
| `moderator` | text | optional | Who led the interview. | 0.1.0 |
| `recorded` | date | optional | Day of the recording. | 0.1.0 |
| `source` | text | optional | File name of the recording (no folder), the address of a video, or the file an imported transcript came from. Missing for pasted text. | 0.1.0 |
| `source_title` | text | optional | Title of the video at `source`. | 0.2.0 |
| `source_channel` | text | optional | Channel or author of the video at `source`. | 0.2.0 |
| `duration` | time | optional | Length of the recording. | 0.1.0 |
| `language` | text | optional | Main language, an ISO 639-1 code such as `de` or `en`. | 0.1.0 |
| `languages` | list of text | optional | With mixed languages: all languages spoken, longest first. | 0.2.0 |
| `pseudonyms` | list | optional | Your own terms for pseudonymising, kept for next time: `pseudonyms[].term` is the text to replace, `pseudonyms[].placeholder` what replaces it (without brackets). Never in a pseudonymised version. | 0.1.0 |

### People

`speakers` is a list with one entry per person, in the order they first
speak. Missing without speaker separation.

| Field | Kind | | Meaning | Since |
|---|---|---|---|---|
| `speakers[].name` | text | always | The name as it appears in the paragraph headings. | 0.1.0 |
| `speakers[].role` | text | optional | `moderator`, `participant` or `observer`; missing if not set. | 0.1.0 |
| `speakers[].language` | text | optional | With mixed languages: the language this person speaks. | 0.2.0 |
| `speakers[].talk_time` | time | optional | How long the person spoke. Missing for imported transcripts without exact times. | 0.1.0 |
| `speakers[].talk_share` | number | optional | The same as a fraction of the recording, two decimals (`0.3` = 30 %). The rest is pauses and overlap. | 0.1.0 |

### How it was made

`transcription` is always there.

| Field | Kind | | Meaning | Since |
|---|---|---|---|---|
| `transcription.format` | `1` | always | Version of this format. | 0.7.0 |
| `transcription.profile` | text | optional | Name of the profile used, as it was then. | 0.1.0 |
| `transcription.profile_id` | text | optional | Id of that profile; stays when the profile is renamed. | 0.5.1 |
| `transcription.model` | text | optional | Recognition model, such as `large-v3-turbo`. Missing for imports. | 0.1.0 |
| `transcription.mode` | text | always | `verbatim` (every word, fillers included) or `smoothed`. | 0.1.0 |
| `transcription.glossary` | list of text | optional | Terms given to the recognition. | 0.1.0 |
| `transcription.reading_aids` | map | optional | Thresholds of the reading aids, each missing when turned off: | 0.1.0 |
| `transcription.reading_aids.uncertain_below` | number | optional | Words below this probability (0 to 1) are marked `==uncertain==`. | 0.1.0 |
| `transcription.reading_aids.pauses_from` | number | optional | Silences from this many seconds on are written as `[Pause 4 s]`. | 0.1.0 |
| `transcription.diarization` | text | optional | How speakers were separated; missing without speaker separation. | 0.1.0 |
| `transcription.mixed_languages` | `true` | optional | The interview was transcribed language by language. | 0.2.0 |
| `transcription.removed_phrases` | integer | optional | Number of sentences the recognition made up in silence and Wortlaut left out. Missing when there were none. | 0.6.0 |
| `transcription.imported_from` | text | optional | Only for imported transcripts: `vtt` (WebVTT from Teams, Zoom and others), `google-meet` or `text`. | 0.3.0 |
| `transcription.timing` | text | optional | Only for imports: `exact` (times for every paragraph), `approximate` (times now and then, the rest estimated) or `none`. | 0.3.0 |
| `transcription.app` | text | always | Wortlaut and its version, such as `Wortlaut 0.7.0`. | 0.1.0 |
| `transcription.created` | datetime | always | When the transcript was written. | 0.1.0 |

## Text

- **Paragraphs** are separated by a blank line. Each paragraph starts with a
  heading line: the person in bold and the time the paragraph begins,
  `**Søren Kühn** [00:00:03]`. Without speaker separation, only the time:
  `[00:00:03]`. The text follows on the next line. Asterisks in names are
  escaped (`\*`). When someone splits a paragraph to assign part of it to
  another person, the new times, `talk_time` and `talk_share` are estimated
  from the length of the text. Two paragraphs in a row can then belong to
  the same person.
- **Uncertain words**: `==word==`, a word the recognition was unsure about.
  Obsidian and many editors show it highlighted.
- **Pauses**: `[Pause 4 s]`, a silence in whole seconds.
- **Marks** describe how something was said, in square brackets. Wortlaut
  writes them in the language of the app and reads both languages; it never
  translates them afterwards.

  | Meaning | English | German |
  |---|---|---|
  | laughing | `[laughs]` | `[lacht]` |
  | sighing | `[sighs]` | `[seufzt]` |
  | coughing | `[coughs]` | `[hustet]` |
  | noise | `[noise]` | `[Geräusch]` |
  | not understood | `[inaudible]` | `[unverständlich]` |
  | talking at once | `[crosstalk]` | `[überlappend]` |
  | removed on purpose | `[redacted]` | `[anonymisiert]` |

- **Other notes in square brackets**, such as `[Firma]` or the placeholders
  of a pseudonymised version (`[Person A]`, `[Moderator]`), are written by
  hand or by Wortlaut and kept as they are.
- **Work notes** are HTML comments, `<!-- listen again -->`. Markdown apps
  don't show them. They are for the person reviewing and are left out of
  plain text, subtitles, pseudonymised versions and anything sent to Notion
  or Confluence.
- **Markdown**: `**bold**`, `*italic*` and backslash escapes (`\[`, `\*`)
  mean what they mean in Markdown. An escaped bracket is plain text, not a
  note. Tags you type, such as `#onboarding`, stay as they are.

## Variants

- **Transcribed** by Wortlaut: as above.
- **From a link**: `source` is the video's address, with `source_title` and
  `source_channel`; the title is the video's title.
- **Imported** from another tool: `transcription` has `imported_from` and
  `timing` instead of `model`, `glossary`, `reading_aids` and
  `diarization`. Without exact times there is no `talk_time` or
  `talk_share`.
- **Mixed languages**: `languages`, `speakers[].language` and
  `transcription.mixed_languages`.
- **Pseudonymised version**, a copy next to the original:
  - `pseudonymized: true`;
  - names are replaced in the text, in `speakers[].name` and in `moderator`
    by the role or the participant ID;
  - `source`, `source_title`, `source_channel` and `pseudonyms` are gone,
    and so are glossary terms that name people;
  - a title that named someone or the recording becomes neutral;
  - work notes are gone.
