"use strict";
/* Threadwire private install: the one process the container runs.

   It owns the only public port and, behind it, starts the Threadwire API
   (Python, 127.0.0.1:8000) and the Docs API (Node, 127.0.0.1:8004). It:
     - runs first-run setup (license key, site address, Postgres, email),
     - applies database migrations on every start, so an update is a new image,
     - checks the license at start and every hour, against the database's clock,
     - serves Docs, and Delivery Intelligence and Workforce Management only when
       the license includes them,
     - stops every app, but not its own settings pages, when the license ends.
*/
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const license = require("./license.cjs");
const db = require("./db.cjs");
const pages = require("./pages.cjs");

// eslint-disable-next-line no-undef
const VERSION = (typeof __TW_VERSION__ !== "undefined" && __TW_VERSION__) || process.env.TW_VERSION || "dev";
const ROOT = process.env.TW_APP_ROOT || "/app";
const DATA = process.env.TW_DATA_DIR || "/data";
const PORT = Number(process.env.PORT || 8080);
const CONFIG = path.join(DATA, "config.json");
const API_PORT = Number(process.env.TW_API_PORT || 8000);
const DOC_PORT = Number(process.env.TW_DOC_PORT || 8004);
const HOUR = 3600000;

const log = (...a) => console.log(new Date().toISOString(), "[install]", ...a);

/* ------------------------------ settings ------------------------------ */
function readConfig() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CONFIG, "utf8")); } catch { c = {}; }
  c.db = c.db || {}; c.smtp = c.smtp || {};
  // Container settings win over the saved file, so the install can be run
  // from AWS Secrets Manager or a task definition without the setup page.
  if (process.env.TW_LICENSE_KEY) c.license_key = process.env.TW_LICENSE_KEY;
  if (process.env.TW_SITE_URL) c.site_url = process.env.TW_SITE_URL;
  if (process.env.TW_SECRET_KEY) c.secret_key = process.env.TW_SECRET_KEY;
  if (process.env.DATABASE_URL) {
    try {
      const u = new URL(process.env.DATABASE_URL);
      c.db = { host: u.hostname, port: Number(u.port || 5432), database: decodeURIComponent(u.pathname.replace(/^\//, "")),
        user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), ssl: process.env.TW_DB_SSL || "verify", from_env: true };
    } catch { log("DATABASE_URL isn't a valid address; ignoring it."); }
  }
  if (c.license_key && c.site_url && c.db.host && c.secret_key) c.setup_done = c.setup_done || Boolean(process.env.DATABASE_URL && process.env.TW_LICENSE_KEY);
  return c;
}
function saveConfig(c) {
  const keep = { ...c, db: { ...c.db } };
  if (keep.db.from_env) keep.db = {}; // never copy a container setting into the file
  delete keep.db.from_env;
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = CONFIG + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(keep, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, CONFIG);
}

