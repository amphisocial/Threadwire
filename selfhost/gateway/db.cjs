"use strict";
/* Database access for the install gateway, through the psql client that ships
   in the image. The gateway only checks connections, applies migrations and
   keeps one bookkeeping row; the apps open their own connections. */
const { execFile } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SSL_MODES = ["verify", "require", "disable"];

// psql takes everything from PG* variables, so the password never appears in
// a process list.
function pgEnv(db) {
  const env = { ...process.env, PGCONNECT_TIMEOUT: "8", PGAPPNAME: "threadwire-install" };
  env.PGHOST = db.host; env.PGPORT = String(db.port || 5432); env.PGDATABASE = db.database;
  env.PGUSER = db.user; env.PGPASSWORD = db.password || "";
  const mode = db.ssl || "verify";
  env.PGSSLMODE = mode === "verify" ? "verify-full" : mode;
  if (mode === "verify") env.PGSSLROOTCERT = db.ca_file || process.env.TW_DB_CA_FILE || "/app/certs/rds-global-bundle.pem";
  return env;
}

// Connection strings for the two apps. asyncpg (the main API) and node-pg
// (Docs) spell "encrypted but not verified" differently.
function urlFor(db, client) {
  const auth = encodeURIComponent(db.user) + (db.password ? ":" + encodeURIComponent(db.password) : "");
  const base = `postgresql://${auth}@${db.host}:${db.port || 5432}/${encodeURIComponent(db.database)}`;
  const mode = db.ssl || "verify";
  const ca = db.ca_file || process.env.TW_DB_CA_FILE || "/app/certs/rds-global-bundle.pem";
  if (mode === "verify") return base + "?sslmode=verify-full&sslrootcert=" + encodeURIComponent(ca);
  if (mode === "require") return base + "?sslmode=" + (client === "node" ? "no-verify" : "require");
  return base + "?sslmode=disable";
}

function psql(db, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.env.TW_PSQL || "psql", ["-X", "-v", "ON_ERROR_STOP=1", ...args], { env: pgEnv(db), maxBuffer: 16 * 1024 * 1024, timeout: 30 * 60 * 1000 }, (err, stdout, stderr) => {
      if (err) {
        const msg = String(stderr || err.message).split("\n").filter((l) => l.trim() && !/^psql:.*NOTICE/.test(l)).slice(-4).join("\n");
        reject(new Error(cleanError(msg)));
      } else resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
    if (input != null) { child.stdin.end(input); }
  });
}

// Turns psql's wording into something an admin can act on, and never echoes a password.
function cleanError(msg) {
  const m = String(msg || "");
  if (/password authentication failed/i.test(m)) return "The database turned down that user name or password.";
  if (/could not translate host name|Name or service not known|nodename nor servname/i.test(m)) return "That database host name can't be found from this server.";
  if (/timeout expired|Connection timed out/i.test(m)) return "The database didn't answer. Check the host, the port and that its security group lets this server in.";
  if (/Connection refused/i.test(m)) return "Nothing is listening on that host and port.";
  if (/database ".*" does not exist/i.test(m)) return "That database doesn't exist on the server. Create it first, or use another name.";
  if (/certificate verify failed|self[- ]signed certificate|root certificate file .* does not exist|SSL error/i.test(m)) return "The database's certificate couldn't be checked. For Amazon RDS keep \"Verify with Amazon RDS certificates\"; for another server pick \"Encrypt, don't verify\".";
  if (/server does not support SSL/i.test(m)) return "This database doesn't accept encrypted connections. Pick \"No encryption\" only if it's on a private network.";
  return m.replace(/password=\S+/gi, "password=***").slice(0, 500);
}

async function query(db, sql) {
  const { stdout } = await psql(db, ["-A", "-t", "-q", "-F", "\t", "-c", sql]);
  return stdout.split("\n").filter((l) => l.length).map((l) => l.split("\t"));
}

// A quick look at the database before anything is written to it.
async function inspect(db) {
  const rows = await query(db, "SELECT current_setting('server_version'), current_user, "
    + "(SELECT count(*) FROM information_schema.tables WHERE table_schema='public'), "
    + "(to_regclass('public.tw_schema_migrations') IS NOT NULL), "
    + "(SELECT count(*) FROM pg_available_extensions WHERE name='pgcrypto'), "
    + "(SELECT count(*) FROM pg_extension WHERE extname='pgcrypto')");
  const [version, user, tables, ours, cryptoAvail, cryptoOn] = rows[0] || [];
  return {
    version, user, tables: Number(tables || 0), threadwire: ours === "t",
    pgcrypto: cryptoOn === "1" ? "installed" : cryptoAvail === "1" ? "available" : "missing",
  };
}

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");

