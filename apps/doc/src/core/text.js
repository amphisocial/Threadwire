// Small text helpers shared by search, AI and the document API.
// Pure functions, no browser or Node APIs, so the same file runs on both sides.

const STOP = new Set(
  ("a an and are as at be been but by can could did do does for from had has have he her his how i if in into is it its " +
    "me my no not of on or our she so than that the their them then there these they this those to too us was we were " +
    "what when where which who whom why will with would you your shall may also any all each per via upon after before " +
    "under over between about above below such other only own same just more most some very need needs tell show find please know want get").split(" ")
);

export function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

// Light stemming so "invoices" finds "invoice" and "approved" finds "approve".
export function stem(w) {
  if (w.length <= 4) return w;
  for (const suf of ["ations", "ation", "ings", "ing", "ies", "ied", "ers", "er", "ed", "es", "s"]) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) {
      if (suf === "ies" || suf === "ied") return w.slice(0, -3) + "y";
      return w.slice(0, -suf.length);
    }
  }
  return w;
}

export function tokenize(s, { keepStop = false } = {}) {
  const out = [];
  const words = normalize(s).match(/[a-z0-9][a-z0-9\-_.]*[a-z0-9]|[a-z0-9]/g) || [];
  for (const w of words) {
    if (!keepStop && STOP.has(w)) continue;
    out.push(stem(w));
  }
  return out;
}

export function sentences(text) {
  const parts = [];
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  // Join wrapped prose lines; keep headings, list items, table rows and
  // "Key: value" lines as their own sentences.
  const blocks = [];
  let cur = "";
  const standalone = (l) => /^\s*(#|[-*•]|\d+[.)]\s|\||[A-Za-z][\w ./]{0,30}:\s)/.test(l);
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) { if (cur) blocks.push(cur); cur = ""; continue; }
    if (standalone(l)) { if (cur) blocks.push(cur); blocks.push(l); cur = ""; continue; }
    cur = cur ? cur + " " + l : l;
  }
  if (cur) blocks.push(cur);
  for (const b0 of blocks) {
    const b = b0.replace(/^#+\s*/, "").replace(/^\|\s*|\s*\|$/g, "").replace(/\s*\|\s*/g, " | ").replace(/[ \t]+/g, " ").trim();
    if (!b || /^[-| :]+$/.test(b)) continue;
    for (const piece of b.split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)) {
      const t = piece.trim();
      if (t.length > 2) parts.push(t);
    }
  }
  return parts;
}

export function snippet(text, terms, len = 220) {
  const t = String(text || "").replace(/\s+/g, " ");
  if (!t) return "";
  const low = normalize(t);
  let best = 0;
  for (const term of terms) {
    const i = low.indexOf(term);
    if (i >= 0) { best = Math.max(0, i - 60); break; }
  }
  const s = t.slice(best, best + len);
  return (best > 0 ? "…" : "") + s + (best + len < t.length ? "…" : "");
}

export function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
