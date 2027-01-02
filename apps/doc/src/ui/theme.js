// Dark (the default) or white background. The choice is kept in this
// browser's localStorage and applied to <html data-theme>, which the
// stylesheet's :root[data-theme="light"] block reads. index.html applies it
// before the page paints so a white-background user never sees a dark flash.
const KEY = "twdocs.theme";

export function getTheme() {
  try { return localStorage.getItem(KEY) === "light" ? "light" : "dark"; } catch { return "dark"; }
}

export function applyTheme(t = getTheme()) {
  const el = document.documentElement;
  if (t === "light") el.dataset.theme = "light"; else delete el.dataset.theme;
}

export function setTheme(t) {
  try { if (t === "light") localStorage.setItem(KEY, "light"); else localStorage.removeItem(KEY); } catch {}
  applyTheme(t);
}
