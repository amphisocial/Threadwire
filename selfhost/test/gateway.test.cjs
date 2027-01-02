"use strict";
/* End-to-end test of the private-install gateway against a real Postgres,
   with small stand-ins for the two services it starts.

   TW_TEST_PG=postgres://user@127.0.0.1:5432/postgres node --test selfhost/test/
   The test makes and drops its own database. Skipped without TW_TEST_PG. */
const test = require("node:test");
const assert = require("node:assert");
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const license = require("../gateway/license.cjs");

const PG = process.env.TW_TEST_PG;
const REPO = path.resolve(__dirname, "../..");
const CODE = "TEST-CODE-0001";

function request(port, method, p, { host = "docs.example.test", body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const r = http.request({ host: "127.0.0.1", port, method, path: p, headers: { host, ...(data ? { "content-type": "application/json", "content-length": data.length } : {}), ...headers } }, (res) => {
      const parts = []; res.on("data", (c) => parts.push(c));
      res.on("end", () => { const text = Buffer.concat(parts).toString("utf8"); let json = null; try { json = JSON.parse(text); } catch { /* html */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    r.on("error", reject); if (data) r.write(data); r.end();
  });
}
const freePort = () => new Promise((resolve) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

test("private install gateway", { skip: !PG && "set TW_TEST_PG to run" }, async (t) => {
  const base = new URL(PG);
  const dbName = "tw_gateway_test_" + process.pid;
  const admin = (sql) => execFileSync("psql", ["-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", sql], { env: { ...process.env, PGHOST: base.hostname, PGPORT: base.port || "5432", PGUSER: decodeURIComponent(base.username), PGPASSWORD: decodeURIComponent(base.password), PGDATABASE: base.pathname.slice(1) || "postgres" } }).toString();
  const inDb = (sql) => execFileSync("psql", ["-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-c", sql], { env: { ...process.env, PGHOST: base.hostname, PGPORT: base.port || "5432", PGUSER: decodeURIComponent(base.username), PGPASSWORD: decodeURIComponent(base.password), PGDATABASE: dbName } }).toString().trim();
  admin(`CREATE DATABASE ${dbName}`);

  const keys = license.generateKeyPair();
  const key = (o) => license.sign({ customer: "Example Co", issued: day(-1), expires: day(90), ...o }, keys.privateKey);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tw-gw-"));
  const root = path.join(tmp, "app"); const data = path.join(tmp, "data");
  fs.mkdirSync(path.join(root, "backend"), { recursive: true }); fs.mkdirSync(path.join(root, "docs")); fs.symlinkSync(path.join(REPO, "db"), path.join(root, "db"));
  for (const p of ["doc", "delivery", "workforce"]) { fs.mkdirSync(path.join(root, "web", p, "assets"), { recursive: true }); fs.writeFileSync(path.join(root, "web", p, "index.html"), `<p>${p} app</p>`); }
  fs.writeFileSync(path.join(root, "web", "doc", "assets", "app.js.map"), "secret map");

  const [port, apiPort, docPort] = [await freePort(), await freePort(), await freePort()];
  const stub = path.join(__dirname, "stub-service.cjs");
  let gw = null;
  const startGateway = async () => {
    gw = spawn(process.execPath, [path.join(REPO, "selfhost/gateway/index.cjs")], {
      env: { ...process.env, PORT: String(port), TW_LISTEN_HOST: "127.0.0.1", TW_API_PORT: String(apiPort), TW_DOC_PORT: String(docPort), TW_APP_ROOT: root, TW_DATA_DIR: data,
        TW_LICENSE_PUBLIC_KEY: keys.publicKey, TW_SETUP_CODE: CODE, TW_LICENSE_CHECK_MS: "60000",
        TW_API_CMD: JSON.stringify([process.execPath, stub, "api"]), TW_DOC_CMD: JSON.stringify([process.execPath, stub, "docs"]) },
      stdio: ["ignore", "pipe", "pipe"] });
    gw.log = ""; gw.stdout.on("data", (c) => { gw.log += c; }); gw.stderr.on("data", (c) => { gw.log += c; });
    for (let i = 0; i < 100; i++) { try { const r = await request(port, "GET", "/healthz"); if (r.status === 200 || /error|starting/.test(r.json && r.json.phase)) { if (r.json.phase !== "starting") return r; } } catch { /* not yet */ } await sleep(200); }
    throw new Error("gateway didn't start:\n" + gw.log);
  };
  const stopGateway = () => new Promise((resolve) => { if (!gw || gw.exitCode !== null) return resolve(); gw.once("exit", resolve); gw.kill("SIGTERM"); });
  t.after(async () => { await stopGateway(); try { admin(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`); } catch { /* left for a human */ } fs.rmSync(tmp, { recursive: true, force: true }); });

  const dbForm = { host: base.hostname, port: Number(base.port || 5432), database: dbName, user: decodeURIComponent(base.username), password: decodeURIComponent(base.password), ssl: "disable" };
  const S = { "x-setup-code": CODE };

  await startGateway();

  await t.test("a new install sends everyone to setup", async () => {
    assert.equal((await request(port, "GET", "/")).headers.location, "/install/");
    assert.match((await request(port, "GET", "/install/")).text, /setup code/i);
    assert.equal((await request(port, "POST", "/install/api/setup/hello", { headers: { "x-setup-code": "WRONG" } })).status, 403);
    assert.equal((await request(port, "POST", "/install/api/setup/hello", { headers: S })).status, 200);
  });

  await t.test("setup checks the license and the site", async () => {
    const bad = await request(port, "POST", "/install/api/setup/license", { headers: S, body: { key: key({ products: ["doc"] }).slice(0, -3) + "AAA" } });
    assert.equal(bad.status, 400); assert.match(bad.json.detail, /wasn't issued by Threadwire/);
    const other = license.sign({ customer: "X", expires: day(30), products: ["doc"] }, license.generateKeyPair().privateKey);
    assert.equal((await request(port, "POST", "/install/api/setup/license", { headers: S, body: { key: other } })).status, 400);
    const noDocs = await request(port, "POST", "/install/api/setup/license", { headers: S, body: { key: key({ products: ["delivery"] }) } });
    assert.match(noDocs.json.detail, /doesn't include Threadwire Docs/);
    const ok = await request(port, "POST", "/install/api/setup/license", { headers: S, body: { key: key({ products: ["doc"] }) } });
    assert.equal(ok.status, 200); assert.equal(ok.json.license.customer, "Example Co");
    const site = await request(port, "POST", "/install/api/setup/site", { headers: S, body: { key: key({ products: ["doc"], site: "docs.example.test" }), site_url: "https://other.example.test" } });
    assert.match(site.json.detail, /another site address/);
  });

  await t.test("setup tests the database and installs every table", async () => {
    const info = await request(port, "POST", "/install/api/setup/test-db", { headers: S, body: { db: dbForm } });
    assert.equal(info.status, 200, info.text); assert.equal(info.json.info.threadwire, false);
    const wrong = await request(port, "POST", "/install/api/setup/test-db", { headers: S, body: { db: { ...dbForm, database: "no_such_db_here" } } });
    assert.equal(wrong.status, 400);
    const inst = await request(port, "POST", "/install/api/setup/install", { headers: S, body: { key: key({ products: ["doc"], site: "docs.example.test" }), site_url: "http://docs.example.test/", db: dbForm, smtp: {} } });
    assert.equal(inst.status, 200, inst.text + gw.log);
    const files = fs.readdirSync(path.join(REPO, "db/migrations")).filter((f) => f.endsWith(".sql")).length + 1;
    assert.equal(Number(inDb("SELECT count(*) FROM tw_schema_migrations")), files);
    assert.equal(inDb("SELECT to_regclass('public.licenses_issued') IS NOT NULL"), "t");
    const cfg = JSON.parse(fs.readFileSync(path.join(data, "config.json"), "utf8"));
    assert.ok(cfg.secret_key && cfg.setup_done);
    assert.equal(fs.statSync(path.join(data, "config.json")).mode & 0o077, 0, "config.json is private");
  });

  await t.test("the first admin needs the setup code, and only while there are no accounts", async () => {
    assert.equal((await request(port, "POST", "/api/auth/register", { body: { email: "a@example.test" } })).status, 403);
    const r = await request(port, "POST", "/api/auth/register", { headers: S, body: { email: "a@example.test" } });
    assert.equal(r.status, 200); assert.equal(r.json.kind, "api");
    inDb("WITH o AS (INSERT INTO organizations (legal_name, normalized_name) VALUES ('Example Co', 'example co') RETURNING id) INSERT INTO users (org_id, email, full_name, password_hash, role) SELECT id, 'a@example.test', 'A', 'x', 'org_admin' FROM o");
    const again = await request(port, "POST", "/api/auth/register", { headers: S, body: { email: "b@example.test" } });
    assert.equal(again.status, 403);
    assert.equal((await request(port, "POST", "/install/api/setup/hello", { headers: S })).status, 403, "setup closes once there's an admin");
  });

  await t.test("Docs runs, the other products are locked", async () => {
    assert.match((await request(port, "GET", "/")).text, /doc app/);
    assert.match((await request(port, "GET", "/browse/some/route")).text, /doc app/);
    assert.equal((await request(port, "GET", "/assets/app.js.map")).status, 404, "source maps aren't served");
    const di = await request(port, "GET", "/", { host: "delivery.example.test" });
    assert.equal(di.status, 402); assert.match(di.text, /Delivery Intelligence/);
    const wf = await request(port, "GET", "/", { host: "workforce.example.test" });
    assert.equal(wf.status, 402); assert.match(wf.text, /Workforce Management/);
    assert.equal((await request(port, "GET", "/api/doc/vaults")).json.kind, "docs");
    assert.equal((await request(port, "GET", "/api/invites")).json.kind, "api");
    const p = await request(port, "GET", "/api/projects");
    assert.equal(p.status, 402); assert.equal(p.json.product, "delivery");
    assert.equal((await request(port, "GET", "/api/workforce/people")).json.product, "workforce");
    assert.equal((await request(port, "GET", "/api/platform/orgs")).status, 404);
    const pub = await request(port, "GET", "/install/api/public");
    assert.deepEqual(pub.json.products, { doc: true, delivery: false, workforce: false });
    assert.equal((await request(port, "GET", "/api/_env")).status, 402, "unknown API paths count as Delivery Intelligence");
  });

  await t.test("only a signed-in admin changes install settings", async () => {
    assert.equal((await request(port, "GET", "/install/api/admin/status")).status, 401);
    const st = await request(port, "GET", "/install/api/admin/status", { headers: { cookie: "tw_test=admin" } });
    assert.equal(st.status, 200); assert.equal(st.json.license.license.customer, "Example Co");
    assert.equal(st.json.db.password, undefined, "the database password never leaves the server");
    assert.match((await request(port, "GET", "/install/")).text, /Install settings/);
  });

  await t.test("a new key turns on Delivery Intelligence", async () => {
    const r = await request(port, "POST", "/install/api/admin/license", { headers: { cookie: "tw_test=admin" }, body: { key: key({ products: ["doc", "delivery"], site: "docs.example.test", users: 50 }) } });
    assert.equal(r.status, 200, r.text);
    for (let i = 0; i < 50; i++) { const h = await request(port, "GET", "/healthz"); if (h.json && h.json.phase === "running") break; await sleep(200); }
    assert.match((await request(port, "GET", "/", { host: "delivery.example.test" })).text, /delivery app/);
    assert.equal((await request(port, "GET", "/api/projects")).json.kind, "api");
    const env = (await request(port, "GET", "/api/_env")).json;
    assert.equal(env.products, "delivery"); assert.equal(env.self_hosted, "1"); assert.equal(env.cookie_domain, ".example.test"); assert.equal(env.db, true);
    assert.equal((await request(port, "GET", "/", { host: "workforce.example.test" })).status, 402);
  });

  await t.test("a restart keeps settings and finds the database up to date", async () => {
    await stopGateway(); await startGateway();
    assert.match(gw.log, /Database is up to date/);
    assert.match((await request(port, "GET", "/")).text, /doc app/);
  });

  await t.test("everything stops once the license ends, except install settings", async () => {
    await stopGateway();
    const cfgFile = path.join(data, "config.json");
    const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
    cfg.license_key = license.sign({ customer: "Example Co", issued: day(-60), expires: day(-2), products: ["doc"] }, keys.privateKey);
    fs.writeFileSync(cfgFile, JSON.stringify(cfg));
    await startGateway();
    const home = await request(port, "GET", "/");
    assert.equal(home.status, 402); assert.match(home.text, /paused/i);
    assert.equal((await request(port, "GET", "/api/doc/vaults")).status, 402);
    assert.equal((await request(port, "GET", "/api/me", { headers: { cookie: "tw_test=admin" } })).status, 200, "admins can still sign in");
    assert.equal((await request(port, "GET", "/install/")).status, 200);
    const renew = await request(port, "POST", "/install/api/admin/license", { headers: { cookie: "tw_test=admin" }, body: { key: key({ products: ["doc"] }) } });
    assert.equal(renew.status, 200);
    for (let i = 0; i < 50; i++) { const h = await request(port, "GET", "/healthz"); if (h.json && h.json.phase === "running" && h.json.licensed) break; await sleep(200); }
    assert.match((await request(port, "GET", "/")).text, /doc app/);
  });

  await t.test("winding back the clock doesn't stretch a license", async () => {
    await stopGateway();
    inDb(`UPDATE tw_install SET last_seen = '${day(400)}T00:00:00Z'`);
    await startGateway();
    assert.equal((await request(port, "GET", "/")).status, 402);
  });
});
