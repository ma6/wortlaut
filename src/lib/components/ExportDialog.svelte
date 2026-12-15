<script lang="ts">
  // Export of the open transcript as SRT, WebVTT or text (#15), next to the
  // .md. Times within a turn are estimated; the dialog says so.
  import { announce } from "$lib/announcer.svelte";
  import type { DocumentSession } from "$lib/document/session.svelte";
  import { parseTimestamp } from "$lib/format";
  import { t } from "$lib/i18n/index.svelte";
  import { EXPORT_FORMATS, type ExportFormat } from "$lib/export/subtitles";
  import { exportedNames, writeExports } from "$lib/export/write";

  let { session }: { session: DocumentSession } = $props();

  let dialog: HTMLDialogElement;
  let chosen = $state<ExportFormat[]>(["srt"]);
  let busy = $state(false);
  let error = $state<string | null>(null);

  export function open() {
    error = null;
    dialog.showModal();
  }

  function toggle(format: ExportFormat, on: boolean) {
    chosen = EXPORT_FORMATS.filter((f) => (f === format ? on : chosen.includes(f)));
  }

  async function run(event: SubmitEvent) {
    event.preventDefault();
    if (chosen.length === 0 || busy) return;
    busy = true;
    error = null;
    try {
      const written = await writeExports(
        {
          mdPath: session.path,
          body: session.currentBody(),
          title: session.meta.title,
          duration: session.meta.duration ? parseTimestamp(session.meta.duration) : null,
        },
        chosen,
        "ask",
      );
      dialog.close();
      if (written.length > 0) announce(t("exportFormats.done", { names: exportedNames(written) }));
    } catch (e) {
      error = t("exportFormats.failed", { detail: e instanceof Error ? e.message : JSON.stringify(e) });
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="export-title" aria-describedby="export-estimated">
  <form onsubmit={run}>
    <h2 id="export-title">{t("exportFormats.title")}</h2>
    <p>{t("exportFormats.intro")}</p>
    <fieldset class="formats">
      <legend class="visually-hidden">{t("exportFormats.title")}</legend>
      {#each EXPORT_FORMATS as format (format)}
        <label>
          <input
            type="checkbox"
            checked={chosen.includes(format)}
            onchange={(e) => toggle(format, e.currentTarget.checked)}
          />
          {t(`exportFormats.${format}`)}
        </label>
      {/each}
    </fieldset>
    <p id="export-estimated" class="text-secondary small">{t("exportFormats.estimated")}</p>
    {#if error}<p role="alert" class="error">{error}</p>{/if}
    <div class="actions">
      <button class="button" type="button" onclick={() => dialog.close()}>{t("exportFormats.cancel")}</button>
      <button class="button button--primary" type="submit" disabled={chosen.length === 0 || busy}>
        {t("exportFormats.export")}
      </button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(28rem, calc(100vw - 2 * var(--space-5)));
    padding: var(--space-5);
    border: var(--border-width) solid var(--separator);
    border-radius: var(--radius-lg);
    background: var(--surface-raised);
    color: var(--text);
  }

  dialog::backdrop {
    background: color-mix(in srgb, black 30%, transparent);
  }

  form {
    display: grid;
    gap: var(--space-3);
  }

  h2 {
    margin: 0;
    font-size: var(--font-size-lg);
  }

  p {
    margin: 0;
  }

  .small {
    font-size: var(--font-size-sm);
  }

  .formats {
    display: grid;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    border: 0;
  }

  .error {
    color: var(--status-error);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
