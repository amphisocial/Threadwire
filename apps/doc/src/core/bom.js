// Reads a bill of materials from a CSV or tab-separated file's text and
// compares two of them part by part, so a new customer revision shows which
// parts were added, removed or changed rather than a line-by-line diff.

function splitLine(line, sep) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

const PART = /^(part|part ?(no|#|number|num)|p\/?n|item ?(no|number)|component|material|sku)$/i;
const QTY = /^(qty|quantity|qty ?per|count|amount)$/i;
const DESC = /^(desc|description|name)$/i;
const FIND = /^(find|find ?(no|number)|item|line|pos|position|ref|reference)$/i;

// Returns { parts: Map(partNumber -> {qty, desc, row}), headers } or null when
// the text doesn't look like a BOM with a part number column.
export function parseBom(text) {
  if (!text || typeof text !== "string") return null;
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const sep = (lines[0].match(/\t/g) || []).length > (lines[0].match(/,/g) || []).length ? "\t" : lines[0].includes(";") && !lines[0].includes(",") ? ";" : ",";
  const headers = splitLine(lines[0], sep);
  const pi = headers.findIndex((h) => PART.test(h));
  if (pi < 0) return null;
  const qi = headers.findIndex((h) => QTY.test(h));
  const di = headers.findIndex((h) => DESC.test(h));
  const fi = headers.findIndex((h, i) => i !== pi && FIND.test(h));
  const parts = new Map();
  for (const line of lines.slice(1)) {
    const c = splitLine(line, sep);
    const pn = (c[pi] || "").trim();
    if (!pn) continue;
    const qty = qi >= 0 ? Number(String(c[qi] || "").replace(/[^0-9.\-]/g, "")) || 0 : 1;
    const prev = parts.get(pn);
    if (prev) prev.qty += qty; // the same part on two lines counts once, with both quantities
    else parts.set(pn, { qty, desc: di >= 0 ? c[di] || "" : "", find: fi >= 0 ? c[fi] || "" : "" });
  }
  return parts.size ? { parts, headers } : null;
}

// Compares two BOMs. Returns null unless both parse.
export function bomDiff(oldText, newText) {
  const a = parseBom(oldText);
  const b = parseBom(newText);
  if (!a || !b) return null;
  const added = [];
  const removed = [];
  const changed = [];
  let same = 0;
  for (const [pn, x] of b.parts) {
    const y = a.parts.get(pn);
    if (!y) added.push({ pn, qty: x.qty, desc: x.desc });
    else if (y.qty !== x.qty || (x.desc && y.desc && x.desc !== y.desc)) changed.push({ pn, from: y.qty, to: x.qty, desc: x.desc || y.desc, descFrom: y.desc !== x.desc ? y.desc : null });
    else same++;
  }
  for (const [pn, y] of a.parts) if (!b.parts.has(pn)) removed.push({ pn, qty: y.qty, desc: y.desc });
  return { added, removed, changed, same };
}
