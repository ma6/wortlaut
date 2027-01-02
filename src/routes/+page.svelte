<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { isTauri, invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { i18n, t } from "$lib/i18n/index.svelte";
  import { announce } from "$lib/announcer.svelte";
  import ImportPanel from "$lib/components/ImportPanel.svelte";
  import SetupPanel from "$lib/components/SetupPanel.svelte";
  import Sidebar from "$lib/components/Sidebar.svelte";
  import TranscriptEditor from "$lib/components/TranscriptEditor.svelte";
  import PseudonymReview from "$lib/components/PseudonymReview.svelte";
  import BatchPanel from "$lib/components/BatchPanel.svelte";
  import TranscriptImport from "$lib/components/TranscriptImport.svelte";
  import { textImport } from "$lib/import/textimport.svelte";
  import { TRANSCRIPT_EXTENSIONS } from "$lib/import/transcripts";
  import { batch } from "$lib/import/batch.svelte";
  import { Review } from "$lib/pseudonym/review.svelte";
  import { importer } from "$lib/import/importer.svelte";
  import { extensionOf, fileName } from "$lib/import/text";
  import { DocumentSession, openErrorMessage, removeRecent } from "$lib/document/session.svelte";
  import { modelStore } from "$lib/models/store.svelte";
  import { settings, settingsMeta, setSetting } from "$lib/settings.svelte";
  import { setupNeeded } from "$lib/setup";
  import { zoomActionForKey, zoomed, type ZoomAction } from "$lib/zoom";
  import { formatPercent } from "$lib/format";
  import { player, type PlaybackAction } from "$lib/playback/player.svelte";
  import { spaceTarget, spaceToggles } from "$lib/playback/keys";
  import type { ReviewAction } from "$lib/review/review.svelte";
  import { UPDATE_FOUND, UPDATE_INSTALL, updater } from "$lib/update/updater.svelte";

  onMount(() => {
    if (!isTauri()) return;
    // The menu item lives in Rust; the window title is translated here.
    const cleanups = [
      listen("menu://open-settings", () => {
        void invoke("open_settings", { title: t("settings.title") });
      }),
      listen("menu://open-about", () => {
        void invoke("open_about", { title: t("about.title") });
      }),
      listen<ZoomAction>("menu://zoom", (event) => zoom(event.payload)),
      listen("menu://open", () => void chooseAny()),
      listen("menu://export", () => {
        if (view === "editor") editor?.openExport();
      }),
      listen("menu://send", () => {
        if (view === "editor") editor?.openSend();
      }),
      listen("menu://close", () => void closeFile()),
      listen<PlaybackAction>("menu://playback", (event) => {
        if (view !== "editor") return;
        if (session?.meta.pseudonymized) announce(t("playback.pseudonymized"));
        else void player.action(event.payload);
      }),
      listen<ReviewAction>("menu://review", (event) => {
        if (view === "editor") editor?.reviewAction(event.payload);
      }),
      listen("menu://clip", () => {
        if (view === "editor") void editor?.openClip();
      }),
      listen<string>("menu://quote", (event) => {
        if (view === "editor") void editor?.copyQuote(event.payload);
      }),
      listen<string>("menu://find", (event) => {
        if (view === "editor") void editor?.findAction(event.payload);
      }),
      listen<string>("menu://annotate", (event) => {
        if (view === "editor") editor?.annotate(event.payload);
      }),
      listen("menu://retranscribe", () => {
        if (view === "editor") editor?.openRetranscribe();
      }),
      listen("menu://details", () => void setSetting("detailsOpen", !settings.detailsOpen)),
      listen("menu://source", () =>
        void setSetting("editorView", settings.editorView === "source" ? "formatted" : "source"),
      ),
      listen("menu://new-recording", () => void newRecording()),
      listen("menu://import-transcript", () => void chooseTranscript()),
      listen("menu://pseudonymise", () => openReview()),
      listen(UPDATE_FOUND, () => void updater.check(true)),
      listen(UPDATE_INSTALL, () => void installFromSettings()),
      modelStore.init(),
      batch.init(),
      listenForOpenedFiles(),
    ];
    return () => cleanups.forEach((c) => void c.then((stop) => stop()));
  });

  /**
   * Files from Finder "Open With", a double click or the Dock icon (#83).
   * Listens first, then takes what arrived before the window was ready.
   */
  async function listenForOpenedFiles(): Promise<() => void> {
    const stop = await listen<string[]>("app://open-files", (event) => void openFromSystem(event.payload));
    const waiting = await invoke<string[]>("take_opened_files");
    if (waiting.length > 0) void openFromSystem(waiting);
    return stop;
  }

  /** As dropping on the window: while an import runs, only a transcript gets through. */
  async function openFromSystem(paths: string[]) {
    const p = importer.phase.name;
    const busy = p === "downloading" || p === "probing" || p === "converting" || p === "transcribing";
    const transcript = paths.length === 1 && extensionOf(paths[0]) === "md";
    if (busy && !transcript) {
      view = "import";
      announce(t("retranscribe.busy"));
      return;
    }
    await openPaths(paths);
  }

  /** "Install" in the settings (#69): question and progress show here. */
  async function installFromSettings(): Promise<void> {
    const win = getCurrentWindow();
    await win.unminimize().catch(() => {});
    await win.show().catch(() => {});
    await win.setFocus().catch(() => {});
    await updater.installRequested();
  }

  // Updates (#56): asked once per launch, not in development. A restart
  // must not lose work: running and unsaved work is asked about first.
  let updateChecked = false;
  $effect(() => {
    if (updateChecked || !isTauri() || !settingsMeta.loaded) return;
    updateChecked = true;
    if (settings.checkForUpdates && !import.meta.env.DEV) void updater.check(true);
  });
  // Switched on or off in the settings, maybe with an update under way.
  const automaticUpdates = $derived(settings.checkForUpdates && settings.installUpdates);
  $effect(() => {
    void automaticUpdates;
    if (settingsMeta.loaded) untrack(() => void updater.automaticChanged());
  });

  updater.busy = () => {
    const p = importer.phase.name;
    if (batch.running || p === "downloading" || p === "converting" || p === "transcribing") return "running";
    if (importer.unsaved || textImport.phase.name === "ready") return "unsaved";
    return null;
  };
  updater.beforeRestart = async () => {
    await session?.flush();
  };

  // The check marks in the View menu follow the settings (#41, #42).
  $effect(() => {
    const checked = settings.detailsOpen;
    if (isTauri() && settingsMeta.loaded) void invoke("set_menu_checked", { id: "details", checked });
  });
  $effect(() => {
    const checked = settings.editorView === "source";
    if (isTauri() && settingsMeta.loaded) void invoke("set_menu_checked", { id: "source", checked });
  });

  // Zoom of the transcript view (#39). The menu and the key handler can both
  // see one keystroke on some layouts; a second action right after is dropped.
  let lastZoom = 0;
  function zoom(action: ZoomAction) {
    const now = Date.now();
    if (now - lastZoom < 80) return;
    lastZoom = now;
    const value = zoomed(settings.transcriptZoom, action);
    void setSetting("transcriptZoom", value);
    announce(t("appearance.zoom.announce", { percent: formatPercent(value, i18n.locale) }));
  }

  function onkeydown(event: KeyboardEvent) {
    // Space plays and pauses outside the text (#108).
    if (view === "editor" && player.available && spaceToggles(event, spaceTarget(document.activeElement, document))) {
      event.preventDefault();
      void player.action("toggle");
      return;
    }
    const action = zoomActionForKey(event);
    if (!action) return;
    event.preventDefault();
    zoom(action);
  }

  // Decided once per start, so the setup does not vanish when a download
  // finishes while the input languages are still being chosen.
  let showSetup = $state<boolean | null>(isTauri() ? null : false);
  $effect(() => {
    if (showSetup !== null || !settingsMeta.loaded) return;
    const needed = setupNeeded(settings.setupDone, modelStore.entries);
    if (needed === null) return;
    showSetup = needed;
    if (!needed && !settings.setupDone) void setSetting("setupDone", true);
  });

  // The import keeps running in the background while a transcript is open.
  let view = $state<"import" | "editor" | "review" | "batch" | "textImport">("import");
  let session = $state<DocumentSession | null>(null);
  /** The review for a pseudonymised copy of the open transcript (#12). */
  let review = $state<Review | null>(null);

  function openReview() {
    if (!session) {
      openError = t("pseudonym.noTranscript");
      announce(openError);
      return;
    }
    openError = null;
    if (review?.session !== session) {
      review?.dispose();
      review = new Review(session);
    } else {
      review.rebuild();
    }
    view = "review";
  }

  function closeReview() {
    review?.dispose();
    review = null;
    view = session ? "editor" : "import";
  }
  let openError = $state<string | null>(null);
  let editor: TranscriptEditor | undefined = $state();

  async function openTranscript(path: string) {
    openError = null;
    if (session?.path === path) {
      view = "editor";
      return;
    }
    let next: DocumentSession;
    try {
      // Write pending edits of the open file before the next one is read.
      await session?.flush();
      next = await DocumentSession.open(path);
    } catch (error) {
      openError = openErrorMessage(error, path);
      announce(openError);
      if ((error as { code?: string })?.code === "notFound") void removeRecent(path);
      return;
    }
    const old = session;
    session = next;
    review?.dispose();
    review = null;
    view = "editor";
    // After the new watch, so closing the old one does not end it.
    if (old && old.path !== next.path) void old.close();
  }

  /** The pseudonymised copy right after saving it (#81), to read it before passing it on. */
  async function openCopy(path: string) {
    const name = path.split(/[\\/]/).pop() ?? path;
    await openTranscript(path);
    announce(session?.path === path ? t("pseudonym.opened", { name }) : t("pseudonym.saved", { name }));
  }

  let closing = false;

  /** Saves and closes the open transcript; false if it has to stay open (#95). */
  async function closeSession(evenIfRemoved = false): Promise<boolean> {
    const old = session;
    if (!old || closing) return false;
    closing = true;
    try {
      // A name or title being edited is taken over when its field loses focus.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      await tick();
      // Save while the editor is still there, then let it go.
      if (!(await old.closeSafely({ evenIfRemoved }))) {
        view = "editor";
        announce(t("editor.notClosed"));
        return false;
      }
      // Another transcript may have been opened meanwhile.
      if (session === old) {
        review?.dispose();
        review = null;
        session = null;
        view = "import";
      }
      return true;
    } finally {
      closing = false;
    }
  }

  /**
   * File › Close, ⌘W (#95): the transcript in view, which also leaves the
   * sidebar, as with its ×. Nothing elsewhere, so a running or unsaved
   * import stays.
   */
  async function closeFile() {
    if (document.querySelector("dialog[open]")) return;
    if (view === "review") return closeReview();
    if (view !== "editor" || !session) return;
    const { path } = session;
    if (!(await closeSession())) return;
    await removeRecent(path);
    announce(t("editor.closed", { name: fileName(path) }));
    await tick();
    document.querySelector<HTMLElement>("#import-start")?.focus();
  }

  /** Takes a transcript off the sidebar (#49); an open one is saved and closed. */
  async function removeFromList(path: string) {
    // Of a deleted file nothing but the entry is left to remove.
    if (session?.path === path && !(await closeSession(true))) return;
    await removeRecent(path);
  }

  /**
   * Recordings go to the import, several to the batch (#16), transcripts to
   * the editor, transcripts from elsewhere to the text import (#18).
   */
  async function openPaths(paths: string[]) {
    const ext = paths.length === 1 ? extensionOf(paths[0]) : "";
    if ((TRANSCRIPT_EXTENSIONS as readonly string[]).includes(ext)) {
      openError = null;
      // A .md is only imported when it is not a Wortlaut transcript.
      if (ext !== "md") view = "textImport";
      const imported = await textImport.openFile(paths[0]);
      if (imported) view = "textImport";
      else await openTranscript(paths[0]);
      return;
    }
    openError = null;
    if (batch.running) {
      // One transcription at a time; the batch stays as it is.
      view = "batch";
      announce(t("batch.busy"));
      return;
    }
    const recordings = paths.filter((path) => extensionOf(path) !== "md");
    if (recordings.length > 1) {
      await batch.setFiles(recordings);
      view = "batch";
      return;
    }
    view = "import";
    if (await importer.confirmDiscard()) await importer.open(recordings.length === 1 ? recordings : paths);
  }

  async function chooseAny() {
    const chosen = await openDialog({
      multiple: true,
      directory: false,
      filters: [{ name: t("open.filterName"), extensions: [...importer.extensions, ...TRANSCRIPT_EXTENSIONS] }],
    });
    if (chosen && chosen.length > 0) await openPaths(chosen);
  }

  /** File → Import Transcript (#18). */
  async function chooseTranscript() {
    const chosen = await openDialog({
      multiple: false,
      directory: false,
      filters: [{ name: t("textImport.filterName"), extensions: [...TRANSCRIPT_EXTENSIONS] }],
    });
    if (typeof chosen === "string") await openPaths([chosen]);
  }

  /** Text pasted on the start page (#18). */
  async function importText(text: string) {
    openError = null;
    view = "textImport";
    await textImport.openText(text);
  }

  async function onImported(path: string, pseudonymize: boolean) {
    await openTranscript(path);
    if (pseudonymize && session?.path === path) openReview();
  }

  async function newRecording() {
    openError = null;
    if (batch.running) {
      view = "batch";
      announce(t("batch.busy"));
      return;
    }
    // The start page offers a file, several files or a link (#52).
    const p = importer.phase;
    if (p.name === "error" || p.name === "linkError" || (p.name === "transcribed" && !importer.unsaved)) {
      importer.reset();
    }
    view = "import";
    await tick();
    document.querySelector<HTMLElement>("#import-start")?.focus();
  }

  async function onSaved(path: string) {
    const p = importer.phase;
    const offerCopy = p.name === "transcribed" && p.choices.pseudonymize;
    importer.reset();
    await openTranscript(path);
    if (offerCopy && session?.path === path) openReview();
  }
</script>

<svelte:window {onkeydown} />

<div class="app">
  <Sidebar
    active={view === "editor" || view === "review" ? (session?.path ?? null) : null}
    onopen={(path) => void openTranscript(path)}
    onnew={() => void newRecording()}
    onremove={removeFromList}
    {view}
    onimport={() => {
      openError = null;
      view = "import";
    }}
    onbatch={() => {
      openError = null;
      view = "batch";
    }}
  />

  <main class="content">
    <div class="titlebar" data-tauri-drag-region></div>
    {#if openError}
      <div class="open-error" role="alert">
        <p>{openError}</p>
        <button class="button" type="button" onclick={() => (openError = null)}>{t("open.dismiss")}</button>
      </div>
    {/if}
    {#if showSetup}
      <div class="scroll"><SetupPanel onfinish={() => (showSetup = false)} /></div>
    {:else if showSetup === false}
      <div class="pane" class:pane--hidden={view !== "import"}>
        <ImportPanel
          onopen={(paths) => void openPaths(paths)}
          onsaved={(path) => void onSaved(path)}
          onpaste={(text) => void importText(text)}
        />
      </div>
      {#if view === "textImport"}
        <div class="pane">
          <TranscriptImport
            onsaved={(path, pseudonymize) => void onImported(path, pseudonymize)}
            oncancel={() => {
              textImport.reset();
              view = "import";
            }}
          />
        </div>
      {/if}
      {#if session}
        <!-- Hidden, not removed, so the text keeps its state and undo history. -->
        <div class="pane" class:pane--hidden={view !== "editor"}>
          {#key session}
            <TranscriptEditor bind:this={editor} {session} onpseudonymise={openReview} />
          {/key}
        </div>
      {/if}
      {#if view === "batch"}
        <div class="pane">
          <BatchPanel
            onopen={(path) => void openTranscript(path)}
            onclose={() => {
              batch.clear();
              view = "import";
            }}
          />
        </div>
      {/if}
      {#if review && view === "review"}
        <div class="scroll">
          <PseudonymReview {review} onclose={closeReview} onsaved={(path) => void openCopy(path)} />
        </div>
      {/if}
    {/if}
  </main>
</div>

<style>
  .app {
    display: grid;
    grid-template-columns: var(--sidebar-width) 1fr;
    height: 100vh;
    overflow: hidden;
  }

  .titlebar {
    height: var(--titlebar-height);
    flex: none;
  }

  .pane {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 0;
  }

  .pane--hidden {
    display: none;
  }

  .open-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin: 0 var(--space-6);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-lg);
    border: var(--border-width) solid var(--status-error);
    background: color-mix(in srgb, var(--status-error) 8%, var(--surface));
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .content {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    min-width: 0;
    /* A grid item grows with its content unless told otherwise; then nothing scrolls. */
    min-height: 0;
  }
</style>