function setupCode() {
  if (process.env.TW_SETUP_CODE) return process.env.TW_SETUP_CODE;
  const f = path.join(DATA, "setup-code");
  try { return fs.readFileSync(f, "utf8").trim(); } catch { /* make one */ }
  const alpha = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const raw = Array.from(crypto.randomBytes(12), (b) => alpha[b % alpha.length]).join("");
  const code = raw.match(/.{4}/g).join("-");
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(f, code + "\n", { mode: 0o600 });
  return code;
}
const sameText = (a, b) => {
  const x = Buffer.from(String(a || "").trim().toUpperCase()); const y = Buffer.from(String(b || "").trim().toUpperCase());
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function normalizeSite(url) {
  let u;
  try { u = new URL(String(url || "").trim()); } catch { throw new Error("Enter the full web address, like https://docs.example.com"); }
  if (!/^https?:$/.test(u.protocol)) throw new Error("The address must start with https:// or http://");
  return u.protocol + "//" + u.host + "/";
}
const parentDomain = (site) => { const h = siteHost(site).split("."); return h.length >= 3 && !/^\d+$/.test(h[h.length - 1]) ? "." + h.slice(1).join(".") : ""; };
const siteHost = (site) => { try { return new URL(site).hostname.toLowerCase(); } catch { return ""; } };

// Each product answers on its own host name. Docs is the site address; the
// others take its first label's place (docs.example.com -> delivery.example.com)
// unless set outright.
function productUrls(c) {
  const site = c.site_url || "/";
  const out = { doc: site, delivery: c.delivery_url || "", workforce: c.workforce_url || "" };
  try {
    const u = new URL(site);
    const rest = u.hostname.split(".").slice(1).join(".");
    for (const k of ["delivery", "workforce"]) if (!out[k] && rest.includes(".")) out[k] = u.protocol + "//" + k + "." + rest + (u.port ? ":" + u.port : "") + "/";
  } catch { /* no site yet */ }
  return out;
}

/* ------------------------------ state ------------------------------ */
let cfg = readConfig();
const state = {
  phase: cfg.setup_done ? "starting" : "setup", // setup | starting | running | error
  error: "",
  lic: { ok: false, reason: "missing" },
  installId: null,
  migrations: { applied: 0, total: 0 },
  staff: 0,
  services: {},
  userCount: null,
};

async function checkLicense() {
  let now = Date.now();
  if (cfg.setup_done && cfg.db.host) {
    try {
      const t = await db.touchInstall(cfg.db, now, null);
      state.installId = t.installId;
      // The database's clock (on RDS, kept by AWS) and the latest time seen so
      // far both count, so winding back this server's clock doesn't help.
      now = Math.max(now, t.dbNow || 0, t.lastSeen || 0);
    } catch (e) { log("Couldn't read the install record:", e.message); }
    try { state.staff = await db.countStaff(cfg.db); } catch { /* table not there yet */ }
  }
  const r = license.verify(cfg.license_key, { now, siteHost: siteHost(cfg.site_url) });
  r.message = r.ok ? "" : license.REASONS[r.reason] || r.reason;
  const before = JSON.stringify(state.lic && state.lic.license && state.lic.license.products) + state.lic.ok;
  state.lic = r;
  if (cfg.setup_done && cfg.db.host && r.license) db.touchInstall(cfg.db, Date.now(), r.license.id).catch(() => {});
  if (!r.ok) log("License problem:", r.message);
  return before !== JSON.stringify(r.license && r.license.products) + r.ok;
}
const licensed = (product) => Boolean(state.lic.ok && state.lic.license.products.includes(product));

/* ------------------------------ services ------------------------------ */
const children = {};
function serviceSpecs() {
  const urls = productUrls(cfg);
  const https = /^https:/.test(cfg.site_url || "");
  const products = state.lic.ok ? state.lic.license.products.filter((p) => p !== "doc") : [];
  const common = { ...process.env };
  delete common.TW_LICENSE_KEY; delete common.TW_SETUP_CODE;
  const apiEnv = {
    ...common,
    DATABASE_URL: db.urlFor(cfg.db, "python"),
    TW_SECRET_KEY: cfg.secret_key,
    APP_BASE_URL: (cfg.site_url || "").replace(/\/$/, ""),
    DOC_BASE_URL: (urls.doc || "").replace(/\/$/, ""),
    COOKIE_SECURE: https ? "true" : "false",
    // With a second product on its own host name, share the sign-in across them.
    TW_COOKIE_DOMAIN: cfg.cookie_domain || (products.length ? parentDomain(cfg.site_url) : ""),
    THREADWIRE_UPLOAD_DIR: path.join(DATA, "uploads"),
    TW_SELF_HOSTED: "1",
    TW_LICENSED_PRODUCTS: products.join(","),
    TW_LICENSE_MAX_USERS: state.lic.ok && state.lic.license.users ? String(state.lic.license.users) : "",
    SMTP_HOST: cfg.smtp.host || "", SMTP_PORT: String(cfg.smtp.port || 587), SMTP_USER: cfg.smtp.user || "", SMTP_PASS: cfg.smtp.pass || "", SMTP_FROM: cfg.smtp.from || "",
    PYTHONDONTWRITEBYTECODE: "1",
  };
  const docEnv = {
    ...common, PORT: String(DOC_PORT), HOST: "127.0.0.1", TW_API_URL: "http://127.0.0.1:" + API_PORT,
    DOC_STORE: "postgres", DATABASE_URL: db.urlFor(cfg.db, "node"), TW_SELF_HOSTED: "1", DOC_DATA_DIR: path.join(DATA, "doc-data"),
  };
  const cmd = (envName, fallback) => { try { return process.env[envName] ? JSON.parse(process.env[envName]) : fallback; } catch { return fallback; } };
  return {
    api: { cmd: cmd("TW_API_CMD", ["python", "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(API_PORT), "--workers", "2", "--no-server-header"]), cwd: path.join(ROOT, "backend"), env: apiEnv, health: "http://127.0.0.1:" + API_PORT + "/api/health" },
    docs: { cmd: cmd("TW_DOC_CMD", ["node", path.join(ROOT, "docs", "server", "doc-api.js")]), cwd: path.join(ROOT, "docs"), env: docEnv, health: "http://127.0.0.1:" + DOC_PORT + "/api/doc/health" },
  };
}

function startService(name, spec) {
  const entry = children[name] = { spec, proc: null, stopping: false, restarts: 0, since: Date.now() };
  const run = () => {
    if (entry.stopping) return;
    const p = spawn(spec.cmd[0], spec.cmd.slice(1), { cwd: spec.cwd, env: spec.env, stdio: ["ignore", "pipe", "pipe"] });
    entry.proc = p; entry.since = Date.now();
    state.services[name] = "starting";
    const out = (s) => String(s).split("\n").filter(Boolean).forEach((l) => console.log(`[${name}] ${l}`));
    p.stdout.on("data", out); p.stderr.on("data", out);
    p.on("error", (e) => { log(`${name} couldn't start:`, e.message); }); // "exit" follows and retries
    p.on("exit", (code, sig) => {
      entry.proc = null;
      if (entry.stopping) { state.services[name] = "stopped"; return; }
      entry.restarts += 1;
      state.services[name] = `stopped (exit ${code == null ? sig : code}), restarting`;
      log(`${name} stopped (${code == null ? sig : code}); restarting`);
      setTimeout(run, Math.min(30000, 1000 * 2 ** Math.min(entry.restarts, 5)));
    });
  };
  run();
  return entry;
}

function stopService(name) {
  const e = children[name];
  if (!e) return Promise.resolve();
  e.stopping = true;
  delete children[name];
  if (!e.proc) return Promise.resolve();
  return new Promise((resolve) => {
    const p = e.proc;
    const t = setTimeout(() => { try { p.kill("SIGKILL"); } catch { /* gone */ } }, 10000);
    p.once("exit", () => { clearTimeout(t); resolve(); });
    try { p.kill("SIGTERM"); } catch { resolve(); }
  });
}

function probe(url) {
  return new Promise((resolve) => {
    const r = http.get(url, { timeout: 2000 }, (res) => { res.resume(); resolve(res.statusCode < 500); });
    r.on("error", () => resolve(false)); r.on("timeout", () => { r.destroy(); resolve(false); });
  });
}
async function waitHealthy(name, spec, seconds = 90) {
  for (let i = 0; i < seconds; i++) {
    if (await probe(spec.health)) { state.services[name] = "running"; return true; }
    await new Promise((r) => setTimeout(r, 1000));
  }
  state.services[name] = "not answering";
  return false;
}

let starting = null;
async function startAll(logLine = log) {
  if (starting) return starting;
  starting = (async () => {
    state.phase = "starting";
    await Promise.all(Object.keys(children).map(stopService));
    const m = await db.migrate(cfg.db, path.join(ROOT, "db"), logLine);
    const files = db.migrationFiles(path.join(ROOT, "db"));
    state.migrations = { applied: files.length - (await db.pendingMigrations(cfg.db, path.join(ROOT, "db"))).pending.length, total: files.length, last: m.applied };
    await checkLicense();
    const specs = serviceSpecs();
    startService("api", specs.api);
    if (!(await waitHealthy("api", specs.api))) throw new Error("The Threadwire API didn't start. The container log has the reason.");
    startService("docs", specs.docs);
    if (!(await waitHealthy("docs", specs.docs))) throw new Error("The Docs service didn't start. The container log has the reason.");
    state.phase = "running"; state.error = "";
    logLine("Threadwire is running.");
  })().catch((e) => { state.phase = "error"; state.error = e.message; log("Start failed:", e.message); throw e; })
    .finally(() => { starting = null; });
  return starting;
}

/* ------------------------------ http helpers ------------------------------ */
const SEC_HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "SAMEORIGIN" };
function send(res, status, body, type = "text/html; charset=utf-8", extra = {}) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...SEC_HEADERS, ...extra });
  res.end(body);
}
const json = (res, status, obj) => send(res, status, JSON.stringify(obj), "application/json; charset=utf-8");
function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const parts = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error("Too large"), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on("end", () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString("utf8")) : {}); } catch { reject(Object.assign(new Error("That wasn't valid JSON."), { status: 400 })); } });
    req.on("error", reject);
  });
}

