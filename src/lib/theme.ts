// Light/dark handling. The CSS reads `data-theme` on <html>; the native window
// theme is set as well, so the title bar and the sidebar vibrancy match.

import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Appearance } from "./settings.svelte";

export type ResolvedTheme = "light" | "dark";

export function resolveTheme(appearance: Appearance, systemDark: boolean): ResolvedTheme {
  if (appearance === "system") return systemDark ? "dark" : "light";
  return appearance;
}

const darkQuery = () => window.matchMedia("(prefers-color-scheme: dark)");

function paint(theme: ResolvedTheme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
}

let stopListening: (() => void) | null = null;

/** Applies the appearance and keeps following the system while it is "system". */
export async function applyAppearance(appearance: Appearance): Promise<void> {
  stopListening?.();
  stopListening = null;

  if (isTauri()) {
    // null = follow the system. Must run before reading the media query,
    // because a forced window theme also changes prefers-color-scheme.
    await getCurrentWindow().setTheme(appearance === "system" ? null : appearance);
  }

  const query = darkQuery();
  paint(resolveTheme(appearance, query.matches));

  if (appearance === "system") {
    const onChange = (e: MediaQueryListEvent) => paint(resolveTheme("system", e.matches));
    query.addEventListener("change", onChange);
    stopListening = () => query.removeEventListener("change", onChange);
  }
}
