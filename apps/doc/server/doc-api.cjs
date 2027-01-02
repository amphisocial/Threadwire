#!/usr/bin/env node
/*
 * Threadwire Docs API: a small Node server (its one package is `pg`) for the document
 * vault behind doc.threadwire.ai.
 *
 *  - Listens on 127.0.0.1:${PORT:-8004}. nginx sends /api/doc/ here.
 *  - Sign-in is the normal Threadwire account: each request's cookie is passed
 *    to the existing API (/api/me on 127.0.0.1:8000) to find out who it is.
 *  - Each company gets its own vault. By default (DOC_STORE=postgres, how
 *    pm2 runs it) the records live in the main Threadwire Postgres database,
 *    each part in its own table (db/migrations/023_docs.sql and
 *    025_docs_tables.sql; the mapping is in pgmodel.cjs): classes, properties,
 *    workflows, records, versions, files, details, signatures, permissions,
 *    comments, tasks, share links and a hash-chained audit trail. After each
 *    change only the rows that changed are written. doc_events gets one row
 *    per change. Search runs in Postgres (GET /api/doc/search).
 *    The database address comes from DATABASE_URL, or from backend/.env.
 *    File contents stay on disk under ${DOC_DATA_DIR} (default:
 *    ~/threadwire-doc-data), outside the deployed app folder:
 *        <DOC_DATA_DIR>/<org id>/files/<sha256>  file contents, stored once
 *    With DOC_STORE=files (tests, local runs) records are kept in
 *    <DOC_DATA_DIR>/<org id>/vault.json instead.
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
// Starting storage for each Threadwire plan, in GB (backend/app/config.py PLANS).
const PLAN_STORAGE_GB = { team: 25, business: 100, scale: 500, enterprise: 3072 };
const ADMIN_ROLES = new Set(["org_admin", "superadmin", "admin", "owner"]);

let core; // ES modules shared with the browser, loaded at start
const pgm = require("./pgmodel.cjs");
const vaults = new Map(); // orgId -> { state, chain }
const authCache = new Map(); // cookie -> { at, ident, status, detail }

function log(...a) { console.log(new Date().toISOString(), ...a); }

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------
const safeOrg = (id) => String(id || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64);
const orgDir = (org) => path.join(DATA, org);
const blobPath = (org, sha) => path.join(orgDir(org), "files", sha);

// Records: Postgres in production, a JSON file per company otherwise.
const STORE = (process.env.DOC_STORE || "postgres").toLowerCase();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
let pool = null;

function databaseUrl() {
  let url = process.env.DATABASE_URL || "";
  if (!url) {
    const envFile = process.env.DOC_ENV_FILE || path.resolve(__dirname, "../../../backend/.env");
    try {
      const line = fs.readFileSync(envFile, "utf8").split(/\r?\n/).find((l) => /^\s*DATABASE_URL\s*=/.test(l));
      if (line) url = line.replace(/^\s*DATABASE_URL\s*=\s*/, "").trim().replace(/^(['"])(.*)\1$/, "$2");
    } catch { /* no env file */ }
  }
  return url.replace(/^postgres(ql)?\+\w+:/, "postgresql:");
}

