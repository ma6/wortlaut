// Runs before the first paint (loaded blocking from app.html).
// Mirrors the logic in src/lib/theme.ts and src/lib/platform.ts, but must stay
// dependency-free and synchronous.
(function () {
  var root = document.documentElement;
  var appearance = "system";
  try {
    appearance = localStorage.getItem("appearance") || "system";
  } catch (e) {}
  var dark =
    appearance === "dark" ||
    (appearance === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.theme = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";

  var ua = navigator.userAgent;
  root.dataset.platform = /Mac/.test(ua) ? "macos" : /Windows/.test(ua) ? "windows" : /Linux/.test(ua) ? "linux" : "other";

  try {
    var lang = localStorage.getItem("uiLanguage");
    var resolved = lang && lang !== "system" ? lang : localStorage.getItem("systemLocale") || navigator.language;
    root.lang = /^de/i.test(resolved) ? "de" : "en";
  } catch (e) {}
})();