const HOP = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"]);
function proxy(req, res, port) {
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v;
  const fwd = req.headers["x-forwarded-for"];
  headers["x-forwarded-for"] = (fwd ? fwd + ", " : "") + (req.socket.remoteAddress || "");
  headers["x-forwarded-proto"] = req.headers["x-forwarded-proto"] || (/^https:/.test(cfg.site_url || "") ? "https" : "http");
  headers["x-forwarded-host"] = req.headers.host || "";
  const up = http.request({ host: "127.0.0.1", port, method: req.method, path: req.url, headers }, (ur) => {
    const h = {};
    for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) h[k] = v;
    res.writeHead(ur.statusCode, { ...h, ...SEC_HEADERS });
    ur.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) json(res, 502, { detail: "That part of Threadwire isn't answering right now. Give it a minute and try again." }); else res.destroy(); });
  req.pipe(up);
}

// Signed-in user, from the Threadwire API, using the caller's own cookie.
function whoIs(req) {
  return new Promise((resolve) => {
    const r = http.get({ host: "127.0.0.1", port: API_PORT, path: "/api/me", headers: { cookie: req.headers.cookie || "" }, timeout: 5000 }, (res) => {
      const parts = []; res.on("data", (c) => parts.push(c));
      res.on("end", () => { try { resolve(res.statusCode === 200 ? JSON.parse(Buffer.concat(parts).toString("utf8")) : null); } catch { resolve(null); } });
    });
    r.on("error", () => resolve(null)); r.on("timeout", () => { r.destroy(); resolve(null); });
  });
}

