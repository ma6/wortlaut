# Wortlaut

![](src-tauri/icons/128x128.png)

Wortlaut transcribes interviews on your Mac. Open an audio or video
recording, and you get a transcript in Markdown: who said what, with
timestamps. It is made for user research interviews, and your recordings
never leave your computer.

Wortlaut does not analyse interviews. There are no summaries, no coding and
no cloud. The transcript is the result; you do the analysis in your own
tools. Markdown is ideal for that, including AI: give the file to the
assistant of your choice to summarise, code or compare interviews. The
names, roles and timestamps come along. If the interviews must not leave
your Mac, use a local model.

## Status

Version 0.10.0 is out: install it with Homebrew or download it from
[Releases](https://github.com/ma6/wortlaut/releases/latest) (see
[Install](#install)). What comes next is in the [issues](https://github.com/ma6/wortlaut/issues).

## Requirements

- A Mac with Apple Silicon (M1 or newer)
- macOS 13 Ventura or newer
- About 2 GB of free disk space for the models

Windows, Linux and Intel Macs are planned.

## Install

**With [Homebrew](https://brew.sh):**

```sh
brew install --cask ma6/tap/wortlaut
```

Wortlaut updates itself (see [Updates](#updates)), so `brew upgrade` leaves
it alone; `brew upgrade --cask --greedy wortlaut` updates it through Homebrew
instead. `brew uninstall --zap --cask wortlaut` also removes the models, profiles and settings (not your
transcripts).

Wortlaut is not notarised by Apple. So that macOS does not block it after
every install and update, the cask removes the quarantine flag from
`Wortlaut.app`, and Wortlaut opens without asking. Homebrew shows this note
when installing.

**Or by hand:**

1. Download `Wortlaut_<version>_aarch64.dmg` from
   [Releases](https://github.com/ma6/wortlaut/releases/latest), or
   [build it yourself](#build-from-source).
2. Open the `.dmg` and drag Wortlaut into your Applications folder.

**First start without Homebrew:** Wortlaut is not notarised by Apple, so
macOS blocks it the first time you open it, also after an update. Click **Done** in the
warning, then open **System Settings → Privacy & Security**, scroll down and
click **Open Anyway** next to Wortlaut. Confirm with your password. On
macOS 13 and 14, right-clicking the app and choosing **Open** also works.

### Updates

From version 0.4.0 on, Wortlaut checks GitHub for a new version at launch.
It downloads it in the background, checks its signature and installs it when you quit. A note at the
bottom of the sidebar says so; **Restart Now** installs it right away.
If a transcription is running or a transcript is not saved yet, it asks first.
**What’s New** opens the release notes.

**Settings → Updates** has a switch for installing automatically, one for the
check at launch, and **Check Now**. With automatic installing off, the note
offers **Install** instead.
When a new version is found there, **Install** closes Settings and installs
it from the main window, which asks first as above.
Wortlaut must be in a folder you may write to, such as Applications; if it
runs straight from the `.dmg`, drag it to Applications first. Versions
before 0.4.0 do not update themselves: install 0.4.0 once by hand.

If you use connections to Notion or Confluence: up to 0.7, macOS asked for
your keychain password after every update, once per connection. After the
update to the next version it asks one last time; click **Always Allow**,
and it stays allowed for later updates.

## Getting started

1. **Set up Wortlaut.** On first launch, Wortlaut asks you to:
   - **Download the models.** **Accurate (large-v3-turbo)** is recommended;
     **Speaker separation** comes with it. This happens once; after that,
     Wortlaut works offline.
   - **Choose your input languages.** Keep only the languages your
     interviews are in. Wortlaut picks among these when it detects the
     language, so fewer languages mean fewer mistakes. Your system language
     and English are suggested.

   Then click **Finish Setup**. You can change both later in **Settings**
   (⌘,).
2. **Open a recording.** Click **New Transcript** (⌘N), then **Choose
   File…**, drag the file into the window, or paste a link. If a video has several audio tracks, choose the one with the
   interview. For several recordings, see
   [Several recordings at once](#several-recordings-at-once).
3. **Check the settings for this recording.** They come from a
   **Profile**: **Standard** at first, or one you saved (see
   [Profiles](#profiles)). **Input language** is detected automatically;
   you can change it. Set **Number of people** if you know it, otherwise
   leave it at **Unknown**. **Model** is the speech recognition to use.
   Under **More options**:
   - **Filler words:** **Verbatim** keeps “uh”, “um” and the like;
     **Smoothed** removes them when saving. Words with meaning stay.
   - **Glossary:** technical terms, product names and other names, one per
     line. Wortlaut passes them to the speech recognition so it spells them
     right.
   - **Replacements:** terms the recognition keeps getting wrong, one rule
     per line as `wrong → right` (for example `Kann Bann → Kanban`).
     Wortlaut applies them after every transcription. You can also add them
     while [reviewing](#reviewing-uncertain-words).
   - **Reading aids:** words the recognition was unsure about are marked
     `==like this==` (probability below 50 % by default), silences of 3
     seconds or more appear as `[Pause 6 s]`. You can change both
     thresholds or turn them off.

   Then click **Transcribe**.
4. **Add the interview details.** Under **Interview**, enter the study, the
   participant's ID, the moderator and the recording date (prefilled from
   the file).
5. **Name the people.** Under **People**, play a **Voice sample** to hear
   who is who. Give each person a name and a role (**Moderator**,
   **Participant** or **Observer**). The preview shows the names right away.
   If people introduce themselves (“my name is …”, “ich heiße …”) or
   address each other (“Thanks, Łucja”), Wortlaut suggests their names;
   click **Use** to take one. It only suggests a name when it is fairly
   sure, so often you will still type them yourself.
6. **Save.** Click **Save Transcript…**. Wortlaut suggests a `.md` file
   next to the recording. From then on, that file is your transcript, and
   it opens in the editor.

Supported formats: mp4, mov, m4v, mkv, webm, avi, m4a, mp3, wav, aac, flac,
ogg and opus.

## Transcribing a video from a link

Instead of a file, paste a link to a video (YouTube and the many other
sites yt-dlp supports) under **Or paste a link to a video** and click
**Load**. Wortlaut downloads the audio only and then goes on as with a
file.

- The first time, Wortlaut needs the program
  [yt-dlp](https://github.com/yt-dlp/yt-dlp) (about 36 MB). Click
  **Download yt-dlp**; it comes from the official yt-dlp releases and is
  checked against their checksums. Sites change often, so update it now and
  then under **Settings → Components**.
- You are responsible for the rights to the video; Wortlaut checks nothing.
  Videos with copy protection (DRM), a login, private or age-restricted
  videos don't work: Wortlaut uses no cookies and no yt-dlp configuration of
  yours.
- The front matter names the video: `source` is its address, plus
  `source_title` and `source_channel`. The title of the transcript is the
  video's title, the recording date its upload date.
- The downloaded audio is deleted like converted audio, unless you tick
  **Keep the audio next to the transcript**, before transcribing or before
  saving. It is then saved
  under the transcript's name (`Talk.md`, `Talk.m4a`), and you can listen to
  it in the editor.

## Importing an existing transcript

Already have a transcript from Google Meet, Zoom or Teams? Wortlaut turns
it into its own format, without transcribing again:

- **Open** it (⌘O), drop it on the window, or choose **File → Import
  Transcript…** (⇧⌘I). Or click **Paste Text…** on the start page and paste
  it.
- Supported: Google Meet transcripts, also as a Google Docs download (**File
  → Download** as plain text `.txt`, Markdown `.md`, Word `.docx` or rich
  text `.rtf`), WebVTT from Zoom and Teams (`.vtt`), and any text with lines
  like `Name: text` or `[00:01:02] Name: text`.
- Wortlaut shows what it recognised: format, people, how exact the times
  are, and a preview. Pick a **Profile** for roles, mode, study and
  moderator, then **Save…**. The transcript opens in the editor, where you
  rename people and fill in the details.
- Times: WebVTT has them for every turn. Google Meet only marks every few
  minutes, so each turn gets the last mark before it. Without times, every
  turn says `[00:00:00]`.
- The front matter says where it came from, under `transcription`:
  `imported_from` (`google-meet`, `vtt` or `text`) and `timing` (`exact`,
  `approximate` or `none`). Speaking time is only written with exact times.
- To listen along, choose the recording once in the editor.
- A `.md` that is already a Wortlaut transcript simply opens in the editor.

## Several recordings at once

Choose or drop several recordings to open the **Batch**. Pick a
**Profile**, choose where to save (**Next to the recording** or **In a
folder…**) and click **Transcribe All**. Wortlaut transcribes the files
one after another and saves each transcript right away, plus the
subtitle and text formats the profile asks for. The list shows how far
each file is; **Open** takes a finished one into the editor. While you
work on a transcript, the batch stays in the sidebar under **In
progress**, as does a single recording being transcribed; click it to go
back.

- People are called “Person 1”, “Person 2” and so on, with the roles from
  the profile. Name them afterwards in the editor.
- Existing files are never replaced: if `P07.md` exists, the new one is
  saved as `P07 2.md`.
- With several audio tracks, the first one is transcribed; the list says
  so.
- **Cancel** stops the current file and all after it. **Try again**
  picks up the cancelled and failed ones.
- While a batch runs, you can read and edit transcripts, but not start
  another transcription.

## Interviews in more than one language

Sometimes the moderator asks in German and the participant answers in
English. Sometimes the whole interview switches language halfway, or
someone quotes a few sentences in another language. Turn on **Mixed
languages** before you transcribe (it is also part of a profile):

- Wortlaut first separates the people and detects each person's language
  from your input languages. Then it checks the speech stretch by stretch,
  so it also finds a switch of the whole interview and passages of about
  4 seconds or more in another language. A stretch only changes language
  when the detection is sure. Each part of the recording is then
  transcribed in its language.
- This needs speaker separation and takes longer: the people have to be
  known first, and checking the languages adds about 3 minutes per hour of
  recording on an M2 (shown as **Detecting languages…**).
- **Wrong language for a person?** After transcribing, **People** has a
  **Language** for each person. Change it, and only that person's parts are
  transcribed again. Passages detected in another language keep theirs.
  **Cancel** keeps the language as it was.
- **A passage missed?** In the editor, put the cursor in a turn or select
  several, then choose **Edit → Transcribe Passage Again…** (⇧⌘R, also
  under **…** at the top of the editor) and the
  language. Wortlaut transcribes these turns again from the recording (each
  runs to the next timestamp) and replaces their text; the heads stay, and
  ⌘Z undoes it. This also works for transcripts made without **Mixed
  languages**, but not for pseudonymised versions or imported transcripts
  without exact times.
- Smoothed mode leaves out the filler words of each person's language.
- The transcript notes the language spoken longest as `language`, all
  languages as `languages`, each person's `language` under `speakers`, and
  `mixed_languages: true` under `transcription`.
- Short interjections (under 3 seconds, like “okay”) are transcribed in the
  language around them.

## Profiles

A profile remembers everything you choose before transcribing: input
language, model, number of people, the role of each person (in the order
they first speak), filler words, glossary, reading aids, whether to offer a
pseudonymised version, mixed languages, glossary replacements, extra formats to save (SRT, WebVTT, TXT), and the
study and moderator for the interview details. Profiles fit a study or a kind of interview, for example
“Onboarding 2027” or “Interview EN smoothed”.

- **For one recording:** choose a profile above the settings, then change
  what you need. Changed values are marked **changed**; the profile itself
  stays as it is. **Update Profile** writes your changes into it, **Save
  as New Profile…** keeps them under a new name.
- **In Settings → Profiles:** the profiles are listed with their language
  and model. Click one to edit it, duplicate or delete it, or make it the
  one preselected for new recordings with **Use as Default**; **‹ Profiles**
  or Escape takes you back. **New Profile…** starts from a copy of
  **Standard**. Changes are saved right away. **Standard** comes with Wortlaut and can't
  be changed or deleted, so you always have a working profile: duplicate
  it for your own settings. For a recording made with **Standard**, only
  **Save as New Profile…** is offered.
- The transcript notes the profile's name under `transcription: profile`
  and its id under `profile_id`, which stays when you rename the profile.
- Profiles are JSON files in
  `~/Library/Application Support/com.martin-gude.wortlaut/profiles`.
  **Standard** is built in and has no file. If you changed **Standard** in
  a version before 0.5.3, your changes are kept as “Standard (custom)”.

## Editing transcripts

Saved transcripts open in Wortlaut's editor: click one under
**Transcripts** in the sidebar, or open any `.md` file with **File → Open…**
(⌘O) or by dragging it into the window.

From the Finder, right-click a transcript and choose **Open With → Wortlaut**,
or drop files on Wortlaut's Dock icon; this works whether Wortlaut is
running or not. Wortlaut does not make itself the default app for Markdown,
so Obsidian or your editor keeps opening `.md` files on a double click. To
open transcripts with a double click, choose Wortlaut under **Get Info →
Open with** for a file (or **Change All…**). A `.md` file that is not a
Wortlaut transcript goes to the transcript import, recordings go to the
import as if you had dragged them into the window.

The list in the sidebar keeps its order: new transcripts come in on top.
Drag an entry to sort the list, or press ⌥↑ / ⌥↓ on it. The × next to an
entry takes it off the list; the file stays where it is.
Right-click an entry to open it, show it in the Finder or remove it from the
list. Finished files of a batch have **Open** and **Show in Finder** too.

Right-click in the transcript text for the commands that fit there: cut,
copy and paste, **Copy as Quote** (also pseudonymised) when text is
selected, **Play from Timestamp**, **Assign Speaker…**, **Insert Mark…**,
**Add Note…**, **Transcribe Passage Again…** and **Save Clip…**. Commands
that do not apply, such as playback in a pseudonymised version, are left
out.

- Correct the text directly. Formatting works with shortcuts and Markdown
  (`**bold**`, `*italic*`); there is no toolbar.
- The bar at the top has the view, **Review**, **Details** and a **…**
  button with the rarer actions: assign a speaker, transcribe a passage
  again, save a pseudonymised version, and show the file in the Finder.
- Switch between **Formatted** and **Source** at the top, or with ⌘/
  (**View → Show Source**). Source shows the transcript text as plain
  Markdown; title and people stay in the details.
- The text is on the left. **Details** on the right hold the title, the
  recording, the interview and the people; each side scrolls on its own.
  Hide or show them with the **Details** button or **View → Show Details**.
- Change the title, names and roles in the details. A new name changes
  every paragraph of that person.
- Names at the start of each paragraph have a frame. Change one right
  there, in either view, and the person is renamed everywhere once you
  leave the name. Emptying a name brings the old one back.
- Similar voices can end up under the wrong person. **Edit → Assign
  Speaker…** (⇧⌘P, or in the **…** menu) gives the paragraph at the cursor
  to someone else; in the formatted view you can also right-click the name.
  Select text first to move only that part: Wortlaut splits the paragraph
  at whole words, or adds the part to the next or previous paragraph if it
  already belongs to that person. **New Speaker** adds someone the speaker
  separation missed. Times of split paragraphs and the talk shares are
  estimates. ⌘Z takes everything back.
- If the change of speaker is a few words off, place the cursor where it
  should be: ⌥⌘↑ gives everything before it in the paragraph to the
  previous speaker, ⌥⌘↓ everything after it to the next one. With text
  selected, that text moves; with the cursor in the name or at the start of
  the text, the whole paragraph. Both are in the **Edit** menu as **Assign
  to Previous Speaker** and **Assign to Next Speaker**.
- **Find** (⌘F, **Edit → Find**) searches the text as you type and shows
  how many matches there are; Return or ⌘G goes to the next one, ⇧Return or
  ⇧⌘G to the previous one. While the find bar is open, ⌘G and ⇧⌘G belong
  to it; otherwise they go through uncertain words. **Find and Replace…**
  (⌥⌘F) replaces the current match or all of them; ⌘Z takes back a whole
  **Replace All**. Names in turn heads, timestamps, marks and notes are
  found but never replaced, so a replacement cannot break a turn head; to
  rename a person, change the name in a turn head or in **Details**. Find
  works in both views. Esc closes the bar.
- Changes are saved automatically, a moment after you stop typing.
  Opening a file never changes it.
- **File → Close** (⌘W) saves and closes the transcript, takes it off the
  list in the sidebar and goes back to the start page; the file stays where
  it is. The window stays open, ⇧⌘W closes it. If changes cannot be saved, the transcript stays open.
- You can edit the same file in another editor at the same time. Wortlaut
  picks up those changes. If you have unsaved changes in both places, it
  asks which version counts.
- People still called “Person 1” get a name suggestion when they
  introduced themselves in the interview.
- Make the transcript text bigger or smaller with ⌘+, ⌘− and ⌘0 (or
  **View** in the menu, or **Settings → Appearance**). Wortlaut remembers
  the size.
- Choose the font of the transcript text under **Settings → Appearance**:
  System, Serif, Rounded or Monospace.
- **Marks** note how something was said: **Edit → Insert Mark…** (⇧⌘M)
  offers `[laughs]`, `[sighs]`, `[coughs]`, `[noise]`, `[inaudible]`,
  `[crosstalk]` and `[redacted]` at the cursor, in the language of the app
  (`[lacht]` … in German). Marks of both languages are recognised and never
  translated afterwards. When the recognition writes something like
  `(laughs)` or `[LAUGHTER]`, Wortlaut turns it into the same mark. Marks
  stay in plain text and subtitles.
- Tags like `#onboarding` that you type yourself stay as they are, also at
  the start of a line.
- **Notes** are for you while reviewing, such as “listen again” or “check
  this term”: **Edit → Add Note…** (⇧⌘K) puts one at the cursor. It shows
  as a small label in the text; double-click it to change or delete it.
  **Details** list all notes: click one to jump there. In the file a note
  is an HTML comment (`<!-- listen again -->`), so Obsidian and other
  Markdown apps don't show it. Plain text, subtitles and the pseudonymised
  version leave notes out.

## Quoting a passage

Select a passage and choose **Edit → Copy as Quote** (⇧⌘C). Wortlaut
copies what was said, who said it, the time of the turn and the study,
ready to paste into a report or slides:

```
“Mostly I look at my wishlist first.”
— Łucja Wiśniewska, 00:00:11, Onboarding 2027
```

A selection over several turns keeps each person on their own line. Notes
and the marks of uncertain words stay out; marks such as `[laughs]` and
pauses stay in. **Copy as Pseudonymised Quote** (⌥⇧⌘C) uses the same
pseudonyms as the pseudonymised version (participant ID or role) and
replaces the names of the people and your own terms in the text with their
placeholders. Quotation marks follow the language of the app.

## Saving a clip

To show a passage in a presentation, select it and choose **File → Save
Clip…** (also in the **…** menu). Times within a turn are estimated, so the
dialog shows start and end: listen to each, move them in steps of half a
second or type a time, then save. A clip is audio (M4A); from a video
recording you can also save video (MP4, macOS only). Cuts are exact,
because Wortlaut encodes the clip again. The clip holds the real voices and
faces of the people, so share it only as far as their consent allows. A
pseudonymised version has no clips.

## Reviewing uncertain words

Words the recognition was unsure about are marked in the text. You don't
have to look for them: click **Review** at the top of the editor (or
**Edit → Review Uncertain Words**, ⇧⌘U). Wortlaut collects every uncertain
word, jumps to the first one and moves on by itself after each decision:

- **Keep Word** (⌘↩) removes the mark.
- **Correct…** opens a field with the word; type the right one and press
  Return. If the same words stand elsewhere in the text, **Replace All**
  corrects every place at once. **Remember for Profile …** adds the right
  word to the glossary and the rule `wrong → right` to the replacements of
  the profile the transcript was made with, so future transcriptions spell
  it right. A transcript without a profile uses your default profile. If
  its profile was deleted, the option is not there. **Standard** never
  changes: for a transcript made with it, the correction goes into your
  default profile, or, if that is **Standard** too, **Remember in a New
  Profile** creates “Standard (custom)” and makes it your default.
- **Skip** leaves the word marked and goes on.
- **Listen** (⌥⌘L) plays the recording from just before the word. The time
  is estimated from the word's place in its paragraph. Tick **Play each
  word** to hear every word as it comes up.

While you review, the sidebar lists all uncertain words, the same wording
grouped and the most frequent first, so a term that is always wrong stands
out. Click one to jump there. ⌘G / ⇧⌘G go to the next or previous word
(unless the find bar is open).
Every decision can be undone with ⌘Z. Reviewing works in both views.

## Subtitles and plain text

Besides the Markdown file, Wortlaut writes SRT and WebVTT subtitles and
plain text (TXT), next to the transcript and with the same name:

- **When saving:** tick the formats under **Also save as** before
  transcribing (or in a profile). They use the exact times of the
  transcription.
- **From any transcript:** **File → Export…** (⇧⌘E) in the editor. Times
  within a turn are estimated from the length of its sentences, because
  an edited `.md` only keeps the timestamp at the start of each turn.

Subtitles have at most two lines of about 42 characters; the speaker's
name starts each turn (`Name: …` in SRT, a voice tag in WebVTT). Wortlaut
asks before it replaces a file. Marks like `[laughs]` stay in, notes are
left out.

## Sending to Notion and Confluence

**File → Send To…** (also under the **…** button in the editor) adds the
open transcript as a new page to a Notion database or a Confluence space.
It is an explicit export, like Save As: Wortlaut only ever adds pages and
never syncs them back.

### Notion

**Set up once** under **Settings → Connections**:

1. Click **Add connection…**, choose **Notion**, then **Open Integrations in Notion**. Create
   an internal integration for the workspace (**New integration**) and copy
   its token from **Configuration**.
2. Paste the token and give the connection a name, for example “Client 1”
   (or leave it empty to use the workspace name), then click **Connect**.
   The token goes to your keychain, not into the settings.
3. Wortlaut goes straight on to a target. The easiest way: **Create a new database**. Wortlaut
   creates it with a column for every detail (study, participant ID,
   moderator, recording date, duration in minutes, language, speakers,
   pseudonymised) as a table on a page you shared with the integration (on the page
   in Notion: **•••** → **Connections**; an empty page is enough). Notion
   does not let integrations create at the top of a workspace. Or **Choose an existing database** that is shared with
   the integration and pick which detail goes into which column.

### Confluence

Works with Confluence Cloud (`…atlassian.net`) and Confluence Data Center.
Under **Settings → Connections**, click **Add connection…**, choose
**Confluence** and enter the address of the site. Wortlaut tells from the
address which kind it is:

- **Cloud:** click **Open API Tokens**, create a token (for example
  “Wortlaut”) and copy it. Enter the email address of your Atlassian account
  and the token.
- **Data Center:** click **Open Access Tokens in Confluence** (in Confluence:
  your avatar → **Settings** → **Personal Access Tokens**), create a token
  and paste it.
  If your company's Confluence uses its own certificate, Wortlaut trusts it
  once it is installed on your Mac (your IT usually does this); otherwise it
  says the certificate is not trusted.

Then choose a **space** as the target, and if you like a page in it that the
transcripts go below (search by title); without one they go to the top of
the space. Each transcript becomes a page named after its title. At the top
of the page, a **Page Properties** macro lists the details (study,
participant ID, moderator, recording date, duration, language, speakers,
pseudonymised), so a **Page Properties Report** can list every interview of
a study. The page gets the labels `interview` and the study. If a page with
the same title already exists in the space, Wortlaut says so and you change
the title.

### Both

You can connect several workspaces and sites side by side, for example one
per client, and add several targets to each. The page lists the connections; click one to
rename it, see and add its targets, replace its token or remove it. Click a
target to rename it or change which detail goes into which column. When sending, you choose the target
(“Interviews · Client 1”); the last one is preselected.

**What goes along:** the turns with names and timestamps, marks like
`[laughs]` and pauses (in grey), and uncertain words, either highlighted or
without their marking (you choose when sending). **Work notes never go
along.** If the transcript is not pseudonymised, Wortlaut asks before it
sends real names.

Long interviews are sent to Notion in parts, with progress. If you stop or
something fails halfway, the half-written page goes to Notion's trash.

## Listening to the recording

Click a timestamp like `[00:12:34]` in the text to hear the recording from
there, for example to check a word marked as uncertain. The bar under the
text has the same buttons as the **Playback** menu: play/pause, 5 seconds
back and forward, **Play from Timestamp** (at the cursor), the speed and
the time.
× stops playback. The shortcuts:

| Shortcut | Action |
|---|---|
| ⌥⌘P | Play/Pause |
| Space | Play/Pause when you are not typing in the text or a field (press Esc to leave the text) |
| ⌥⌘↩ | Play from the timestamp at the cursor (also in Source) |
| ⌥⌘← / ⌥⌘→ | Back / forward 5 seconds |
| ⌥⌘. / ⌥⌘, | Faster / slower |
| ⌥⌘0 | Normal speed |

Choose the speed in the bar, from 0.75× to 2×; voices keep their pitch.
Wortlaut remembers the speed for the next time.

While the recording plays, the turn you hear is highlighted, and the text
scrolls along. It doesn't scroll while you scroll or type yourself. The
highlight is only on screen and never changes the file. Imported
transcripts without exact times have no highlight.

Wortlaut looks for the recording next to the transcript, under the file
name in `source`. If it is somewhere else, you choose it once; Wortlaut
remembers it on this Mac, not in the file.

A video from a link plays from the audio you kept next to the transcript
(see [Transcribing a video from a link](#transcribing-a-video-from-a-link)).

A pseudonymised version has no playback: it has no `source`, and the
recording would bring the real voices and names back. So you can delete the
original recordings and keep working with the pseudonymised version.

## Pseudonymising

To pass a transcript on without real names, choose **Pseudonymised
version…** from the **…** button at the top of the editor (or **File → Save
Pseudonymised Version…**). If you
turned on **Offer a pseudonymised version** under **More options**, this
opens right after the first save.

- Wortlaut lists every place it found: the people's names (also first or
  last name alone and “Søren's”), names from introductions, your own terms
  and, with the optional **name recognition** model, other people,
  companies and places. Uncheck any place you want to keep.
- People become their role or participant ID (“Moderator”, “P07”); others
  become placeholders such as `[Person A]`, `[Organisation]` or `[Place]`.
  You can change those placeholders and add terms of your own, for example
  `Acme` → `[Company]`. Your terms are kept in the transcript's front matter
  (`pseudonyms:`) for next time.
- Wortlaut saves the **pseudonymised version** as a file of its own
  (`…-pseudonym.md`) and opens it in the editor,
  so you can read it before you pass it on. Your transcript keeps the
  names and stays in the sidebar. The pseudonymised version has no `source` file name, a neutral title if the old
  one had names in it, and `pseudonymized: true`. For a video from a link,
  `source_title` and `source_channel` go as well, and the title becomes
  neutral. It has no playback (see
  [Listening to the recording](#listening-to-the-recording)).
- **The search does not find every name.** Nicknames, misrecognised names
  or details like “my boss in Hamburg” can remain. Read the pseudonymised version
  before you pass it on.

The name recognition model (596 MB) runs on your Mac like everything else.
Download it under **Settings → Components** or straight from the review.

## The transcript file

A plain Markdown file that any text editor, Obsidian or your research tool
can read:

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
    - Wunschliste
  reading_aids:
    uncertain_below: 0.5
    pauses_from: 3
  diarization: sherpa-onnx (pyannote-segmentation-3.0, campplus-voxceleb)
  app: Wortlaut 0.10.0
  created: "2026-12-14T17:30:00+01:00"
---

**Søren Kühn** [00:00:03]
Erzähl mal, wie du normalerweise einkaufst.

**Łucja Wiśniewska** [00:00:11]
Also meistens [Pause 4 s] schaue ich zuerst in die ==Wunschliste==.
```

- The block between `---` lines is YAML front matter with facts about the
  interview (study, participant ID, moderator, recording date, the people
  with their roles and speaking time) and how the transcript was made. The
  keys are always in English. `study`, `participant`, `moderator` and
  `recorded` come from the *Interview* fields; you can change them later in
  the editor.
- Each paragraph starts with the person and the time it begins
  (`hh:mm:ss`). `==word==` marks a word the recognition was unsure about,
  `[Pause 4 s]` a silence, `[laughs]` and the other marks how something was
  said, `<!-- … -->` a work note.

**Every field and notation is described in
[docs/format.md](docs/format.md)**, the transcript format, version 1
(`format: 1`). Within that version Wortlaut only ever adds fields, keeps
fields it does not know, and never renames or removes one, so your
transcripts and your own scripts keep working with later versions.

If the file was changed outside Wortlaut since you saved it, Wortlaut asks
before overwriting it.

## Privacy

- Recordings and transcripts stay on your Mac. Wortlaut has no server, no
  account and no telemetry.
- The app only goes online to download the models: the speech recognition
  models, the segmentation model and the optional name recognition from
  Hugging Face, the voice model from GitHub. Every file is checked against a fixed SHA-256 checksum.
- At launch, it asks GitHub whether there is a new version of Wortlaut
  (`latest.json` of the newest release) and downloads it. Nothing about you or your
  recordings is sent. Turn it off under **Settings → Updates**. Updates are
  signed; Wortlaut installs only what its built-in key accepts.
- For links, it also goes online to download yt-dlp from GitHub (checked
  against the release's checksums) and, through yt-dlp, the audio of the
  video you asked for.
- Only when you send a transcript to Notion or Confluence does it go to
  that service's API, with the token from your keychain. Nothing is sent in the background.
- While you work, the converted audio and an interim copy of the transcript
  are kept in the app's cache. The audio is deleted when you open another
  recording, at the latest on the next start; the interim copy is deleted
  once you save.

## Good to know

**How long does it take?** On an M2 Mac, **Accurate** transcribes 4 minutes
of audio in about 25 seconds, so roughly a tenth of the recording's length.
Speaker separation runs at the same time. **Fast (small)** is about three
times faster but makes more mistakes. Your Mac may be faster or slower.

**Too many or too few people?** Set **Number of people** before you
transcribe. If two detected people are really the same person, give them
the same name: they become one in the transcript.

**Wrong language?** Choose the **Input language** yourself instead of
**Detect automatically**, or remove languages you don't need under
**Settings → Input languages**. If a recording seems to be in a language
that is not on your list, Wortlaut offers to add it. If people speak
different languages, see
[Interviews in more than one language](#interviews-in-more-than-one-language).

**Sentences nobody said?** In silence, the recognition sometimes writes
the credits of the subtitles it learnt from, such as "Untertitel im Auftrag
des ZDF" or "Subtitles by the Amara.org community". Wortlaut leaves these
out and counts them under `removed_phrases`. Endings like "Thank you for
watching" or "Vielen Dank fürs Zuschauen" may be real, so Wortlaut only
marks them as uncertain, and only where the recognition heard no speech;
[reviewing](#reviewing-uncertain-words) takes you there.

**Which languages?** Interviews can be in any language Whisper supports
(about 100). The app itself is in English and German. It follows your
system language and light or dark mode, unless you choose otherwise under
**Settings → Appearance**.

**Where are the models?** In
`~/Library/Application Support/com.martin-gude.wortlaut/models`. You can delete them
in **Settings → Components**.

## Models and licences

| Model | Used for | Size | Licence |
| --- | --- | --- | --- |
| whisper large-v3-turbo | Speech recognition, “Accurate” | 1.6 GB | MIT |
| whisper small | Speech recognition, “Fast” | 488 MB | MIT |
| pyannote-segmentation-3.0 | Speaker separation: when someone speaks | 6 MB | MIT |
| CAM++ VoxCeleb (3D-Speaker) | Speaker separation: who speaks | 30 MB | Apache-2.0 |
| GLiNER multi v2.1 | Name recognition for pseudonymising, optional | 596 MB | Apache-2.0 |
| yt-dlp | Audio from a video link, optional, downloaded when you ask | 36 MB | Unlicense |

Built with [Tauri](https://tauri.app), [Svelte](https://svelte.dev),
[whisper.cpp](https://github.com/ggml-org/whisper.cpp) (via
[whisper-rs](https://codeberg.org/tazz4843/whisper-rs)),
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx),
[ONNX Runtime](https://onnxruntime.ai) (via
[gline-rs](https://github.com/fbilhaut/gline-rs)) and a slim LGPL build
of [FFmpeg](https://ffmpeg.org). All licences are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and in the app under
**Wortlaut → About Wortlaut**.

## Build from source

You need the Xcode Command Line Tools, Rust (stable), Node.js 22 or newer
and `cmake`. Then:

```sh
npm install
scripts/fetch-ffmpeg.sh       # once: builds ffmpeg and ffprobe
scripts/fetch-sherpa-onnx.sh  # once: downloads sherpa-onnx (verified)
scripts/fetch-onnxruntime.sh  # once: downloads ONNX Runtime (verified)
npm run tauri dev             # starts the app
```

`npm run tauri build` creates `Wortlaut.app` and a `.dmg` in
`src-tauri/target/release/bundle/`; details in [docs/build.md](docs/build.md)
(in German). Troubleshooting, tests and the code
structure are in [docs/entwicklung.md](docs/entwicklung.md) (in German).

## Contributing

Please don't, and use it freely anyway: there is no support and pull
requests are not accepted. Why, and what to know when you fork it, is in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
