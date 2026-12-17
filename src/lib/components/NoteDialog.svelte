<script lang="ts">
  // A work note (#72): add one at the cursor, or change or delete one.
  import { t } from "$lib/i18n/index.svelte";

  interface Props {
    /** Text of the note; null when deleting. */
    onsave: (text: string | null) => void;
  }

  let { onsave }: Props = $props();

  let dialog: HTMLDialogElement;
  let field: HTMLTextAreaElement | undefined = $state();
  let value = $state("");
  let editing = $state(false);

  /** Opens empty for a new note, or with the text of one to change. */
  export function open(text: string | null = null): void {
    editing = text !== null;
    value = text ?? "";
    dialog.showModal();
    queueMicrotask(() => field?.select());
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (!value.trim()) return;
    dialog.close();
    onsave(value);
  }

  function remove(): void {
    dialog.close();
    onsave(null);
  }
</script>

<dialog bind:this={dialog} aria-labelledby="note-title">
  <form onsubmit={save}>
    <h2 id="note-title">{editing ? t("notes.edit") : t("notes.add")}</h2>
    <div class="field">
      <label class="field__label" for="note-text">{t("notes.label")}</label>
      <textarea
        id="note-text"
        rows="3"
        bind:this={field}
        bind:value
        onkeydown={(e) => {
          // Return saves, as notes are one line; Shift+Return is not needed.
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
      ></textarea>
    </div>
    <div class="actions">
      {#if editing}
        <button class="button delete" type="button" onclick={remove}>{t("notes.delete")}</button>
      {/if}
      <button class="button" type="button" onclick={() => dialog.close()}>{t("notes.cancel")}</button>
      <button class="button button--primary" type="submit" disabled={!value.trim()}>{t("notes.save")}</button>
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

  textarea {
    width: 100%;
    resize: vertical;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  .delete {
    margin-right: auto;
  }
</style>