const fileStore = {
  async load(org) {
    try { return JSON.parse(await fsp.readFile(path.join(orgDir(org), "vault.json"), "utf8")); }
    catch (e) { if (e.code === "ENOENT") return null; throw e; }
  },
  async create(org, state) { await this.save(org, state); },
  async save(org, state) {
    await fsp.mkdir(orgDir(org), { recursive: true, mode: 0o700 });
    await writeJson(path.join(orgDir(org), "vault.json"), state);
  },
  async noteFile() {},
  async storage() { return null; }, // no plan limits for a local file vault
  async orgs() {
    await fsp.mkdir(DATA, { recursive: true, mode: 0o700 });
    return (await fsp.readdir(DATA, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && safeOrg(d.name) === d.name && fs.existsSync(path.join(DATA, d.name, "vault.json")))
      .map((d) => d.name);
  },
};

// Postgres: each part of the vault in its own table (pgmodel.cjs and
// db/migrations/025_docs_tables.sql). After each change only the rows that
// changed are written, in the same transaction as the change log entry.
const pgIndex = new Map(); // org -> the rows as last written, to compare against

async function inTx(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

const pgStore = {
  async load(org) {
    return inTx(async (c) => {
      const row = (await c.query("SELECT format, state FROM doc_vaults WHERE org_id = $1 FOR UPDATE", [org])).rows[0];
      if (!row) return null;
      if (row.format === null && row.state) {
        // Saved before migration 025 as one JSON document: copy it into the tables once.
        const next = pgm.index(pgm.toRows(row.state, core));
        await pgm.save(c, org, null, next);
        await c.query("UPDATE doc_vaults SET state = NULL, updated_at = now() WHERE org_id = $1", [org]);
        pgIndex.set(org, next);
        log("copied vault for org", org, "into the Docs tables");
        return row.state;
      }
      const state = await pgm.load(c, org);
      if (state) pgIndex.set(org, pgm.index(pgm.toRows(state, core)));
      return state;
    });
  },
  async create(org, state) {
    await inTx(async (c) => {
      const r = await c.query("INSERT INTO doc_vaults (org_id, rev) VALUES ($1, 0) ON CONFLICT (org_id) DO NOTHING", [org]);
      if (!r.rowCount) return; // someone else made it first
      const next = pgm.index(pgm.toRows(state, core));
      await pgm.save(c, org, null, next);
      pgIndex.set(org, next);
    });
  },
  async save(org, state, event) {
    const next = pgm.index(pgm.toRows(state, core));
    await inTx(async (c) => {
      await pgm.save(c, org, pgIndex.get(org) || null, next);
      await c.query("UPDATE doc_vaults SET updated_at = now() WHERE org_id = $1", [org]);
      if (event) {
        await c.query("INSERT INTO doc_events (org_id, rev, user_email, op, object_id) VALUES ($1, $2, $3, $4, $5)",
          [org, state.rev || 0, event.by || null, String(event.op).slice(0, 80), event.objectId ? String(event.objectId).slice(0, 80) : null]);
      }
    });
    pgIndex.set(org, next);
  },
  async noteFile(org, sha, size, mime) {
    await pool.query("INSERT INTO doc_files (org_id, sha256, size_bytes, mime) VALUES ($1, $2, $3, $4) ON CONFLICT (org_id, sha256) DO NOTHING", [org, sha, size, mime]);
  },
  // The company's storage against its Threadwire plan (migration 026): Docs
  // files plus compliance documents, the same count the main API shows admins.
  // null when the plan columns aren't there yet, so Docs keeps working.
  async storage(org, sha) {
    if (process.env.TW_SELF_HOSTED === "1") return null; // a private install's disk is the customer's own
    try {
      const r = (await pool.query(
        `SELECT o.plan, o.storage_limit_gb,
                COALESCE((SELECT sum(size_bytes) FROM doc_files WHERE org_id = o.id), 0)
              + COALESCE((SELECT sum(size_bytes) FROM documents WHERE org_id = o.id), 0) AS used,
                EXISTS (SELECT 1 FROM doc_files WHERE org_id = o.id AND sha256 = $2) AS have
           FROM organizations o WHERE o.id = $1`, [org, sha || ""])).rows[0];
      if (!r) return null;
      const gb = Number(r.storage_limit_gb) || PLAN_STORAGE_GB[r.plan] || PLAN_STORAGE_GB.team;
      return { used: Number(r.used) || 0, limit: gb * 1024 ** 3, have: !!r.have };
    } catch (e) {
      return null;
    }
  },
  async orgs() {
    return (await pool.query("SELECT org_id::text AS org FROM doc_vaults")).rows.map((r) => r.org);
  },
};

let store = fileStore;

async function openStore() {
  if (STORE !== "postgres") return;
  const url = databaseUrl();
  if (!url) throw new Error("No DATABASE_URL was found for Docs (set it, check backend/.env, or use DOC_STORE=files for a local run).");
  const { Pool } = require("pg");
  pool = new Pool({ connectionString: url, max: 5 });
  pool.on("error", (e) => log("postgres pool error", e.message));
  const t = await pool.query("SELECT to_regclass('doc_vaults') AS v, to_regclass('doc_files') AS f, to_regclass('doc_events') AS e, to_regclass('doc_objects') AS o, to_regclass('doc_audit') AS a, to_regclass('doc_revision_approvals') AS r");
  if (!t.rows[0].v || !t.rows[0].f || !t.rows[0].e) throw new Error("The Docs tables are missing. Run db/migrations/023_docs.sql and 025_docs_tables.sql.");
  if (!t.rows[0].o || !t.rows[0].a) throw new Error("The Docs tables are missing. Run db/migrations/025_docs_tables.sql.");
  if (!t.rows[0].r) throw new Error("The controlled-document tables are missing. Run db/migrations/028_docs_revisions.sql.");
  store = pgStore;
  await importFileVaults();
}

// Vaults saved as files before the move to Postgres are copied in once.
async function importFileVaults() {
  let dirs = [];
  try { dirs = await fsp.readdir(DATA, { withFileTypes: true }); } catch { return; }
  for (const d of dirs) {
    const file = path.join(DATA, d.name, "vault.json");
    if (!d.isDirectory() || !UUID.test(d.name) || !fs.existsSync(file)) continue;
    try {
      const state = JSON.parse(await fsp.readFile(file, "utf8"));
      if (!(await pgStore.load(d.name))) {
        await pgStore.create(d.name, state);
        for (const o of Object.values(state.objects || {})) {
          for (const v of o.versions || []) for (const f of v.files || []) {
            if (f.sha && fs.existsSync(blobPath(d.name, f.sha))) await pgStore.noteFile(d.name, f.sha, f.size || 0, f.mime || "application/octet-stream");
          }
        }
        log("copied vault for org", d.name, "into Postgres");
      }
      await fsp.rename(file, file + ".imported");
    } catch (e) {
      log("could not copy vault", d.name, "into Postgres:", e.message);
    }
  }
}

async function loadVault(org, name) {
  if (vaults.has(org)) return vaults.get(org);
  if (store === pgStore && !UUID.test(org)) throw Object.assign(new Error("Your account isn't linked to a company yet."), { status: 403 });
  let state = await store.load(org);
  if (!state) {
    state = core.vault.newVault(name || "Company vault");
    await store.create(org, state);
    state = (await store.load(org)) || state;
    log("created vault for org", org);
  }
  // Vaults made before controlled documents get numbering, the controlled
  // class and customer ECOs; saved with the next change.
  if (core.vault.upgradeVault(state)) log("added controlled documents to vault", org);
  await fsp.mkdir(path.join(orgDir(org), "files"), { recursive: true, mode: 0o700 });
  if (vaults.has(org)) return vaults.get(org); // another request loaded it meanwhile
  const v = { org, state, chain: Promise.resolve() };
  vaults.set(org, v);
  return v;
}

async function writeJson(file, obj) {
  const tmp = file + "." + process.pid + "." + crypto.randomBytes(4).toString("hex") + ".tmp";
  await fsp.writeFile(tmp, JSON.stringify(obj), { mode: 0o600 });
  await fsp.rename(tmp, file);
}

// Run changes to one vault one at a time, and save after each. If the save
// fails, the change is undone in memory too, so memory and storage agree.
function withVault(v, fn, event) {
  const run = v.chain.then(async () => {
    const before = JSON.stringify(v.state);
    try {
      const out = await fn(v.state);
      await store.save(v.org, v.state, event);
      return out;
    } catch (e) {
      v.state = JSON.parse(before);
      throw e;
    }
  });
  v.chain = run.catch(() => {});
  return run;
}

async function loadAllVaults() {
  await fsp.mkdir(DATA, { recursive: true, mode: 0o700 });
  for (const org of await store.orgs()) {
    try { await loadVault(org); } catch (e) { log("could not load vault", org, e.message); }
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
          role: r.json.portal && r.json.portal.customer ? "portal" : ADMIN_ROLES.has(r.json.role) ? "admin" : "member",
          customer: r.json.portal && r.json.portal.customer ? String(r.json.portal.customer).slice(0, 80) : undefined,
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
  const stale = !user || user.name !== who.ident.name || (who.ident.role === "admin" && user.role !== "admin")
    || (who.ident.role === "portal") !== (user.role === "portal") || (who.ident.role === "portal" && user.customer !== who.ident.customer);
  if (stale) user = await withVault(v, (st) => core.vault.ensureUser(st, who.ident), { by: who.ident.id, op: "sign-in" });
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

  if (p === "/api/doc/health") return send(res, 200, { ok: true, store: store === pgStore ? "postgres" : "files", vaults: vaults.size });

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
      }, { by: null, op: "share-link-download", objectId: hit.obj.id });
      return streamFile(res, blobPath(v.org, f.sha), f, { download: true });
    }
    return fail(res, 404, "This link has expired or was turned off.");
  }

  if (m !== "GET" && m !== "HEAD" && !sameOrigin(req)) return fail(res, 403, "Requests must come from Threadwire Docs itself.");

  if (p === "/api/doc/session" && m === "GET") {
    const s = await session(req, res);
    if (!s) return;
    const st = await store.storage(s.v.org);
    return send(res, 200, { user: s.user, org: s.v.state.name, storage: st && { used: st.used, limit: st.limit } });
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
      }, { by: s.user.id, op, objectId: body.args && body.args.id });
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
    const room = await store.storage(s.v.org, sha);
    if (room && !room.have && room.used + buf.length > room.limit) {
      return fail(res, 413, `Your company has used all ${Math.round(room.limit / 1024 ** 3)} GB of storage on its Threadwire plan. Ask your admin to move to a bigger plan, or delete files you no longer need.`);
    }
    const file = blobPath(s.v.org, sha);
    await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    if (!fs.existsSync(file)) {
      const tmp = file + "." + crypto.randomBytes(4).toString("hex") + ".tmp";
      await fsp.writeFile(tmp, buf, { mode: 0o600 });
      await fsp.rename(tmp, file);
    }
    const mime = String(req.headers["content-type"] || "application/octet-stream").split(";")[0].trim().toLowerCase().slice(0, 100) || "application/octet-stream";
    await store.noteFile(s.v.org, sha, buf.length, mime);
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

  // Full-text search in Postgres, limited to records this person may read.
  // Answers the ids that match and a score; the browser applies the filters.
  if (p === "/api/doc/search" && m === "GET") {
    const s = await session(req, res);
    if (!s) return;
    if (store !== pgStore) return fail(res, 501, "Search on the server needs the Postgres store.");
    const text = String(url.searchParams.get("q") || "").trim().slice(0, 300);
    if (!text) return send(res, 200, { hits: [] });
    const user = core.vault.getUser(s.v.state, s.user.id);
    const readable = Object.values(s.v.state.objects).filter((o) => core.vault.canRead(s.v.state, user, o)).map((o) => o.id);
    const r = await pool.query(`
      WITH q AS (SELECT websearch_to_tsquery('english', $2) AS q),
      cur AS (
        SELECT object_id, max(v) AS v FROM doc_versions
        WHERE org_id = $1 AND object_id = ANY($3) GROUP BY object_id
      ),
      in_files AS (
        SELECT vf.object_id, max(ts_rank(f.text_tsv, q.q)) AS r
        FROM cur
        JOIN doc_version_files vf ON vf.org_id = $1 AND vf.object_id = cur.object_id AND vf.v = cur.v
        JOIN doc_files f ON f.org_id = $1 AND f.sha256 = vf.sha256
        CROSS JOIN q
        WHERE f.text_tsv @@ q.q
        GROUP BY vf.object_id
      ),
      in_details AS (
        SELECT o.id AS object_id, ts_rank(o.search_tsv, q.q) * 2 AS r
        FROM doc_objects o CROSS JOIN q
        WHERE o.org_id = $1 AND o.id = ANY($3) AND o.search_tsv @@ q.q
      )
      SELECT object_id AS id, sum(r)::float AS score
      FROM (SELECT * FROM in_files UNION ALL SELECT * FROM in_details) x
      GROUP BY object_id ORDER BY score DESC LIMIT 1000`, [s.v.org, text, readable]);
    return send(res, 200, { hits: r.rows });
  }

  // Fills an empty company vault with the example documents of a made-up
  // fabrication shop, so a demo has something in it. Admins only.
  if (p === "/api/doc/sample" && m === "POST") {
    await readJson(req);
    const s = await session(req, res);
    if (!s) return;
    if (s.user.role !== "admin") return fail(res, 403, "Only an admin can load sample documents.");
    if (Object.keys(s.v.state.objects).length) return fail(res, 409, "Sample documents can only go into an empty vault.");
    const org = s.v.org;
    const demo = await core.seed.buildDemoVault({
      putBlob: async (text, mime) => {
        const buf = Buffer.from(text, "utf8");
        const sha = crypto.createHash("sha256").update(buf).digest("hex");
        const file = blobPath(org, sha);
        await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        if (!fs.existsSync(file)) await fsp.writeFile(file, buf, { mode: 0o600 });
        await store.noteFile(org, sha, buf.length, mime);
        return { sha, size: buf.length };
      },
    });
    try {
      const count = await withVault(s.v, (st) => {
        if (Object.keys(st.objects).length) throw Object.assign(new Error("Sample documents can only go into an empty vault."), { status: 409 });
        // The example structure: object types, properties, classes and workflows.
        for (const k of ["objectTypes", "props", "workflows", "classes"]) st[k] = demo[k];
        st.views = demo.views.concat(st.views.filter((v) => !v.builtin && !demo.views.some((d) => d.id === v.id)));
        st.settings.templates = [...new Set([...(st.settings.templates || []), ...((demo.settings && demo.settings.templates) || [])])];
        // Example people join the people already here; the admins here approve too.
        for (const u of demo.users) if (!core.vault.getUser(st, u.id)) st.users.push(u);
        for (const g of demo.groups) {
          const mine = st.groups.find((x) => x.id === g.id);
          if (mine) mine.members = [...new Set([...mine.members, ...g.members])];
          else st.groups.push(g);
        }
        const approvers = st.groups.find((x) => x.id === "g_approvers");
        if (approvers) for (const u of st.users) if (u.role === "admin" && !approvers.members.includes(u.id)) approvers.members.push(u.id);
        st.objects = demo.objects;
        st.assignments = demo.assignments;
        st.shareLinks = demo.shareLinks;
        st.notifications = st.notifications.concat(demo.notifications);
        st.audit = st.audit.concat(demo.audit);
        st.audit.push({ id: core.vault.uid("a"), at: new Date().toISOString(), by: s.user.id, action: "sample-documents-loaded", objectId: null, title: null, detail: `${Object.keys(demo.objects).length} example records` });
        st.rev = (st.rev || 0) + 1;
        return Object.keys(demo.objects).length;
      }, { by: s.user.id, op: "loadSample" });
      return send(res, 200, { count, state: core.vault.visibleState(s.v.state, core.vault.getUser(s.v.state, s.user.id)) });
    } catch (e) {
      return fail(res, e.status || 500, e.status ? e.message : "Something went wrong loading the sample documents.");
    }
  }

  if (p === "/api/doc/ask" && m === "POST") {
    const body = await readJson(req);
    const s = await session(req, res);
    if (!s) return;
    if (s.user.role === "portal") return fail(res, 403, "Asking questions isn't available in the customer portal.");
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
  const seed = await import(pathToFileURL(path.join(__dirname, "../src/core/seed.js")).href);
  core = { vault, ai, seed };
  await openStore();
  await loadAllVaults();
  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => {
      if (!e.status) log("error", req.method, req.url, e.stack || e.message);
      if (!res.headersSent) fail(res, e.status || 500, e.status ? e.message : "Something went wrong.");
      else res.end();
    });
  });
  server.requestTimeout = 120000;
  server.listen(PORT, HOST, () => log(`Threadwire Docs API on http://${HOST}:${PORT}, records in ${store === pgStore ? "Postgres" : DATA}, files in ${DATA}, sign-in via ${AUTH}`));
  const stop = () => server.close(() => (pool ? pool.end() : Promise.resolve()).finally(() => process.exit(0)));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { main };
