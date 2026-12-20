// Reads the words out of a file in the browser, so search, summaries and
// metadata suggestions work on what the document says. Handles plain text,
// Markdown, CSV, HTML, email (.eml), Word (.docx), Excel (.xlsx),
// PowerPoint (.pptx) and most text-based PDFs, with no extra libraries:
// Office files are zip archives, which the browser can unpack itself.

export async function sha256Hex(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|log|yaml|yml|ini|eml|rtf|js|py|sql)$/i;

export function guessMime(name, type) {
  if (type) return type;
  const ext = (name.split(".").pop() || "").toLowerCase();
  return (
    {
      pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv", html: "text/html", htm: "text/html", json: "application/json",
      eml: "message/rfc822", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml",
      docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }[ext] || "application/octet-stream"
  );
}

export async function extractText(name, buf) {
  try {
    const ext = (name.split(".").pop() || "").toLowerCase();
    if (TEXT_EXT.test(name)) {
      let t = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      if (/^html?$/.test(ext)) t = htmlToText(t);
      if (ext === "rtf") t = t.replace(/\\[a-z]+-?\d* ?|[{}]/g, " ");
      if (ext === "eml") t = emlToText(t);
      return clamp(t);
    }
    if (ext === "docx") return clamp(await officeText(buf, (n) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(n), "w:p"));
    if (ext === "pptx") return clamp(await officeText(buf, (n) => /^ppt\/slides\/slide\d+\.xml$/.test(n), "a:p"));
    if (ext === "xlsx") return clamp(await xlsxText(buf));
    if (ext === "pdf") return clamp(await pdfText(buf));
  } catch {
    /* unreadable files are still stored; they just aren't searchable by content */
  }
  return "";
}

const clamp = (t) => String(t || "").replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 400000);

export function htmlToText(h) {
  return h
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function emlToText(raw) {
  const [head, ...rest] = raw.replace(/\r/g, "").split("\n\n");
  const pick = (k) => (head.match(new RegExp("^" + k + ":\\s*(.+)$", "im")) || [])[1] || "";
  let body = rest.join("\n\n");
  const plain = body.match(/Content-Type:\s*text\/plain[^\n]*\n(?:[^\n]+\n)*\n([\s\S]*?)(?:\n--|$)/i);
  if (plain) body = plain[1];
  else if (/<html/i.test(body)) body = htmlToText(body);
  body = body.replace(/=\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return `From: ${pick("From")}\nTo: ${pick("To")}\nDate: ${pick("Date")}\nSubject: ${pick("Subject")}\n\n${body}`;
}

// ---- zip ------------------------------------------------------------------

async function inflateRaw(bytes) {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function unzip(buf, want) {
  const u8 = new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("not a zip");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name)) continue;
    const lnameLen = dv.getUint16(local + 26, true);
    const lextraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lnameLen + lextraLen;
    const data = u8.subarray(start, start + csize);
    out[name] = method === 0 ? data : method === 8 ? await inflateRaw(data) : new Uint8Array();
  }
  return out;
}

async function officeText(buf, want, para) {
  const files = await unzip(buf, want);
  const dec = new TextDecoder();
  const names = Object.keys(files).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const parts = [];
  for (const n of names) {
    const xml = dec.decode(files[n]);
    const paras = xml.split(new RegExp(`</${para}>`));
    for (const pp of paras) {
      const t = (pp.match(/<(?:w|a):t[^>]*>([^<]*)<\/(?:w|a):t>/g) || []).map((x) => x.replace(/<[^>]+>/g, "")).join("");
      if (t.trim()) parts.push(decodeXml(t));
    }
    parts.push("");
  }
  return parts.join("\n");
}

