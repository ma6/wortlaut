// Runs before the first paint (loaded blocking from app.html).
// Mirrors the logic in src/lib/theme.ts and src/lib/platform.ts, but must stay
// dependency-free and synchronous.
(function () {
  var root = document.documentElement;
  var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";

  var ua = navigator.userAgent;
  root.dataset.platform = /Mac/.test(ua) ? "macos" : /Windows/.test(ua) ? "windows" : /Linux/.test(ua) ? "linux" : "other";

  try {
    var resolved = localStorage.getItem("systemLocale") || navigator.language;
    root.lang = /^de/i.test(resolved) ? "de" : "en";
  } catch (e) {}
})();