/* ------------------------------ static apps ------------------------------ */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8", ".mp4": "video/mp4", ".webm": "video/webm", ".wasm": "application/wasm" };
function serveStatic(req, res, product) {
  const root = path.join(ROOT, "web", product);
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return send(res, 400, "Bad address", "text/plain"); }
  let file = path.join(root, path.normalize(rel).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(root)) return send(res, 403, "Forbidden", "text/plain");
  let stat = null;
  try { stat = fs.statSync(file); if (stat.isDirectory()) { file = path.join(file, "index.html"); stat = fs.statSync(file); } } catch { stat = null; }
  if (!stat || path.extname(file) === ".map") {
    if (path.extname(rel)) return send(res, 404, "Not found", "text/plain");
    file = path.join(root, "index.html"); // the app handles its own routes
    try { stat = fs.statSync(file); } catch { return send(res, 503, pages.messagePage("Not installed", "This product's files are missing from the image."), undefined); }
  }
  const ext = path.extname(file).toLowerCase();
  const cache = /\/assets\//.test(file) ? "public, max-age=31536000, immutable" : "no-cache";
  res.writeHead(200, { "Content-Type": TYPES[ext] || "application/octet-stream", "Content-Length": stat.size, "Cache-Control": cache, ...SEC_HEADERS });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(file).pipe(res);
}

