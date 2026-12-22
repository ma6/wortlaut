<script lang="ts">
  // A saved transcript: the text on the left, its details (title, recording,
  // interview, people) in a sidebar on the right (#41). Changes are saved on
  // their own; the .md file stays what counts.
  import { revealItemInDir } from "@tauri-apps/plugin-opener";
  import { invoke, isTauri } from "@tauri-apps/api/core";
  import { LogicalPosition } from "@tauri-apps/api/dpi";
  import { Menu, PredefinedMenuItem } from "@tauri-apps/api/menu";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { EDITOR_VIEWS, setSetting, settings } from "$lib/settings.svelte";
  import { formatPercent } from "$lib/format";
  import { fileName, languageName } from "$lib/import/text";
  import { entryName } from "$lib/models/models";
  import { detectPlatform } from "$lib/platform";
  import { ROLES, type Role } from "$lib/export/people";
  import type { DocumentSession } from "$lib/document/session.svelte";
  import { tick, untrack } from "svelte";
  import MarkdownEditor from "./MarkdownEditor.svelte";
  import SourceEditor from "./SourceEditor.svelte";
  import PlayerBar from "./PlayerBar.svelte";
  import ExportDialog from "./ExportDialog.svelte";
  import SendDialog from "./SendDialog.svelte";
  import { player } from "$lib/playback/player.svelte";
  import { importer } from "$lib/import/importer.svelte";
  import InterviewForm from "./InterviewForm.svelte";
  import NameHint from "./NameHint.svelte";
  import { isPlaceholderName } from "$lib/names/turns";
  import type { NameSuggestion } from "$lib/names/detect";
  import ReviewBar from "./ReviewBar.svelte";
  import RetranscribeDialog from "./RetranscribeDialog.svelte";
  import { batch } from "$lib/import/batch.svelte";
  import ReviewList from "./ReviewList.svelte";
  import { Review, type ReviewAction } from "$lib/review/review.svelte";
  import { announce } from "$lib/announcer.svelte";
  import { parseTimestamp } from "$lib/format";
  import { profileStore } from "$lib/profiles/store.svelte";
  import { profileOf, rememberTarget } from "$lib/profiles/profiles";
  import { parseGlossary } from "$lib/options";
  import { withReplacement } from "$lib/transcribe/replace";
  import { MARKS, markLabel, markText } from "$lib/transcribe/marks";
  import { newPersonName, type Direction } from "$lib/document/assign";
  import { notesIn } from "$lib/document/annotate";
  import NoteDialog from "./NoteDialog.svelte";
  import FindBar from "./FindBar.svelte";
  import { buildQuote } from "$lib/export/quote";
  import ClipDialog from "./ClipDialog.svelte";
  import { clipRange } from "$lib/playback/clip";
  import { pseudonymLabels } from "$lib/pseudonym/review.svelte";
  import { popup, type Entry } from "$lib/contextmenu";
  import { transcriptMenu, type TranscriptCommand } from "$lib/document/menu";

  let { session, onpseudonymise }: { session: DocumentSession; onpseudonymise: () => void } = $props();

  let text: MarkdownEditor | SourceEditor | undefined = $state();
  $effect(() => {
    if (!text) return;
    session.attach(text);
    const target = text;
    untrack(() => review.retarget(target));
  });

  // Reviewing uncertain words (#58). Listening needs the recording.
  const playable = $derived(!session.meta.pseudonymized && player.available);
  const review = new Review((span) => {
    announce(t("review.shown", { index: review.index! + 1, count: review.spans.length, word: span.text }));
    if (settings.reviewAutoPlay && playable && span.time !== null) void player.playFrom(span.time);
  });
  let reviewNote = $state<string | null>(null);
  let noteTimer: ReturnType<typeof setTimeout> | undefined;

  /** A short note above the text, also announced; it goes after a few seconds. */
  function note(text: string): void {
    reviewNote = text;
    announce(text);
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (reviewNote = null), 6000);
  }

  // Another transcript: the review of the last one ends.
  $effect(() => {
    void session;
    return () => review.stop();
  });

  // The profile the transcript was made with (#64); a transcript without one
  // uses the preselected profile. Corrections are remembered there, but
  // never in the fixed "Standard" (#67): then in the preselected profile, or
  // in a new copy of "Standard".
  $effect(() => {
    void profileStore.load();
  });
  const transcriptProfile = $derived(
    profileStore.loaded ? profileOf(session.meta, profileStore.list, profileStore.preferred) : null,
  );
  const rememberIn = $derived(
    profileStore.loaded ? rememberTarget(session.meta, profileStore.list, profileStore.preferred) : null,
  );
  const rememberLabel = $derived(
    rememberIn === null
      ? null
      : rememberIn === "new"
        ? t("review.rememberNew")
        : t("review.remember", { profile: rememberIn.name }),
  );

  async function remember(from: string, to: string): Promise<void> {
    if (!rememberIn) return;
    try {
      const profile = rememberIn === "new" ? await profileStore.ownCopy() : rememberIn;
      await profileStore.update(profile.id, {
        options: {
          glossary: parseGlossary([...profile.options.glossary, to].join("\n")),
          replacements: withReplacement(profile.options.replacements, { from, to }),
        },
      });
      note(t("review.remembered", { from, to, profile: profile.name }));
    } catch {
      note(t("review.rememberFailed"));
    }
  }

  function listen(): void {
    const time = review.current?.time;
    if (playable && time != null) void player.playFrom(time);
  }

  /** Starts or ends the review; with no uncertain words, says so. */
  function toggleReview(): void {
    if (review.active) {
      review.stop();
      return;
    }
    if (!text) return;
    if (!review.start(text, parseTimestamp(session.meta.duration ?? ""))) note(t("review.none"));
  }

  // Transcribing a passage again in another language (#60).
  let retranscribe: RetranscribeDialog | undefined = $state();
  const retranscribable = $derived(!session.meta.pseudonymized && session.transcriptionSettings().timed);

  /** Edit › Transcribe Passage Again… (#60). */
  export function openRetranscribe(): void {
    if (!retranscribable) return note(t("retranscribe.unavailable"));
    const p = importer.phase.name;
    if (batch.running || p === "transcribing" || (importer.phase.name === "transcribed" && importer.phase.relanguage)) {
      return note(t("retranscribe.busy"));
    }
    retranscribe?.open();
  }

  // Rare actions behind "…" (#61): a native menu, so keyboard, VoiceOver and
  // light/dark come from the system. The app menu has all of them too.
  let moreButton: HTMLButtonElement | undefined = $state();

  async function openMore(): Promise<void> {
    if (!isTauri() || !moreButton) return;
    const items = [
      { id: "assign", text: t("assign.open"), action: () => void assignSpeaker() },
      ...(retranscribable ? [{ id: "retranscribe", text: t("retranscribe.open"), action: openRetranscribe }] : []),
      ...(session.meta.pseudonymized ? [] : [{ id: "clip", text: t("clip.open"), action: () => void openClip() }]),
      { id: "pseudonymise", text: t("pseudonym.open"), action: onpseudonymise },
      { id: "send", text: t("send.open"), action: openSend },
      { id: "reveal", text: revealLabel, action: () => void revealItemInDir(session.path) },
    ];
    const menu = await Menu.new({ items });
    const box = moreButton.getBoundingClientRect();
    await menu.popup(new LogicalPosition(box.left, box.bottom + 4));
  }

  /**
   * Edit › Insert Mark… (#71): a native menu at the cursor with the fixed
   * marks, in the language of the interface.
   */
  async function insertMark(point?: { x: number; y: number }): Promise<void> {
    if (!isTauri() || !text) return;
    const editor = text;
    const locale = i18n.locale;
    const items = MARKS.map((mark) => ({
      id: `mark-${mark}`,
      text: markText(mark, locale),
      action: () => editor.insertMark(markLabel(mark, locale)),
    }));
    const menu = await Menu.new({ items });
    const at = point ?? (await editor.caretPoint());
    await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
  }

  /**
   * Edit › Assign Speaker… (#93): a native menu with the people. Without a
   * selection the turn at the cursor changes hands, otherwise the selection.
   */
  async function assignSpeaker(point?: { x: number; y: number }): Promise<void> {
    if (!isTauri() || !text) return;
    const names = session.meta.speakers.map((s) => s.name);
    if (names.length === 0) return note(t("assign.noSpeakers"));
    const current = text.selectedSpeakers();
    if (!current) return note(t("assign.noTurn"));
    const give = (name: string) => {
      const result = session.assign({ name });
      if (typeof result !== "string") announce(t("assign.done", { name }));
      else if (!(current.length === 1 && current[0] === name)) note(t(`assign.${result}`));
    };
    const added = newPersonName(names, (number) => t("transcribe.speakers.person", { number }));
    const menu = await Menu.new({
      items: [
        ...names.map((name, i) => ({
          id: `assign-${i}`,
          text: name.replaceAll("&", "&&"),
          checked: current.length === 1 && current[0] === name,
          action: () => give(name),
        })),
        await PredefinedMenuItem.new({ item: "Separator" }),
        { id: "assign-new", text: t("assign.newPerson"), action: () => give(added) },
      ],
    });
    const at = point ?? (await text.caretPoint());
    await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
  }

  /**
   * Right click in the text (#110). The menu on a speaker's name comes first
   * and has handled the event by then.
   */
  async function onTextMenu(event: MouseEvent): Promise<void> {
    if (event.defaultPrevented || !text) return;
    event.preventDefault();
    const at = { x: event.clientX, y: event.clientY };
    // The web view may select the word under the pointer; the editor learns of it a moment later.
    await new Promise((resolve) => setTimeout(resolve));
    const editor = text;
    editor.placeCaret(at.x, at.y);
    const range = editor.selection();
    const actions: Record<TranscriptCommand, Entry> = {
      cut: "Cut",
      copy: "Copy",
      paste: "Paste",
      quote: { id: "quote", text: t("contextMenu.quote"), action: () => void copyQuote("plain") },
      quotePseudonymised: {
        id: "quote-pseudonymised",
        text: t("contextMenu.quotePseudonymised"),
        action: () => void copyQuote("pseudonymised"),
      },
      playHere: { id: "play-here", text: t("contextMenu.playHere"), action: () => void player.action("here") },
      assign: { id: "assign", text: t("assign.open"), action: () => void assignSpeaker(at) },
      mark: { id: "mark", text: t("contextMenu.insertMark"), action: () => void insertMark(at) },
      note: { id: "note", text: t("contextMenu.addNote"), action: addNote },
      retranscribe: { id: "retranscribe", text: t("retranscribe.open"), action: openRetranscribe },
      clip: { id: "clip", text: t("clip.open"), action: () => void openClip() },
    };
    const commands = transcriptMenu({
      selection: !!range && range.from !== range.to,
      playable,
      pseudonymized: !!session.meta.pseudonymized,
      retranscribable,
    });
    await popup(
      commands.map((c) => (c === null ? null : actions[c])),
      at,
    );
  }

  $effect(() => {
    const el = textSection;
    if (!el) return;
    const handler = (e: MouseEvent) => void onTextMenu(e);
    el.addEventListener("contextmenu", handler);
    return () => el.removeEventListener("contextmenu", handler);
  });

  /** Edit › Assign to Previous / Next Speaker (#94), without a menu. */
  function assignTowards(direction: Direction): void {
    if (!text) return;
    if (session.meta.speakers.length === 0) return note(t("assign.noSpeakers"));
    const result = session.assign({ towards: direction });
    if (typeof result === "string") note(t(`assign.${result}`));
    else announce(t("assign.done", { name: result.name }));
  }

  // Work notes (#72): listed in the details, added and changed in a dialog.
  let body = $state("");
  $effect(() => {
    body = session.currentBody();
  });
  const notes = $derived(notesIn(body));
  let noteDialog: NoteDialog | undefined = $state();
  /** Index of the note being changed; null for a new one. */
  let editingNote: number | null = null;

  function addNote(): void {
    if (!text) return;
    editingNote = null;
    noteDialog?.open();
  }

  function editNote(index: number): void {
    const span = text?.noteSpans()[index];
    if (!span) return;
    editingNote = index;
    noteDialog?.open(span.text);
  }

  function saveNote(value: string | null): void {
    if (!text) return;
    if (editingNote === null) {
      if (value) text.insertNote(value);
      announce(t("notes.added"));
      return;
    }
    const span = text.noteSpans()[editingNote];
    if (!span) return;
    text.setNote(span, value);
    announce(value === null ? t("notes.deleted") : t("notes.saved"));
  }

  /** Jumps to a note from the list. */
  function showNote(index: number): void {
    const span = text?.noteSpans()[index];
    if (!span || !text) return;
    void text.showSpan(span);
    if (!review.active) setTimeout(() => !review.active && void text?.showSpan(null), 1500);
  }

  /** Edit › Insert Mark…, Add Note… Assign Speaker… and to the previous or next one (#71, #72, #93, #94). */
  export function annotate(kind: string): void {
    if (kind === "mark") void insertMark();
    else if (kind === "note") addNote();
    else if (kind === "speaker") void assignSpeaker();
    else if (kind === "speaker-previous") assignTowards("previous");
    else if (kind === "speaker-next") assignTowards("next");
  }

  // Find and replace (#96). While the bar is open, ⌘G and ⇧⌘G move between
  // matches; the menu moves the shortcuts over so it shows the right ones.
  let findOpen = $state(false);
  let findBar: FindBar | undefined = $state();
  $effect(() => {
    const open = findOpen;
    if (isTauri()) void invoke("set_find_open", { open });
  });
  $effect(() => () => {
    if (isTauri()) void invoke("set_find_open", { open: false });
  });

  /** Menu "Edit › Find" (#96). */
  export async function findAction(action: string): Promise<void> {
    if (action === "open" || action === "replace") {
      findOpen = true;
      await tick();
      await findBar?.open(action === "replace");
    } else if (action === "next" || action === "previous") {
      if (!findOpen) return findAction("open");
      findBar?.next(action === "next" ? 1 : -1);
    }
  }

  /**
   * Edit › Copy as Quote (#99): the selection with person, time and study;
   * pseudonymised with the pseudonyms of the pseudonymised version.
   */
  export async function copyQuote(kind: string): Promise<void> {
    const range = text?.selection();
    if (!range || range.from === range.to) return note(t("quote.noSelection"));
    const quote = buildQuote({
      ...range,
      speakers: session.meta.speakers,
      study: session.meta.study,
      participant: session.meta.participant,
      locale: i18n.locale,
      pseudonymise:
        kind === "pseudonymised"
          ? { own: session.ownTerms, suggestions: session.nameSuggestions, labels: pseudonymLabels() }
          : undefined,
    });
    if (!quote) return note(t("quote.noSelection"));
    try {
      await invoke("copy_text", { text: quote });
      announce(t(kind === "pseudonymised" ? "quote.copiedPseudonymised" : "quote.copied"));
    } catch {
      note(t("quote.failed"));
    }
  }

  // Clips (#103): a passage of the recording, never from a pseudonymised version.
  let clipDialog: ClipDialog | undefined = $state();

  /** File › Save Clip… (#103). */
  export async function openClip(): Promise<void> {
    if (session.meta.pseudonymized) return note(t("clip.pseudonymized"));
    const range = text?.selection();
    if (!range || range.from === range.to) return note(t("clip.noSelection"));
    const duration = parseTimestamp(session.meta.duration ?? "");
    const times = clipRange(range.body, range.from, range.to, duration);
    if (!times) return note(t("clip.noTimes"));
    const recording = await player.locate();
    if (!recording) return;
    let hasVideo = false;
    try {
      const [probe, supported] = await Promise.all([
        invoke<{ hasVideo: boolean }>("probe_file", { path: recording }),
        invoke<boolean>("clip_video_supported"),
      ]);
      hasVideo = probe.hasVideo && supported;
    } catch {
      // Without the probe, an audio clip still works.
    }
    clipDialog?.open({ recording, ...times, duration, hasVideo });
  }

  /** Menu "Edit" (#58). */
  export function reviewAction(action: ReviewAction): void {
    if (action === "toggle") return toggleReview();
    if (!review.active) return;
    if (action === "next") review.next();
    else if (action === "previous") review.previous();
    else if (action === "accept") review.accept();
    else if (action === "listen") listen();
  }

  function onBodyChange(md: string): void {
    body = md;
    session.onBodyChange(md);
    review.refresh();
  }

  let exportDialog: ExportDialog | undefined = $state();

  /** File › Export… (#15). */
  export function openExport() {
    exportDialog?.open();
  }

  let sendDialog: SendDialog | undefined = $state();

  /** File › Send To… (#75). */
  export function openSend(): void {
    sendDialog?.open();
  }

  // Playback of the recording (#25): the player follows the open transcript.
  // A pseudonymised copy has none; its recording may be deleted on purpose.
  $effect(() => {
    if (session.meta.pseudonymized) {
      player.setContext(null);
      return;
    }
    player.setContext({
      mdPath: session.path,
      source: session.meta.source,
      cursorTime: () => text?.timestampAtCursor() ?? null,
      extensions: importer.extensions,
    });
    return () => player.setContext(null);
  });

  // Following the recording (#98): the turn playing is highlighted and
  // scrolled into view, but not while you scroll or type yourself. Without
  // exact times (some imported transcripts) nothing is highlighted.
  const followable = $derived(
    player.visible && !session.meta.pseudonymized && session.transcriptionSettings().timed,
  );
  let lastOwnMove = 0;
  let textSection: HTMLElement | undefined = $state();
  $effect(() => {
    const el = textSection;
    if (!el) return;
    const ownMove = () => (lastOwnMove = Date.now());
    const events = ["wheel", "touchmove", "keydown", "mousedown"] as const;
    events.forEach((e) => el.addEventListener(e, ownMove, { passive: true }));
    // Esc leaves the text, so the space bar plays and pauses (#108).
    const leave = (e: KeyboardEvent) => {
      const target = e.target;
      if (e.key !== "Escape" || e.defaultPrevented || !(target instanceof HTMLElement)) return;
      if (target.isContentEditable || target.tagName === "TEXTAREA") target.blur();
    };
    el.addEventListener("keydown", leave);
    return () => {
      events.forEach((e) => el.removeEventListener(e, ownMove));
      el.removeEventListener("keydown", leave);
    };
  });
  $effect(() => {
    const seconds = followable ? player.current : null;
    const target = text;
    if (!target) return;
    untrack(() => void target.highlightTime(seconds, Date.now() - lastOwnMove > 3000));
  });

  // Formatted or source (#42). The view shown follows the setting, but
  // only after the text on screen has been taken over: Milkdown reports
  // changes with a delay, and the next view starts from session.body.
  let view = $state(untrack(() => settings.editorView));
  $effect.pre(() => {
    const next = settings.editorView;
    untrack(() => {
      if (next === view) return;
      const md = text?.current();
      if (md != null) session.onBodyChange(md);
      view = next;
    });
  });

  const platform = detectPlatform();
  const revealLabel = $derived(
    t(`export.reveal.${platform === "windows" || platform === "macos" ? platform : "other"}`),
  );

  const status = $derived(
    session.removed || session.conflict
      ? t("editor.status.paused")
      : session.saveState === "failed"
        ? t("editor.status.failed")
        : session.saveState === "saved"
          ? t("editor.status.saved")
          : t("editor.status.saving"),
  );

  /** For people still called "Person n", unless someone has the name already. */
  function suggestionFor(index: number, name: string): NameSuggestion | undefined {
    if (!isPlaceholderName(name)) return undefined;
    const s = session.nameSuggestions.get(index);
    if (!s || session.meta.speakers.some((p) => p.name === s.name)) return undefined;
    return s;
  }

  function modelName(id: string): string {
    const name = entryName(id, i18n.locale);
    return name.startsWith("models.") ? id : name;
  }
