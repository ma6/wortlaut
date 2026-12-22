// Context menus (#110): native menus, so keyboard, VoiceOver and light/dark
// come from the system. Where the app has none, the web view's own menu
// ("Reload" and the like) stays away; text fields keep theirs.
import { isTauri } from "@tauri-apps/api/core";
import { LogicalPosition } from "@tauri-apps/api/dpi";
import { Menu, PredefinedMenuItem } from "@tauri-apps/api/menu";
import { t } from "$lib/i18n/index.svelte";
import { detectPlatform } from "$lib/platform";

/** "Show in Finder" and its counterparts on Windows and Linux. */
export function revealLabel(): string {
  const p = detectPlatform();
  return t(`export.reveal.${p === "windows" || p === "macos" ? p : "other"}`);
}

/** One entry; `null` is a separator. Separators at the ends or twice in a row drop out. */
export type Entry = { id: string; text: string; enabled?: boolean; checked?: boolean; action: () => void } | Edit | null;

/** Cut, copy and paste go to the web view, so its undo history stays intact. */
export type Edit = "Cut" | "Copy" | "Paste";

/** Drops separators at the ends and twice in a row. */
export function tidy<T>(entries: (T | null)[]): (T | null)[] {
  const out: (T | null)[] = [];
  for (const entry of entries) {
    if (entry === null && (out.length === 0 || out[out.length - 1] === null)) continue;
    out.push(entry);
  }
  while (out.length > 0 && out[out.length - 1] === null) out.pop();
  return out;
}

const EDIT_TEXT: Record<Edit, string> = { Cut: "contextMenu.cut", Copy: "contextMenu.copy", Paste: "contextMenu.paste" };

/** Opens a native menu at a point in the window (CSS pixels, as in mouse events). */
export async function popup(entries: Entry[], at?: { x: number; y: number }): Promise<void> {
  if (!isTauri()) return;
  const items = await Promise.all(
    tidy(entries).map((entry) =>
      entry === null
        ? PredefinedMenuItem.new({ item: "Separator" })
        : typeof entry === "string"
          ? PredefinedMenuItem.new({ item: entry, text: t(EDIT_TEXT[entry]) })
          : Promise.resolve({ ...entry, text: entry.text.replaceAll("&", "&&") }),
    ),
  );
  if (items.length === 0) return;
  const menu = await Menu.new({ items });
  await menu.popup(at ? new LogicalPosition(at.x, at.y) : undefined);
}

function inTextField(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, [contenteditable='true']") !== null;
}

/**
 * Everywhere the app has no menu of its own: none at all, or just "Copy" when
 * text is selected. Text fields keep the system's menu (spelling, Look Up).
 * The development build keeps the web view's menu for "Inspect Element".
 */
export function installFallback(): () => void {
  if (import.meta.env.DEV) return () => {};
  const onContextMenu = (event: MouseEvent) => {
    if (event.defaultPrevented || inTextField(event.target)) return;
    event.preventDefault();
    if (window.getSelection()?.toString()) void popup(["Copy"], { x: event.clientX, y: event.clientY });
  };
  window.addEventListener("contextmenu", onContextMenu);
  return () => window.removeEventListener("contextmenu", onContextMenu);
}
