#!/usr/bin/env node
/*
 * Threadwire Docs API: a small, zero-dependency Node server for the document
 * vault behind doc.threadwire.ai.
 *
 *  - Listens on 127.0.0.1:${PORT:-8004}. nginx sends /api/doc/ here.
 *  - Sign-in is the normal Threadwire account: each request's cookie is passed
 *    to the existing API (/api/me on 127.0.0.1:8000) to find out who it is.
 *  - Each company gets its own vault, kept as files under ${DOC_DATA_DIR}
 *    (default: ~/threadwire-doc-data), outside the deployed app folder so a
 *    redeploy never touches it:
 *        <DOC_DATA_DIR>/<org id>/vault.json      metadata, versions, audit log
 *        <DOC_DATA_DIR>/<org id>/files/<sha256>  file contents, stored once
 *  - The vault rules are the same code the browser runs (../src/core), so
 *    permissions, workflows and signatures are enforced here, not trusted
 *    from the browser.
 *  - Questions to "Ask your documents" are answered with passages this server
 *    picks from documents the person may read, then worded by the existing
 *    /api/ai/chat endpoint. If that isn't available, the passages are quoted.
 */
"use strict";

const http = require("http");
const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 8004);
const HOST = process.env.HOST || "127.0.0.1";
const DATA = path.resolve(process.env.DOC_DATA_DIR || path.join(os.homedir(), "threadwire-doc-data"));
const AUTH = (process.env.TW_API_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const MAX_FILE = Number(process.env.DOC_MAX_FILE_MB || 50) * 1024 * 1024;
const MAX_JSON = 24 * 1024 * 1024;
const ADMIN_ROLES = new Set(["org_admin", "superadmin", "admin", "owner"]);

let core; // ES modules shared with the browser, loaded at start
const vaults = new Map(); // orgId -> { state, chain }
const authCache = new Map(); // cookie -> { at, ident, status, detail }

function log(...a) { console.log(new Date().toISOString(), ...a); }

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------
const safeOrg = (id) => String(id || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64);
const orgDir = (org) => path.join(DATA, org);
const blobPath = (org, sha) => path.join(orgDir(org), "files", sha);

async function loadVault(org, name) {
  if (vaults.has(org)) return vaults.get(org);
  const file = path.join(orgDir(org), "vault.json");
  let state;
  try {
    state = JSON.parse(await fsp.readFile(file, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    state = core.vault.emptyVault(name || "Company vault");
    await fsp.mkdir(path.join(orgDir(org), "files"), { recursive: true, mode: 0o700 });
    await writeJson(file, state);
    log("created vault for org", org);
  }
  const v = { org, state, chain: Promise.resolve() };
  vaults.set(org, v);
  return v;
}

async function writeJson(file, obj) {
  const tmp = file + "." + process.pid + "." + crypto.randomBytes(4).toString("hex") + ".tmp";
  await fsp.writeFile(tmp, JSON.stringify(obj), { mode: 0o600 });
  await fsp.rename(tmp, file);
}

// Run changes to one vault one at a time, and save after each.
function withVault(v, fn) {
  const run = v.chain.then(async () => {
    const out = await fn(v.state);
    await writeJson(path.join(orgDir(v.org), "vault.json"), v.state);
    return out;
  });
  v.chain = run.catch(() => {});
  return run;
}

async function loadAllVaults() {
  await fsp.mkdir(DATA, { recursive: true, mode: 0o700 });
  for (const d of await fsp.readdir(DATA, { withFileTypes: true })) {
    if (d.isDirectory() && safeOrg(d.name) === d.name) {
      try { await loadVault(d.name); } catch (e) { log("could not load vault", d.name, e.message); }
    }
  }
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
const SEC = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Cache-Control": "no-store",
};

function send(res, status, body, headers = {}) {
  if (body === undefined || body === null) {
    res.writeHead(status, { ...SEC, ...headers });
    return res.end();
  }
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, { ...SEC, "Content-Type": "application/json; charset=utf-8", "Content-Length": data.length, ...headers });
  res.end(data);
}
const fail = (res, status, detail) => send(res, status, { detail });

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > limit) { reject(Object.assign(new Error("That's too big."), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readJson(req) {
  const ct = req.headers["content-type"] || "";
  // A JSON content type can't be sent cross-site without a CORS preflight,
  // which this server never answers, so it doubles as a CSRF check.
  if (!ct.includes("application/json")) throw Object.assign(new Error("Send JSON."), { status: 415 });
  const buf = await readBody(req, MAX_JSON);
  try { return JSON.parse(buf.toString("utf8") || "{}"); } catch { throw Object.assign(new Error("That wasn't valid JSON."), { status: 400 }); }
}

function sameOrigin(req) {
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

function callApi(pathname, { method = "GET", cookie, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(AUTH + pathname);
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request(
      { hostname: u.hostname, port: u.port || 80, path: u.pathname + u.search, method, timeout: method === "GET" ? 8000 : 90000,
        headers: { Accept: "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(data ? { "Content-Type": "application/json", "Content-Length": data.length } : {}) } },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          let json = null;
          try { json = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* not JSON */ }
          resolve({ status: res.statusCode, json });
        });
      }
    );
    r.on("timeout", () => r.destroy(new Error("timeout")));
    r.on("error", reject);
    if (data) r.write(data);
    r.end();
  });
}

// Who is this? Asks the main Threadwire API, with a short cache.
async function whoami(req) {
  const cookie = req.headers.cookie || "";
  if (!/tw_session=/.test(cookie)) return { status: 401, detail: "Sign in with your Threadwire account." };
  const key = crypto.createHash("sha256").update(cookie).digest("hex");
  const hit = authCache.get(key);
  if (hit && Date.now() - hit.at < 30000) return hit;
  let out;
  try {
    const r = await callApi("/api/me", { cookie });
    if (r.status === 200 && r.json && r.json.email && r.json.org_id) {
      out = {
        status: 200,
        ident: {
          id: String(r.json.email).toLowerCase(),
          name: r.json.full_name || r.json.email,
          role: ADMIN_ROLES.has(r.json.role) ? "admin" : "member",
        },
        org: safeOrg(r.json.org_id),
        orgName: (r.json.org && r.json.org.legal_name) || "Company vault",
      };
    } else if (r.status === 200) {
      out = { status: 503, detail: "The Threadwire API needs an update before Docs can open. Ask your admin." };
    } else {
      out = { status: r.status === 403 ? 403 : 401, detail: (r.json && r.json.detail) || "Sign in with your Threadwire account." };
    }
  } catch (e) {
    out = { status: 503, detail: "Threadwire sign-in isn't answering right now. Try again in a minute." };
  }
  out.at = Date.now();
  if (authCache.size > 5000) authCache.clear();
  if (out.status !== 503) authCache.set(key, out);
  return out;
}

async function session(req, res) {
  const who = await whoami(req);
  if (who.status !== 200) { fail(res, who.status, who.detail); return null; }
  const v = await loadVault(who.org, who.orgName);
  let user = core.vault.getUser(v.state, who.ident.id);
  const stale = !user || user.name !== who.ident.name || (who.ident.role === "admin" && user.role !== "admin");
  if (stale) user = await withVault(v, (st) => core.vault.ensureUser(st, who.ident));
  return { v, user, cookie: req.headers.cookie };
}

// ---------------------------------------------------------------------------
// Files: only types that are safe to show inside the app are sent inline.
// ---------------------------------------------------------------------------
const INLINE = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"]);

function findFile(obj, sha) {
  for (let i = obj.versions.length - 1; i >= 0; i--) {
    const f = obj.versions[i].files.find((x) => x.sha === sha);
    if (f) return f;
  }
  return null;
}

function streamFile(res, file, meta, { download = false } = {}) {
  fs.stat(file, (err, st) => {
    if (err) return fail(res, 404, "That file is missing from the vault.");
    const inline = !download && INLINE.has(meta.mime);
    const name = String(meta.name || "file").replace(/[\r\n"]/g, "");
    res.writeHead(200, {
      ...SEC,
      "Cache-Control": "private, max-age=300",
      "Content-Type": inline ? (meta.mime === "text/plain" ? "text/plain; charset=utf-8" : meta.mime) : "application/octet-stream",
      "Content-Length": st.size,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Content-Security-Policy": meta.mime === "application/pdf" && inline ? "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'" : "default-src 'none'; sandbox",
    });
    fs.createReadStream(file).pipe(res);
  });
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
async function route(req, res) {
  const url = new URL(req.url, "http://x");
  const p = url.pathname.replace(/\/+$/, "") || "/";
  const m = req.method;

  if (p === "/api/doc/health") return send(res, 200, { ok: true, vaults: vaults.size });

  // Share links work without signing in.
  let sm;
  if ((sm = p.match(/^\/api\/doc\/share\/([A-Za-z0-9]{10,64})(?:\/file\/(\d{1,3}))?$/)) && m === "GET") {
    for (const v of vaults.values()) {
      const hit = core.vault.shareLinkFile(v.state, sm[1]);
      if (!hit) continue;
      if (sm[2] === undefined) {
        return send(res, 200, { title: hit.obj.title, v: hit.version.v, expiresAt: hit.link.expiresAt, files: hit.version.files.map((f) => ({ name: f.name, size: f.size, mime: f.mime })) });
      }
      const f = hit.version.files[Number(sm[2])];
      if (!f) return fail(res, 404, "That file isn't in this link.");
      await withVault(v, (s) => {
        const link = s.shareLinks.find((x) => x.token === sm[1]);
        if (link) link.downloads = (link.downloads || 0) + 1;
        s.audit.push({ id: core.vault.uid("a"), at: new Date().toISOString(), by: "share-link", action: "share-link-download", objectId: hit.obj.id, title: hit.obj.title, detail: f.name });
      });
      return streamFile(res, blobPath(v.org, f.sha), f, { download: true });
    }
    return fail(res, 404, "This link has expired or was turned off.");
  }

  if (m !== "GET" && m !== "HEAD" && !sameOrigin(req)) return fail(res, 403, "Requests must come from Threadwire Docs itself.");

  if (p === "/api/doc/session" && m === "GET") {
    const s = await session(req, res);
    if (!s) return;
    return send(res, 200, { user: s.user, org: s.v.state.name });
  }

  if (p === "/api/doc/state" && m === "GET") {
    const s = await session(req, res);
    if (!s) return;
    if (url.searchParams.get("rev") === String(s.v.state.rev)) return send(res, 204);
    return send(res, 200, core.vault.visibleState(s.v.state, s.user));
  }

  if (p === "/api/doc/op" && m === "POST") {
    const body = await readJson(req);
    const s = await session(req, res);
    if (!s) return;
    const op = String(body.op || "");
    if (!Object.prototype.hasOwnProperty.call(core.vault.OPS, op)) return fail(res, 400, "Unknown action.");
    try {
      const result = await withVault(s.v, (st) => {
        // Files named in an action must already be stored in this vault.
        for (const f of [].concat((body.args && body.args.files) || [], (body.args && body.args.replaceFile) || [])) {
          if (!f || !/^[a-f0-9]{64}$/.test(f.sha) || !fs.existsSync(blobPath(s.v.org, f.sha))) {
            throw Object.assign(new Error("Upload the file before saving it."), { status: 400 });
          }
        }
        const user = core.vault.getUser(st, s.user.id);
        return core.vault.applyOp(st, user, op, body.args || {});
      });
      return send(res, 200, { result, state: core.vault.visibleState(s.v.state, core.vault.getUser(s.v.state, s.user.id)) });
    } catch (e) {
      return fail(res, e.status || 500, e.status ? e.message : "Something went wrong saving that.");
    }
  }

  if (p === "/api/doc/blob" && m === "PUT") {
    const sha = String(req.headers["x-file-sha256"] || "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(sha)) return fail(res, 400, "Missing file checksum.");
    const s = await session(req, res);
    if (!s) return;
    const buf = await readBody(req, MAX_FILE);
    const got = crypto.createHash("sha256").update(buf).digest("hex");
    if (got !== sha) return fail(res, 400, "The file changed while uploading. Try again.");
    const file = blobPath(s.v.org, sha);
    await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(file)) {
      const tmp = file + "." + crypto.randomBytes(4).toString("hex") + ".tmp";
      await fsp.writeFile(tmp, buf, { mode: 0o600 });
      await fsp.rename(tmp, file);
    }
    return send(res, 200, { sha, size: buf.length });
  }

  let bm;
  if ((bm = p.match(/^\/api\/doc\/blob\/([a-f0-9]{64})$/)) && m === "GET") {
    const s = await session(req, res);
    if (!s) return;
    const objId = url.searchParams.get("obj") || "";
    if (!core.vault.canReadBlob(s.v.state, s.user, objId, bm[1])) return fail(res, 404, "That file isn't available to you.");
    const meta = findFile(s.v.state.objects[objId], bm[1]);
    return streamFile(res, blobPath(s.v.org, bm[1]), meta, { download: url.searchParams.get("download") === "1" });
  }

  if (p === "/api/doc/ask" && m === "POST") {
    const body = await readJson(req);
    const s = await session(req, res);
    if (!s) return;
    const question = String(body.question || "").trim().slice(0, 1000);
    if (!question) return fail(res, 400, "Ask a question first.");
    const scope = Array.isArray(body.scope) ? body.scope.map(String).slice(0, 2000) : null;
    const user = core.vault.getUser(s.v.state, s.user.id);
    const ps = core.ai.passages(s.v.state, user, question, { scope, k: 6 });
    if (!ps.length) return send(res, 200, { ...core.ai.answerLocally(s.v.state, user, question, { scope }), source: "local" });
    const citations = ps.map((x, i) => ({ n: i + 1, id: x.id, title: x.title, text: x.text }));
    // Keep the prompt under the chat endpoint's per-message limit.
    let use = ps.slice();
    let prompt = core.ai.buildPrompt(question, use);
    while (prompt.user.length > 7800 && use.length > 1) { use = use.slice(0, -1); prompt = core.ai.buildPrompt(question, use); }
    if (prompt.user.length > 7800) prompt.user = prompt.user.slice(0, 7800);
    try {
      const r = await callApi("/api/ai/chat", { method: "POST", cookie: s.cookie, body: { system: prompt.system, messages: [{ role: "user", content: prompt.user }], page: "docs" } });
      if (r.status === 200 && r.json && r.json.text && !r.json.limit) {
        return send(res, 200, { text: r.json.text, citations: citations.slice(0, use.length), source: "ai" });
      }
    } catch { /* fall back to quoting */ }
    return send(res, 200, { ...core.ai.answerLocally(s.v.state, user, question, { scope }), source: "local" });
  }

  return fail(res, 404, "Not found.");
}

async function main() {
  const { pathToFileURL } = require("url");
  const vault = await import(pathToFileURL(path.join(__dirname, "../src/core/vault.js")).href);
  const ai = await import(pathToFileURL(path.join(__dirname, "../src/core/ai.js")).href);
  core = { vault, ai };
  await loadAllVaults();
  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => {
      if (!e.status) log("error", req.method, req.url, e.stack || e.message);
      if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : "Something went wrong.");
      else res.end();
    });
  });
  server.requestTimeout = 120000;
  server.listen(PORT, HOST, () => log(`Threadwire Docs API on http://${HOST}:${PORT}, data in ${DATA}, sign-in via ${AUTH}`));
  const stop = () => server.close(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { main };