</script>

<article class="doc" class:doc--details={settings.detailsOpen || review.active} aria-labelledby="doc-title">
  <h1 id="doc-title" class="visually-hidden">{session.meta.title || fileName(session.path)}</h1>
  <header class="bar">
    <p class="text-secondary small bar__file">
      <span class="mono selectable">{fileName(session.path)}</span>
      · <span aria-live="polite">{status}</span>
    </p>
    <div class="actions">
      <div class="segmented" role="radiogroup" aria-label={t("editor.view.label")}>
        {#each EDITOR_VIEWS as option (option)}
          <label>
            <input
              type="radio"
              name="editor-view"
              value={option}
              checked={settings.editorView === option}
              onchange={() => setSetting("editorView", option)}
            />
            {t(`editor.view.${option}`)}
          </label>
        {/each}
      </div>
      <button
        class="button toggle"
        class:toggle--on={review.active}
        type="button"
        aria-pressed={review.active}
        title={t("review.startHint")}
        onclick={toggleReview}>{t("review.start")}</button
      >
      <button
        bind:this={moreButton}
        class="button more"
        type="button"
        aria-haspopup="menu"
        aria-label={t("editor.more")}
        title={t("editor.more")}
        onclick={() => void openMore()}>…</button
      >
      <button
        class="button toggle"
        class:toggle--on={settings.detailsOpen}
        type="button"
        aria-expanded={settings.detailsOpen}
        aria-controls="doc-details"
        onclick={() => setSetting("detailsOpen", !settings.detailsOpen)}
      >
        {t("editor.details.toggle")}
      </button>
    </div>
  </header>

  {#if session.conflict || session.removed || session.saveError || reviewNote}
    <div class="notices">
      {#if session.conflict}
        <div class="notice" role="alert">
          <p><strong>{t("editor.conflict.title")}</strong> {t("editor.conflict.text")}</p>
          <div class="actions">
            <button class="button" type="button" onclick={() => session.takeFile()}>{t("editor.conflict.takeFile")}</button>
            <button class="button" type="button" onclick={() => session.keepMine()}>{t("editor.conflict.keepMine")}</button>
          </div>
        </div>
      {/if}

      {#if session.removed}
        <div class="notice" role="alert">
          <p><strong>{t("editor.removed.title")}</strong> {t("editor.removed.text")}</p>
          <div class="actions">
            <button class="button" type="button" onclick={() => session.saveAgain()}>{t("editor.removed.saveAgain")}</button>
            <button class="button" type="button" onclick={() => session.saveAs()}>{t("editor.removed.saveAs")}</button>
          </div>
        </div>
      {/if}

      {#if session.saveError}
        <div class="notice notice--error" role="alert"><p>{session.saveError}</p></div>
      {/if}

      {#if reviewNote}
        <div class="notice notice--info" role="status"><p>{reviewNote}</p></div>
      {/if}
    </div>
  {/if}

  {#if findOpen}
    <FindBar bind:this={findBar} target={text} onclose={() => (findOpen = false)} />
  {/if}

  <div class="body">
    <section class="text" aria-labelledby="doc-text-title" bind:this={textSection}>
      <h2 id="doc-text-title" class="visually-hidden">{t("editor.text")}</h2>
      {#key session}
        <div class="text__page" style:zoom={settings.transcriptZoom}>
          {#if view === "source"}
            <SourceEditor
              bind:this={text}
              markdown={session.currentBody()}
              lang={session.meta.language ?? undefined}
              label={t("editor.text")}
              onchange={onBodyChange}
              onrename={(from, to) => session.renameByName(from, to)}
            />
          {:else}
            <MarkdownEditor
              bind:this={text}
              markdown={session.currentBody()}
              lang={session.meta.language ?? undefined}
              label={t("editor.text")}
              onchange={onBodyChange}
              onrename={(from, to) => session.renameByName(from, to)}
              onplay={session.meta.pseudonymized ? undefined : (seconds) => void player.playFrom(seconds)}
              onnote={editNote}
              onspeakermenu={(at) => void assignSpeaker(at)}
            />
          {/if}
        </div>
      {/key}
    </section>

    {#if review.active}
      <aside class="details" aria-label={t("review.list.title")}>
        <ReviewList {review} />
      </aside>
    {/if}
    <aside
      id="doc-details"
      class="details"
      aria-label={t("editor.details.label")}
      hidden={!settings.detailsOpen || review.active}
    >
      <div class="field">
        <label class="field__label" for="doc-title-input">{t("editor.title")}</label>
        <input
          id="doc-title-input"
          class="title-input"
          type="text"
          autocomplete="off"
          value={session.meta.title}
          onchange={(e) => session.setTitle(e.currentTarget.value)}
        />
      </div>

      <dl class="facts">
        {#if session.meta.source}
          <dt>{t("editor.source")}</dt>
          <dd class="mono selectable">{session.meta.source}</dd>
        {/if}
        {#if session.meta.duration}
          <dt>{t("transcribe.done.duration")}</dt>
          <dd class="mono">{session.meta.duration}</dd>
        {/if}
        {#if session.meta.language}
          <dt>{t("transcribe.done.language")}</dt>
          <dd>{languageName(session.meta.language, i18n.locale)}</dd>
        {/if}
        {#if session.meta.model}
          <dt>{t("transcribe.model")}</dt>
          <dd>{modelName(session.meta.model)}</dd>
        {/if}
      </dl>

      <InterviewForm id="doc-interview" on="change" interview={session.meta} onchange={(c) => session.setInterview(c)} />

      {#if session.meta.speakers.length > 0}
        <section class="people" aria-labelledby="doc-people-title">
          <h2 id="doc-people-title">{t("people.title")}</h2>
          <p class="text-secondary small" id="doc-people-hint">{t("editor.peopleHint")}</p>
          <ul class="people__list">
            {#each session.meta.speakers as speaker, i (i + speaker.name)}
              <li class="person">
                <input
                  type="text"
                  autocomplete="off"
                  spellcheck="false"
                  aria-label={t("people.nameOf", { name: speaker.name })}
                  aria-describedby="doc-people-hint"
                  value={speaker.name}
                  onchange={(e) => {
                    const value = e.currentTarget.value;
                    if (!value.trim()) e.currentTarget.value = speaker.name;
                    session.rename(i, value);
                  }}
                />
                <select
                  aria-label={t("people.roleOf", { name: speaker.name })}
                  value={speaker.role ?? ""}
                  onchange={(e) => session.setRole(i, (e.currentTarget.value || null) as Role | null)}
                >
                  {#each ROLES as role (role)}
                    <option value={role}>{t(`people.roles.${role}`)}</option>
                  {/each}
                  <option value="">{t("people.roles.none")}</option>
                </select>
                {#if speaker.talkShare !== null || speaker.talkTime}
                  <p class="person__share text-secondary small">
                    {t("people.talkShare")}:
                    {speaker.talkShare !== null ? formatPercent(speaker.talkShare, i18n.locale) : ""}
                    {#if speaker.talkTime}<span class="mono">· {speaker.talkTime}</span>{/if}
                  </p>
                {/if}
                {#if suggestionFor(i, speaker.name)}
                  {@const suggestion = suggestionFor(i, speaker.name)!}
                  <NameHint {suggestion} who={speaker.name} ontake={(name) => session.rename(i, name)} />
                {/if}
              </li>
            {/each}
          </ul>
        </section>
      {/if}

      <section class="notes" aria-labelledby="doc-notes-title">
        <h2 id="doc-notes-title">{t("notes.title")}{notes.length > 0 ? ` (${notes.length})` : ""}</h2>
        <p class="text-secondary small">{notes.length > 0 ? t("notes.intro") : t("notes.none")}</p>
        {#if notes.length > 0}
          <ul class="notes__list">
            {#each notes as note, i (i + note.text)}
              <li class="note-item">
                <button class="note-item__text" type="button" title={t("notes.show")} onclick={() => showNote(i)}>
                  {note.text}
                </button>
                <button class="button" type="button" onclick={() => editNote(i)}>{t("notes.edit")}</button>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    </aside>
  </div>

  {#if review.active}
    <ReviewBar
      {review}
      {playable}
      onlisten={listen}
      {rememberLabel}
      onremember={(from, to) => void remember(from, to)}
    />
  {/if}
  <PlayerBar />
  <ExportDialog bind:this={exportDialog} {session} />
  <SendDialog bind:this={sendDialog} {session} {onpseudonymise} />
  <NoteDialog bind:this={noteDialog} onsave={saveNote} />
  <ClipDialog
    bind:this={clipDialog}
    mdPath={session.path}
    onsaved={(path) => note(t("clip.saved", { name: fileName(path) }))}
  />
  <RetranscribeDialog
    bind:this={retranscribe}
    {session}
    target={() => text}
    model={transcriptProfile?.options.model ?? settings.whisperModel}
    replacements={transcriptProfile?.options.replacements ?? []}
  />
</article>

<style>
  /* Bar and notices on top, then text and details side by side, each
     scrolling on its own. Narrow: details above the text, one scroll. */
  .doc {
    container-type: inline-size;
    display: grid;
    grid-template-rows: auto auto auto minmax(0, 1fr) auto auto;
    flex: 1;
    min-height: 0;
  }

  /* Fixed rows: without notices the text would take the notice row, and
     the playback bar the text row, where it gets no height (#25). */
  .doc > .bar {
    grid-row: 1;
  }

  .doc > .notices {
    grid-row: 2;
  }

  .doc > :global(.find) {
    grid-row: 3;
  }

  .doc > .body {
    grid-row: 4;
  }

  .doc > :global(.review) {
    grid-row: 5;
  }

  .doc > :global(.player) {
    grid-row: 6;
  }

  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-4);
    padding: var(--space-2) var(--space-5);
    border-bottom: var(--border-width) solid var(--separator);
  }

  .bar__file {
    min-width: 0;
    margin: 0;
  }

  .notices {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-5) 0;
  }

  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-height: 0;
  }

  .doc--details .body {
    grid-template-columns: minmax(0, 1fr) minmax(16rem, 20rem);
  }

  .text {
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-5) var(--space-6);
  }

  /* Centred in its column, at a readable line length. */
  .text__page {
    max-width: var(--measure);
    margin-inline: auto;
  }

  .details {
    display: grid;
    align-content: start;
    gap: var(--space-5);
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-4);
    background: var(--surface-sunken);
    border-left: var(--border-width) solid var(--separator);
  }

  .details[hidden] {
    display: none;
  }

  @container (max-width: 46rem) {
    .body,
    .doc--details .body {
      grid-template-columns: minmax(0, 1fr);
      overflow-y: auto;
    }

    .details {
      order: -1;
      overflow: visible;
      border-left: 0;
      border-bottom: var(--border-width) solid var(--separator);
    }

    .text {
      overflow: visible;
    }
  }

  .title-input {
    width: 100%;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .small {
    font-size: var(--font-size-sm);
  }

  h2 {
    font-size: var(--font-size-md);
  }

  .notice {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    border: var(--border-width) solid var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 8%, var(--surface));
  }

  .notice--info {
    border-color: var(--separator);
    background: var(--surface-sunken);
  }

  .notice--error {
    border-color: var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .more {
    min-width: 2.25rem;
  }

  .toggle--on {
    background: color-mix(in srgb, var(--accent) 18%, var(--surface-raised));
  }

  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: var(--space-1) var(--space-3);
    margin: 0;
  }

  .facts dt {
    color: var(--text-secondary);
  }

  .facts dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .people {
    display: grid;
    gap: var(--space-2);
  }

  .people__list {
    display: grid;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .person {
    display: grid;
    gap: var(--space-1);
  }

  .person + .person {
    padding-top: var(--space-3);
    border-top: var(--border-width) solid var(--separator);
  }

  .person__share {
    margin: 0;
  }

  .person input,
  .person select {
    width: 100%;
  }

  .notes {
    display: grid;
    gap: var(--space-2);
  }

  .notes h2 {
    margin: 0;
  }

  .notes p {
    margin: 0;
  }

  .notes__list {
    display: grid;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .note-item {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }

  /* The text itself jumps to the note. */
  .note-item__text {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  .note-item__text:hover {
    color: var(--accent-ink);
  }
</style>
