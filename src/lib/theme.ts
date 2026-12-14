// Light and dark follow the system. The CSS reads `data-theme` on <html>;
// the native window follows the system on its own (title bar, vibrancy).

export type ResolvedTheme = "light" | "dark";

function paint(theme: ResolvedTheme) {
  const root = document.documentElement;
  // Without this, colour transitions (buttons) run during the switch, and in
  // a window in the background they stay half-way for seconds.
  root.dataset.themeSwitching = "";
  root.dataset.theme = theme;
  root.style.colorScheme = theme;
  void getComputedStyle(root).color; // apply the new colours without transitions
  setTimeout(() => delete root.dataset.themeSwitching, 0);
}

/** Applies the system appearance and keeps following it; returns a stop function. */
export function followSystemTheme(): () => void {
  const query = window.matchMedia("(prefers-color-scheme: dark)");
  paint(query.matches ? "dark" : "light");
  const onChange = (e: MediaQueryListEvent) => paint(e.matches ? "dark" : "light");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