// db/schema.sql first, then db/migrations/*.sql in name order. Each file runs
// once, in its own transaction, and is recorded with its checksum. A file whose
// checksum changed in a later release runs again (the files are written to be
// safe to re-run). An advisory lock stops two starting containers racing.
function migrationFiles(dir) {
  const files = [];
  const schema = path.join(dir, "schema.sql");
  if (fs.existsSync(schema)) files.push({ name: "000_schema.sql", file: schema });
  const mdir = path.join(dir, "migrations");
  if (fs.existsSync(mdir)) {
    for (const f of fs.readdirSync(mdir).filter((x) => x.endsWith(".sql")).sort()) files.push({ name: f, file: path.join(mdir, f) });
  }
  return files.map((x) => ({ ...x, sha: sha(fs.readFileSync(x.file)) }));
}

const LOCK = 74231017; // any fixed number; only this installer uses it
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";

async function pendingMigrations(db, dir) {
  const files = migrationFiles(dir);
  let done = new Map();
  const has = await query(db, "SELECT to_regclass('public.tw_schema_migrations') IS NOT NULL");
  if (has[0] && has[0][0] === "t") {
    for (const [name, s] of await query(db, "SELECT name, sha256 FROM tw_schema_migrations")) done.set(name, s);
  }
  return { files, pending: files.filter((f) => done.get(f.name) !== f.sha) };
}

async function migrate(db, dir, log = () => {}) {
  const { files, pending } = await pendingMigrations(db, dir);
  if (!pending.length) { log(`Database is up to date (${files.length} steps).`); return { applied: [], total: files.length }; }
  const lines = [
    "\\set QUIET on",
    "SET client_min_messages = warning;",
    `SELECT pg_advisory_lock(${LOCK});`,
    "CREATE TABLE IF NOT EXISTS tw_schema_migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());",
  ];
  for (const f of pending) {
    lines.push(`\\echo applying ${f.name}`, "BEGIN;", `\\i ${f.file}`,
      `INSERT INTO tw_schema_migrations (name, sha256) VALUES (${lit(f.name)}, ${lit(f.sha)}) ON CONFLICT (name) DO UPDATE SET sha256 = EXCLUDED.sha256, applied_at = now();`,
      "COMMIT;");
  }
  lines.push(`SELECT pg_advisory_unlock(${LOCK});`);
  const script = path.join(os.tmpdir(), "tw-migrate-" + process.pid + ".sql");
  fs.writeFileSync(script, lines.join("\n") + "\n", { mode: 0o600 });
  try {
    const { stdout } = await psql(db, ["-q", "-f", script]);
    for (const l of stdout.split("\n")) if (l.startsWith("applying ")) log("  " + l);
  } finally { fs.rmSync(script, { force: true }); }
  log(`Applied ${pending.length} database step(s).`);
  return { applied: pending.map((f) => f.name), total: files.length };
}

// One bookkeeping row: the install's id and the latest time it has seen, so a
// clock wound back to stretch a license shows up.
async function touchInstall(db, nowMs, licenseId) {
  const iso = new Date(nowMs).toISOString();
  const rows = await query(db, "INSERT INTO tw_install (id, last_seen, license_id) VALUES (1, " + lit(iso) + ", " + lit(licenseId || "") + ") "
    + "ON CONFLICT (id) DO UPDATE SET last_seen = GREATEST(tw_install.last_seen, EXCLUDED.last_seen), license_id = EXCLUDED.license_id "
    + "RETURNING install_id, extract(epoch from last_seen) * 1000, extract(epoch from now()) * 1000");
  const [installId, lastSeen, dbNow] = rows[0] || [];
  return { installId, lastSeen: Number(lastSeen), dbNow: Number(dbNow) };
}

async function countStaff(db) {
  const rows = await query(db, "SELECT count(*) FROM users WHERE is_active AND approval_status = 'approved' AND portal_customer IS NULL AND role <> 'superadmin'");
  return Number((rows[0] || [])[0] || 0);
}

async function userCount(db) {
  const rows = await query(db, "SELECT count(*) FROM users");
  return Number((rows[0] || [])[0] || 0);
}

module.exports = { SSL_MODES, pgEnv, urlFor, psql, query, inspect, migrationFiles, pendingMigrations, migrate, touchInstall, countStaff, userCount, cleanError };