function productForHost(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  const urls = productUrls(cfg);
  for (const k of ["delivery", "workforce"]) {
    if (urls[k] && siteHost(urls[k]) === host) return k;
    if (host.split(".")[0] === k) return k;
  }
  return "doc";
}

// API paths by product. Docs needs sign-in, people and the portal; the rest of
// the main API belongs to Delivery Intelligence, except /api/workforce.
const DOC_API = [/^\/api\/doc(\/|$)/, /^\/api\/health$/, /^\/api\/me$/, /^\/api\/auth\//, /^\/api\/invites(\/|$|\?)/, /^\/api\/admin\/members(\/|$)/, /^\/api\/admin\/usage$/, /^\/api\/admin\/settings$/, /^\/api\/portal\//, /^\/api\/plan$/, /^\/api\/ai\/chat$/];
const NEVER_API = [/^\/api\/platform\//, /^\/api\/billing\//, /^\/api\/contact$/, /^\/api\/case-studies(\/|$)/];
const SIGN_IN_API = [/^\/api\/me$/, /^\/api\/auth\/login$/, /^\/api\/auth\/mfa\/verify$/, /^\/api\/auth\/logout$/, /^\/api\/health$/];
function apiProduct(p) {
  if (NEVER_API.some((r) => r.test(p))) return "never";
  if (DOC_API.some((r) => r.test(p))) return "doc";
  if (/^\/api\/workforce(\/|$)/.test(p)) return "workforce";
  return "delivery";
}

/* ------------------------------ install API ------------------------------ */
function checkDbInput(input, current) {
  const d = input || {};
  const out = { host: String(d.host || "").trim(), port: Number(d.port || 5432), database: String(d.database || "").trim(), user: String(d.user || "").trim(), password: d.password ? String(d.password) : (current && current.host === String(d.host || "").trim() ? current.password : ""), ssl: db.SSL_MODES.includes(d.ssl) ? d.ssl : "verify" };
  if (!out.host || !/^[A-Za-z0-9.-]+$/.test(out.host)) throw new Error("Enter the database host name.");
  if (!Number.isInteger(out.port) || out.port < 1 || out.port > 65535) throw new Error("The port must be a number like 5432.");
  if (!out.database || !/^[A-Za-z0-9_$-]+$/.test(out.database)) throw new Error("Enter the database name (letters, numbers and _ only).");
  if (!out.user) throw new Error("Enter the database user.");
  return out;
}
function checkSmtp(s, current = {}) {
  const x = s || {};
  return { host: String(x.host || "").trim(), port: Number(x.port || 587), user: String(x.user || "").trim(), pass: x.pass ? String(x.pass) : current.pass || "", from: String(x.from || "").trim() };
}
function licenseOrThrow(key, site) {
  const r = license.verify(key, { siteHost: siteHost(site) });
  if (!r.ok) throw Object.assign(new Error((license.REASONS[r.reason] || r.reason) + (r.license && r.reason === "wrong_site" ? ` It's for ${r.license.site}.` : "")), { status: 400 });
  if (!r.license.products.includes("doc")) throw Object.assign(new Error("This license doesn't include Threadwire Docs."), { status: 400 });
  return r;
}

async function installApi(req, res, p) {
  const code = setupCode();
  const setupAllowed = () => !cfg.setup_done || state.userCount === 0;
  try {
    if (p === "/install/api/public" && req.method === "GET") {
      const l = state.lic.license;
      return json(res, 200, {
        self_hosted: true, version: VERSION, phase: state.phase, licensed: state.lic.ok, reason: state.lic.ok ? null : state.lic.message,
        products: { doc: licensed("doc"), delivery: licensed("delivery"), workforce: licensed("workforce") },
        expires: l ? l.expires : null, days_left: l ? l.days_left : null, urls: productUrls(cfg),
      });
    }
    if (p.startsWith("/install/api/setup/")) {
      if (!setupAllowed()) return json(res, 403, { detail: "Setup is finished. Use Install settings instead." });
      if (!sameText(req.headers["x-setup-code"], code)) return json(res, 403, { detail: "That setup code isn't right. Copy it from the container's log." });
      const body = req.method === "POST" ? await readBody(req) : {};
      if (p === "/install/api/setup/hello") return json(res, 200, { ok: true, next: cfg.setup_done ? "admin" : "license" });
      if (cfg.setup_done) return json(res, 409, { detail: "Threadwire is already installed. Create the first admin." });
      if (p === "/install/api/setup/license") { const r = licenseOrThrow(body.key, null); return json(res, 200, { license: r.license }); }
      if (p === "/install/api/setup/site") { const site = normalizeSite(body.site_url); licenseOrThrow(body.key, site); return json(res, 200, { site_url: site }); }
      if (p === "/install/api/setup/test-db") { const d = checkDbInput(body.db); return json(res, 200, { info: await db.inspect(d) }); }
      if (p === "/install/api/setup/install") {
        const site = normalizeSite(body.site_url);
        licenseOrThrow(body.key, site);
        const d = cfg.db.from_env ? cfg.db : checkDbInput(body.db);
        const info = await db.inspect(d);
        if (info.pgcrypto === "missing") throw new Error("The pgcrypto extension isn't available on this database server.");
        const lines = [];
        cfg = { ...cfg, license_key: String(body.key).replace(/\s+/g, ""), site_url: site, db: d, smtp: checkSmtp(body.smtp), secret_key: cfg.secret_key || crypto.randomBytes(32).toString("base64"), setup_done: true, installed_at: new Date().toISOString(), installed_version: VERSION };
        saveConfig(cfg);
        try { await startAll((l) => { lines.push(l); log(l); }); } catch (e) { return json(res, 500, { detail: e.message, log: lines }); }
        state.userCount = await db.userCount(cfg.db).catch(() => 0);
        return json(res, 200, { ok: true, log: lines });
      }
      return json(res, 404, { detail: "Not found" });
    }
    if (p.startsWith("/install/api/admin/")) {
      const me = await whoIs(req);
      if (!me) return json(res, 401, { detail: "Sign in first." });
      if (me.role !== "org_admin" && me.role !== "superadmin") return json(res, 403, { detail: "Only your Threadwire admins can change install settings." });
      if (p === "/install/api/admin/status") {
        const warnings = [];
        const l = state.lic.license;
        if (state.lic.ok && l.days_left <= 30) warnings.push(`The license ends on ${l.expires}, in ${l.days_left} days. Ask Threadwire for a renewed key.`);
        if (l && l.users && state.staff > l.users) warnings.push(`There are ${state.staff} active staff accounts and the license covers ${l.users}.`);
        if (state.phase === "error") warnings.push(state.error);
        return json(res, 200, {
          you: me.email, version: VERSION, install_id: state.installId, license: { ok: state.lic.ok, message: state.lic.message, license: l || null },
          staff: state.staff, warnings, phase: state.phase, services: state.services, migrations: state.migrations,
          db: { host: cfg.db.host, port: cfg.db.port || 5432, database: cfg.db.database, user: cfg.db.user, ssl: cfg.db.ssl || "verify", from_env: Boolean(cfg.db.from_env) },
          smtp: { host: cfg.smtp.host, port: cfg.smtp.port, user: cfg.smtp.user, from: cfg.smtp.from }, site_url: cfg.site_url, urls: productUrls(cfg),
        });
      }
      if (req.method !== "POST") return json(res, 405, { detail: "Use POST." });
      const body = await readBody(req);
      if (p === "/install/api/admin/license") {
        if (process.env.TW_LICENSE_KEY) throw new Error("The license key is set by the TW_LICENSE_KEY setting on the container, so change it there.");
        const r = licenseOrThrow(body.key, cfg.site_url);
        cfg = { ...cfg, license_key: String(body.key).replace(/\s+/g, "") }; saveConfig(cfg);
        log("New license in use:", r.license.id, r.license.products.join(","), "through", r.license.expires);
        await checkLicense(); startAll().catch(() => {});
        return json(res, 200, { ok: true, license: state.lic.license });
      }
      if (p === "/install/api/admin/test-db") { const d = checkDbInput(body.db, cfg.db); return json(res, 200, { info: await db.inspect(d) }); }
      if (p === "/install/api/admin/db") {
        if (cfg.db.from_env) throw new Error("The database is set by DATABASE_URL on the container, so change it there.");
        const d = checkDbInput(body.db, cfg.db);
        const info = await db.inspect(d);
        if (info.pgcrypto === "missing") throw new Error("The pgcrypto extension isn't available on that database server.");
        const old = cfg.db;
        cfg = { ...cfg, db: d }; saveConfig(cfg);
        try { await startAll(); } catch (e) { cfg = { ...cfg, db: old }; saveConfig(cfg); startAll().catch(() => {}); throw new Error("Switching didn't work, so the old database is back in use. " + e.message); }
        return json(res, 200, { ok: true });
      }
      if (p === "/install/api/admin/smtp") { cfg = { ...cfg, smtp: checkSmtp(body, cfg.smtp) }; saveConfig(cfg); startAll().catch(() => {}); return json(res, 200, { ok: true }); }
      if (p === "/install/api/admin/restart") { await startAll(); return json(res, 200, { ok: true }); }
      return json(res, 404, { detail: "Not found" });
    }
    return json(res, 404, { detail: "Not found" });
  } catch (e) {
    return json(res, e.status || 400, { detail: e.message });
  }
}

/* ------------------------------ router ------------------------------ */
async function handle(req, res) {
  const p = (req.url || "/").split("?")[0];
  if (p === "/healthz") return json(res, state.phase === "running" || state.phase === "setup" ? 200 : 503, { phase: state.phase, version: VERSION, licensed: state.lic.ok });
  if (p.startsWith("/install/api/")) return installApi(req, res, p);

  if (state.phase === "setup" || (cfg.setup_done && state.userCount === 0 && (p === "/install" || p === "/install/"))) {
    if (p === "/api/auth/register" || p === "/api/auth/mfa/verify") return firstAdmin(req, res, p);
    if (p === "/install" || p === "/install/") return send(res, 200, pages.setupPage({ version: VERSION, needsAdminOnly: cfg.setup_done, siteGuess: guessSite(req) }));
    if (state.phase === "setup") return send(res, 302, "", "text/plain", { Location: "/install/" });
  }
  if (p === "/install" || p === "/install/") return send(res, 200, pages.adminPage({ version: VERSION }));
  if (state.phase === "starting") return p.startsWith("/api/") ? json(res, 503, { detail: "Threadwire is starting. Give it a minute." }) : send(res, 503, pages.messagePage("Threadwire is starting", "This takes about a minute after an update. The page will work once it's done."), undefined, { "Retry-After": "15" });
  if (state.phase === "error" && !children.api) return p.startsWith("/api/") ? json(res, 503, { detail: state.error }) : send(res, 503, pages.messagePage("Threadwire didn't start", state.error));
  if (state.userCount === 0 && p === "/api/auth/register") return firstAdmin(req, res, p);

  const docsUrl = productUrls(cfg).doc || "/";
  if (p.startsWith("/api/")) {
    if (!state.lic.ok && !SIGN_IN_API.some((r) => r.test(p))) return json(res, 402, { detail: state.lic.message || "The Threadwire license isn't active." });
    if (p === "/api/auth/register") return json(res, 403, { detail: "New accounts join by invite from your Threadwire admin." });
    if (SIGN_IN_API.some((r) => r.test(p))) return proxy(req, res, API_PORT); // admins can sign in to renew
    const owner = apiProduct(p);
    if (owner === "never") return json(res, 404, { detail: "Not available in this install." });
    if (!licensed(owner)) return json(res, 402, { detail: `${pages.TEASERS[owner].name} isn't part of this install's license.`, product: owner, locked: true });
    return proxy(req, res, p.startsWith("/api/doc") ? DOC_PORT : API_PORT);
  }
  if (!state.lic.ok) return send(res, 402, pages.blockedPage(state.lic.message, docsUrl));
  const product = productForHost(req);
  if (!licensed(product)) return send(res, 402, pages.lockedPage(product, docsUrl));
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "Method not allowed", "text/plain");
  return serveStatic(req, res, product);
}

function guessSite(req) {
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  return host ? proto + "://" + host + "/" : "";
}

// The first admin signs up through the setup page only, with the setup code,
// and only while the install has no accounts at all.
async function firstAdmin(req, res, p) {
  if (!cfg.setup_done || !children.api) return json(res, 409, { detail: "Finish installing first." });
  if (p === "/api/auth/register") {
    if (!sameText(req.headers["x-setup-code"], setupCode())) return json(res, 403, { detail: "New accounts join by invite from your Threadwire admin." });
    state.userCount = await db.userCount(cfg.db).catch(() => 1);
    if (state.userCount > 0) return json(res, 403, { detail: "This install already has an admin. Sign in, or ask them for an invite." });
  }
  res.on("finish", () => { db.userCount(cfg.db).then((n) => { state.userCount = n; }).catch(() => {}); });
  return proxy(req, res, API_PORT);
}

/* ------------------------------ start ------------------------------ */
async function boot() {
  log(`Threadwire private install ${VERSION}`);
  if (!license.publicKeyB64()) log("WARNING: this image has no license check key, so no license will be accepted.");
  state.userCount = 0;
  if (!cfg.setup_done) {
    const code = setupCode();
    log("Not set up yet. Open this server's address in a browser and go to /install/");
    log("Setup code: " + code);
  } else {
    try {
      await startAll();
      state.userCount = await db.userCount(cfg.db).catch(() => 1);
      if (state.userCount === 0) log("No accounts yet. Open /install/ and enter the setup code to create the first admin. Setup code: " + setupCode());
    } catch { /* state.error is shown on the pages; hourly check retries */ }
  }
  setInterval(async () => {
    if (!cfg.setup_done) return;
    if (state.phase === "error") { startAll().catch(() => {}); return; }
    if (await checkLicense().catch(() => false)) startAll().catch(() => {}); // products changed: restart so the API sees them
  }, Number(process.env.TW_LICENSE_CHECK_MS || HOUR)).unref();
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { log("request failed", e.message); if (!res.headersSent) json(res, 500, { detail: "Something went wrong." }); }); });
server.headersTimeout = 65000; server.requestTimeout = 0; // big uploads stream through
const stop = async () => { log("Stopping"); server.close(); await Promise.all(Object.keys(children).map(stopService)); process.exit(0); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);

function start() {
  server.listen(PORT, process.env.TW_LISTEN_HOST || "0.0.0.0", () => { log("Listening on port " + PORT); boot(); });
}
module.exports = { apiProduct, productUrls, normalizeSite, server, state, start };