async function xlsxText(buf) {
  const files = await unzip(buf, (n) => n === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const dec = new TextDecoder();
  const shared = files["xl/sharedStrings.xml"] ? (dec.decode(files["xl/sharedStrings.xml"]).match(/<si>[\s\S]*?<\/si>/g) || []).map((si) => decodeXml((si.match(/<t[^>]*>([^<]*)<\/t>/g) || []).map((x) => x.replace(/<[^>]+>/g, "")).join(""))) : [];
  const rows = [];
  for (const n of Object.keys(files).filter((x) => x.includes("worksheets")).sort()) {
    const xml = dec.decode(files[n]);
    for (const row of xml.match(/<row[\s\S]*?<\/row>/g) || []) {
      const cells = [];
      for (const c of row.match(/<c [^>]*>[\s\S]*?<\/c>|<c [^>]*\/>/g) || []) {
        const v = (c.match(/<v>([^<]*)<\/v>/) || [])[1];
        const inline = (c.match(/<t[^>]*>([^<]*)<\/t>/) || [])[1];
        if (/t="s"/.test(c) && v !== undefined) cells.push(shared[+v] || "");
        else if (inline !== undefined) cells.push(decodeXml(inline));
        else if (v !== undefined) cells.push(v);
      }
      if (cells.length) rows.push(cells.join("\t"));
    }
  }
  return rows.join("\n");
}

const decodeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// ---- pdf ------------------------------------------------------------------
// Reads text drawn with Tj/TJ in Flate or uncompressed content streams. Good
// enough for PDFs saved from Word, Docs and most accounting tools; scanned
// PDFs have no text to read (OCR is listed as a next step).

async function inflate(bytes) {
  const ds = new DecompressionStream("deflate");
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function pdfText(buf) {
  const u8 = new Uint8Array(buf);
  const latin = new TextDecoder("latin1");
  const src = latin.decode(u8);
  const out = [];
  const re = /<<([\s\S]*?)>>\s*stream\r?\n/g;
  let m;
  let guard = 0;
  while ((m = re.exec(src)) && guard++ < 4000) {
    const dict = m[1];
    const start = m.index + m[0].length;
    const end = src.indexOf("endstream", start);
    if (end < 0) break;
    if (/\/(Image|XObject|FontFile|Metadata)/.test(dict) && !/\/Contents/.test(dict)) { re.lastIndex = end; continue; }
    let bytes = u8.subarray(start, end);
    try {
      if (/\/FlateDecode/.test(dict)) bytes = await inflate(bytes);
      else if (/\/Filter/.test(dict)) { re.lastIndex = end; continue; }
    } catch { re.lastIndex = end; continue; }
    const content = latin.decode(bytes);
    if (!/(Tj|TJ|')\s/.test(content)) { re.lastIndex = end; continue; }
    out.push(pdfContentText(content));
    re.lastIndex = end;
  }
  return out.join("\n");
}

function pdfContentText(c) {
  const lines = [];
  let line = "";
  const tokens = c.match(/\((?:\\.|[^\\)])*\)\s*Tj|\[(?:\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]*>|[^\]])*\]\s*TJ|T\*|Td|TD|Tm|ET|\((?:\\.|[^\\)])*\)\s*'/g) || [];
  for (const t of tokens) {
    if (/^(T\*|ET|Td|TD|Tm)$/.test(t)) {
      if (t === "Td" || t === "TD") { if (line && !line.endsWith(" ")) line += " "; continue; }
      if (line.trim()) lines.push(line.trim());
      line = "";
      continue;
    }
    if (t.endsWith("TJ")) {
      for (const part of t.match(/\((?:\\.|[^\\)])*\)|-?\d+(?:\.\d+)?/g) || []) {
        if (part.startsWith("(")) line += pdfString(part);
        else if (Number(part) < -200) line += " ";
      }
    } else {
      const str = t.match(/\((?:\\.|[^\\)])*\)/);
      if (str) line += pdfString(str[0]);
      if (t.endsWith("'")) { lines.push(line.trim()); line = ""; }
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines.join("\n");
}

function pdfString(s) {
  return s
    .slice(1, -1)
    .replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_, e) => ({ n: "\n", r: "", t: " ", b: "", f: "", "(": "(", ")": ")", "\\": "\\" }[e] ?? String.fromCharCode(parseInt(e, 8))));
}

export async function readFile(file) {
  const buf = await file.arrayBuffer();
  const sha = await sha256Hex(buf);
  const mime = guessMime(file.name, file.type);
  const text = await extractText(file.name, buf);
  return { name: file.name, size: file.size, mime, sha, text, buf };
}
