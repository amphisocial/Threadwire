"use strict";
/* The install's own pages: first-run setup, the install admin page, the page a
   locked product shows, and the page shown when the license has run out.
   Plain HTML and a little script; no fonts or files from outside the install. */

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const CSS = `
*{box-sizing:border-box}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Inter,sans-serif;background:#F4F6FA;color:#13233A}
a{color:#0B7A6E}.wrap{max-width:720px;margin:0 auto;padding:36px 20px 80px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px;margin-bottom:22px}
.mark{width:30px;height:30px;border-radius:8px;background:#13233A;color:#fff;display:grid;place-items:center;font-weight:700}
.card{background:#fff;border:1px solid #DCE3EC;border-radius:14px;padding:22px 24px;margin-bottom:16px}
h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:0 0 10px}p{margin:0 0 12px}
.mute{color:#4A5868}.small{font-size:12.5px}label{display:block;font-size:12.5px;color:#4A5868;margin:10px 0 4px}
input,select,textarea{width:100%;font:inherit;padding:9px 11px;border:1px solid #CDD4DC;border-radius:9px;background:#fff;color:#13233A}
textarea{min-height:88px;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px}
.row{display:flex;gap:12px}.row>*{flex:1}
.btn{display:inline-block;font:inherit;font-weight:600;border:1px solid #13233A;background:#13233A;color:#fff;border-radius:9px;padding:9px 16px;cursor:pointer;text-decoration:none}
.btn.g{background:#fff;color:#13233A;border-color:#CDD4DC}.btn:disabled{opacity:.55;cursor:default}
.ok{color:#1E7A4C}.bad{color:#B4363F}.warn{color:#8A5D12}
.msg{margin-top:12px;font-size:13px;white-space:pre-wrap}
.kv{display:grid;grid-template-columns:170px 1fr;gap:6px 14px;font-size:13.5px}.kv div:nth-child(odd){color:#4A5868}
.chip{display:inline-block;padding:2px 9px;border-radius:99px;background:#EEF1F4;font-size:12px;margin-right:6px}
.chip.on{background:#DDF1EC;color:#075E55}.chip.off{background:#F3E6E6;color:#8A2B32}
pre{background:#0F1B2B;color:#D6E2F0;padding:12px;border-radius:9px;font-size:12px;overflow:auto;max-height:260px;white-space:pre-wrap}
.steps{display:flex;gap:8px;margin-bottom:16px;flex-wrap:wrap}.steps span{font-size:12px;padding:3px 10px;border-radius:99px;background:#E6EAF0;color:#4A5868}.steps span.on{background:#13233A;color:#fff}
.hide{display:none}
`;

function shell(title, body, script = "") {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><style>${CSS}</style></head>
<body><div class="wrap"><div class="brand"><span class="mark">T</span>Threadwire</div>${body}</div>
${script ? `<script>${script}</script>` : ""}</body></html>`;
}

// Shared browser helpers for the setup and admin pages.
const CLIENT = `
const $ = (id) => document.getElementById(id);
const show = (id, on) => $(id).classList.toggle("hide", !on);
async function call(url, body, extra) {
  const r = await fetch(url, { method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: Object.assign({ "Content-Type": "application/json" }, extra || {}), body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const d = j.detail; throw Object.assign(new Error(typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg || "").join(" ") : "That didn't work (" + r.status + ")."), { status: r.status, body: j }); }
  return j;
}
function say(id, text, tone) { const el = $(id); el.textContent = text || ""; el.className = "msg " + (tone || ""); }
function dbForm(prefix) {
  return { host: $(prefix + "host").value.trim(), port: Number($(prefix + "port").value || 5432), database: $(prefix + "database").value.trim(),
    user: $(prefix + "user").value.trim(), password: $(prefix + "password").value, ssl: $(prefix + "ssl").value };
}
function licText(l) {
  if (!l) return "";
  return l.customer + ": " + l.products.map((p) => ({ doc: "Docs", delivery: "Delivery Intelligence", workforce: "Workforce Management" }[p] || p)).join(", ")
    + ". Works through " + l.expires + " (" + l.days_left + " days left)" + (l.users ? ", up to " + l.users + " staff accounts" : "") + ".";
}
function inspectText(i) {
  return "Connected to Postgres " + i.version + " as " + i.user + ". "
    + (i.threadwire ? "Threadwire tables are already here; only missing steps will run." : i.tables ? "This database already has " + i.tables + " other tables. Threadwire adds its own beside them." : "The database is empty, so every table will be created.")
    + (i.pgcrypto === "missing" ? "\\nThe pgcrypto extension isn't available on this server, and Threadwire needs it." : i.pgcrypto === "available" ? "\\nThe pgcrypto extension will be turned on, which needs a user allowed to create extensions (the RDS master user is)." : "");
}
`;

const DB_FIELDS = (p, d = {}) => `
<div class="row"><div><label>Host</label><input id="${p}host" placeholder="mydb.abc123.us-east-1.rds.amazonaws.com" value="${esc(d.host)}"></div>
<div style="flex:0 0 110px"><label>Port</label><input id="${p}port" value="${esc(d.port || 5432)}"></div></div>
<div class="row"><div><label>Database name</label><input id="${p}database" value="${esc(d.database || "threadwire")}"></div>
<div><label>User</label><input id="${p}user" value="${esc(d.user || "")}" autocomplete="off"></div></div>
<label>Password${d.host ? " (leave empty to keep the current one)" : ""}</label><input id="${p}password" type="password" autocomplete="new-password">
<label>Encryption</label><select id="${p}ssl">
<option value="verify"${(d.ssl || "verify") === "verify" ? " selected" : ""}>Encrypt and verify with Amazon RDS certificates (for Amazon RDS)</option>
<option value="require"${d.ssl === "require" ? " selected" : ""}>Encrypt, don't verify the certificate</option>
<option value="disable"${d.ssl === "disable" ? " selected" : ""}>No encryption (private network only)</option></select>`;

function setupPage({ version, needsAdminOnly, siteGuess }) {
  const body = `
<div class="card"><h1>Set up Threadwire</h1>
<p class="mute">This runs once. You'll need the setup code from the server's log, your Threadwire license key and a Postgres database.</p>
<div class="steps"><span id="s1" class="on">1. Setup code</span><span id="s2">2. License</span><span id="s3">3. Site address</span><span id="s4">4. Database</span><span id="s5">5. Email</span><span id="s6">6. First admin</span></div>

<div id="p1"><label>Setup code</label><input id="code" placeholder="XXXX-XXXX-XXXX" autocomplete="off">
<p class="small mute" style="margin-top:6px">It's printed in the container's log the first time it starts. On the server, run: <code>docker compose logs threadwire | grep "Setup code"</code></p>
<button class="btn" onclick="step1()">Continue</button><div id="m1" class="msg"></div></div>

<div id="p2" class="hide"><label>License key from Threadwire</label><textarea id="key" placeholder="TWL1...."></textarea>
<button class="btn" onclick="step2()">Check the key</button><div id="m2" class="msg"></div></div>

<div id="p3" class="hide"><label>The web address people will use for Threadwire Docs</label><input id="site" value="${esc(siteGuess || "")}" placeholder="https://docs.example.com">
<p class="small mute" style="margin-top:6px">Sign-in and invite emails link here. Use https:// when a load balancer or proxy in front of this server handles the certificate.</p>
<button class="btn" onclick="step3()">Continue</button><div id="m3" class="msg"></div></div>

<div id="p4" class="hide"><p class="mute small">Threadwire creates its tables in this database. An empty database of its own is best.</p>${DB_FIELDS("d_")}
<div style="margin-top:14px"><button class="btn g" onclick="testDb()">Test the connection</button> <button class="btn" id="b4" disabled onclick="step4()">Continue</button></div><div id="m4" class="msg"></div></div>

<div id="p5" class="hide"><p class="mute small">Optional, and you can skip it for now. Without email, invites and password resets give a link to copy instead of sending mail.</p>
<div class="row"><div><label>SMTP host</label><input id="smtp_host" placeholder="email-smtp.us-east-1.amazonaws.com"></div><div style="flex:0 0 110px"><label>Port</label><input id="smtp_port" value="587"></div></div>
<div class="row"><div><label>SMTP user</label><input id="smtp_user" autocomplete="off"></div><div><label>SMTP password</label><input id="smtp_pass" type="password" autocomplete="new-password"></div></div>
<label>Send mail from</label><input id="smtp_from" placeholder="threadwire@example.com">
<div style="margin-top:14px"><button class="btn" id="b5" onclick="install()">Install</button></div><div id="m5" class="msg"></div><pre id="log" class="hide"></pre></div>

<div id="p6" class="hide"><p class="mute small">Create the company and its first admin. More people join later by invite from Docs settings.</p>
<label>Company name</label><input id="company">
<div class="row"><div><label>Your name</label><input id="full_name"></div><div><label>Work email</label><input id="email" type="email"></div></div>
<label>Password (at least 10 characters)</label><input id="password" type="password" autocomplete="new-password">
<label style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="terms" style="width:auto;margin-top:3px"><span>I agree to the <a href="https://threadwire.ai/terms" target="_blank" rel="noreferrer">Threadwire Terms of Service</a>.</span></label>
<button class="btn" onclick="makeAdmin()">Create the admin</button><div id="m6" class="msg"></div>
<div id="mfa" class="hide" style="margin-top:16px"><p>Two-step sign-in is required. Scan this with an authenticator app, then enter the code.</p>
<div style="display:flex;gap:14px;align-items:center"><div id="qr" style="width:140px;height:140px;background:#fff"></div><div class="small mute">Can't scan? Key:<br><code id="secret"></code></div></div>
<label>6-digit code</label><input id="otp" inputmode="numeric" maxlength="6"><button class="btn" style="margin-top:10px" onclick="verify()">Finish</button><div id="m7" class="msg"></div></div></div>
</div>
<p class="small mute">Version ${esc(version)}</p>`;
  const script = CLIENT + `
let code = sessionStorage.getItem("tw-setup-code") || "", lic = null, dbOk = false;
const H = () => ({ "X-Setup-Code": code });
function go(n) { for (let i = 1; i <= 6; i++) { show("p" + i, i === n); $("s" + i).className = i === n ? "on" : ""; } }
async function step1() { code = $("code").value.trim(); try { await call("/install/api/setup/hello", {}, H()); sessionStorage.setItem("tw-setup-code", code); go(${needsAdminOnly ? 6 : 2}); } catch (e) { say("m1", e.message, "bad"); } }
async function step2() { try { const r = await call("/install/api/setup/license", { key: $("key").value }, H()); lic = r.license; say("m2", licText(lic), "ok"); setTimeout(() => go(3), 900); } catch (e) { say("m2", e.message, "bad"); } }
async function step3() { try { await call("/install/api/setup/site", { key: $("key").value, site_url: $("site").value.trim() }, H()); go(4); } catch (e) { say("m3", e.message, "bad"); } }
async function testDb() { say("m4", "Connecting…"); try { const r = await call("/install/api/setup/test-db", { db: dbForm("d_") }, H()); dbOk = r.info.pgcrypto !== "missing"; $("b4").disabled = !dbOk; say("m4", inspectText(r.info), dbOk ? "ok" : "bad"); } catch (e) { $("b4").disabled = true; say("m4", e.message, "bad"); } }
function step4() { if (dbOk) go(5); }
async function install() {
  $("b5").disabled = true; say("m5", "Installing. Creating the tables can take a minute…");
  const smtp = { host: $("smtp_host").value.trim(), port: Number($("smtp_port").value || 587), user: $("smtp_user").value.trim(), pass: $("smtp_pass").value, from: $("smtp_from").value.trim() };
  try { const r = await call("/install/api/setup/install", { key: $("key").value, site_url: $("site").value.trim(), db: dbForm("d_"), smtp }, H());
    $("log").textContent = (r.log || []).join("\\n"); show("log", true); say("m5", "Installed.", "ok"); setTimeout(() => go(6), 900);
  } catch (e) { $("b5").disabled = false; say("m5", e.message, "bad"); if (e.body && e.body.log) { $("log").textContent = e.body.log.join("\\n"); show("log", true); } }
}
async function makeAdmin() {
  try { const r = await call("/api/auth/register", { company_legal_name: $("company").value.trim(), full_name: $("full_name").value.trim(), email: $("email").value.trim(), password: $("password").value, accept_terms: $("terms").checked }, H());
    $("qr").innerHTML = String((r.mfa_setup || {}).qr_svg || "").replace(/svg:/g, ""); $("secret").textContent = (r.mfa_setup || {}).secret || ""; show("mfa", true); say("m6", "");
  } catch (e) { say("m6", e.message, "bad"); }
}
async function verify() { try { await call("/api/auth/mfa/verify", { code: $("otp").value.trim() }); sessionStorage.removeItem("tw-setup-code"); location.href = "/"; } catch (e) { say("m7", e.message, "bad"); } }
if (code) $("code").value = code;
`;
  return shell("Set up Threadwire", body, script);
}

function adminPage({ version }) {
  const body = `
<div id="signin" class="card hide"><h1>Install settings</h1><p class="mute">Sign in with a Threadwire admin account of this install.</p>
<label>Work email</label><input id="si_email" type="email" autocomplete="username"><label>Password</label><input id="si_pass" type="password" autocomplete="current-password">
<div id="si_mfa" class="hide"><label>6-digit code from your authenticator app</label><input id="si_code" inputmode="numeric" maxlength="6"></div>
<button class="btn" style="margin-top:12px" onclick="signIn()">Sign in</button><div id="m0" class="msg"></div></div>

<div id="main" class="hide">
<div class="card"><h1>Install settings</h1><p class="mute" id="who"></p><div id="alert" class="msg"></div></div>
<div class="card"><h2>License</h2><div class="kv" id="lic"></div>
<label style="margin-top:16px">Replace the license key</label><textarea id="key" placeholder="TWL1...."></textarea>
<button class="btn" style="margin-top:10px" onclick="saveKey()">Use this key</button><div id="m1" class="msg"></div></div>
<div class="card"><h2>Database</h2><div class="kv" id="dbinfo"></div>
<details style="margin-top:14px"><summary>Point to another database</summary>
<p class="small mute" style="margin-top:10px">Threadwire creates any missing tables there, then restarts. It doesn't copy data from the current database.</p>
<div id="dbform"></div>
<div style="margin-top:14px"><button class="btn g" onclick="testDb()">Test the connection</button> <button class="btn" id="bdb" disabled onclick="saveDb()">Switch and restart</button></div><div id="m2" class="msg"></div></details></div>
<div class="card"><h2>Email</h2><p class="small mute">Used for invites and password resets.</p>
<div class="row"><div><label>SMTP host</label><input id="smtp_host"></div><div style="flex:0 0 110px"><label>Port</label><input id="smtp_port"></div></div>
<div class="row"><div><label>SMTP user</label><input id="smtp_user" autocomplete="off"></div><div><label>SMTP password (leave empty to keep)</label><input id="smtp_pass" type="password" autocomplete="new-password"></div></div>
<label>Send mail from</label><input id="smtp_from"><button class="btn" style="margin-top:10px" onclick="saveSmtp()">Save and restart</button><div id="m3" class="msg"></div></div>
<div class="card"><h2>Services</h2><div class="kv" id="svc"></div><button class="btn g" style="margin-top:12px" onclick="restart()">Restart services</button> <a class="btn g" href="/">Open Docs</a><div id="m4" class="msg"></div></div>
</div><p class="small mute">Version ${esc(version)}</p>`;
  const script = CLIENT + `
const NAMES = { doc: "Docs", delivery: "Delivery Intelligence", workforce: "Workforce Management" };
let st = null;
async function load() {
  try { st = await call("/install/api/admin/status"); } catch (e) { if (e.status === 401) { show("signin", true); show("main", false); return; } show("signin", true); say("m0", e.message, "bad"); return; }
  show("signin", false); show("main", true);
  $("who").textContent = "Signed in as " + st.you + ". Version " + st.version + ", install " + (st.install_id || "not recorded yet") + ".";
  const l = st.license.license;
  $("lic").innerHTML = "";
  const kv = (el, k, v) => { const a = document.createElement("div"); a.textContent = k; const b = document.createElement("div"); if (v instanceof Node) b.appendChild(v); else b.textContent = v; el.append(a, b); };
  kv($("lic"), "State", st.license.ok ? "Active" : st.license.message);
  if (l) {
    kv($("lic"), "Customer", l.customer); kv($("lic"), "License id", l.id);
    const p = document.createElement("div"); ["doc", "delivery", "workforce"].forEach((k) => { const c = document.createElement("span"); c.className = "chip " + (l.products.includes(k) ? "on" : "off"); c.textContent = NAMES[k] + (l.products.includes(k) ? "" : " (not licensed)"); p.appendChild(c); });
    kv($("lic"), "Products", p); kv($("lic"), "Works through", l.expires + " (" + l.days_left + " days left)");
    kv($("lic"), "Staff accounts", st.staff + (l.users ? " of " + l.users : " (no limit)"));
    if (l.site) kv($("lic"), "Site", l.site);
  }
  $("alert").textContent = st.warnings.join("\\n"); $("alert").className = "msg " + (st.warnings.length ? "warn" : "");
  $("dbinfo").innerHTML = ""; kv($("dbinfo"), "Host", st.db.host + ":" + st.db.port); kv($("dbinfo"), "Database", st.db.database); kv($("dbinfo"), "User", st.db.user);
  kv($("dbinfo"), "Encryption", { verify: "Encrypted, RDS certificate checked", require: "Encrypted", disable: "Off" }[st.db.ssl] || st.db.ssl);
  kv($("dbinfo"), "Database steps", st.migrations.applied + " of " + st.migrations.total + " applied");
  if (st.db.from_env) { $("dbform").innerHTML = "<p class='small mute'>The database is set by the DATABASE_URL setting on the container, so change it there.</p>"; }
  else if (!$("d_host")) { $("dbform").innerHTML = ${JSON.stringify(DB_FIELDS("d_", { host: "__H__" }))}.replace("__H__", ""); $("d_host").value = st.db.host; $("d_port").value = st.db.port; $("d_database").value = st.db.database; $("d_user").value = st.db.user; $("d_ssl").value = st.db.ssl; }
  $("smtp_host").value = st.smtp.host || ""; $("smtp_port").value = st.smtp.port || 587; $("smtp_user").value = st.smtp.user || ""; $("smtp_from").value = st.smtp.from || "";
  $("svc").innerHTML = ""; Object.entries(st.services).forEach(([k, v]) => kv($("svc"), k, v));
}
async function signIn() {
  try {
    if ($("si_mfa").classList.contains("hide")) { const r = await call("/api/auth/login", { email: $("si_email").value.trim(), password: $("si_pass").value }); if (r.mfa_required) { show("si_mfa", true); say("m0", r.mfa_setup ? "Set up two-step sign-in in Docs first, then come back." : ""); return; } }
    else await call("/api/auth/mfa/verify", { code: $("si_code").value.trim() });
    load();
  } catch (e) { say("m0", e.message, "bad"); }
}
async function saveKey() { try { await call("/install/api/admin/license", { key: $("key").value }); $("key").value = ""; say("m1", "The new license is in use.", "ok"); load(); } catch (e) { say("m1", e.message, "bad"); } }
async function testDb() { say("m2", "Connecting…"); try { const r = await call("/install/api/admin/test-db", { db: dbForm("d_") }); $("bdb").disabled = r.info.pgcrypto === "missing"; say("m2", inspectText(r.info), r.info.pgcrypto === "missing" ? "bad" : "ok"); } catch (e) { $("bdb").disabled = true; say("m2", e.message, "bad"); } }
async function saveDb() { say("m2", "Switching. This can take a minute…"); try { await call("/install/api/admin/db", { db: dbForm("d_") }); say("m2", "Switched. People may need to sign in again.", "ok"); setTimeout(load, 1500); } catch (e) { say("m2", e.message, "bad"); } }
async function saveSmtp() { try { await call("/install/api/admin/smtp", { host: $("smtp_host").value.trim(), port: Number($("smtp_port").value || 587), user: $("smtp_user").value.trim(), pass: $("smtp_pass").value, from: $("smtp_from").value.trim() }); say("m3", "Saved.", "ok"); } catch (e) { say("m3", e.message, "bad"); } }
async function restart() { say("m4", "Restarting…"); try { await call("/install/api/admin/restart", {}); say("m4", "Restarted.", "ok"); setTimeout(load, 1500); } catch (e) { say("m4", e.message, "bad"); } }
load();
`;
  return shell("Threadwire install settings", body, script);
}

const TEASERS = {
  delivery: { name: "Delivery Intelligence", line: "See which orders won't ship on time, what's holding them up and the cash at stake, before your customer asks." },
  workforce: { name: "Workforce Management", line: "Match people and skills to the work coming up, and see where you'll be short before it slows a job down." },
  doc: { name: "Threadwire Docs", line: "Controlled documents, revisions and sign-off for your team and your customers." },
};

function lockedPage(product, docsUrl) {
  const t = TEASERS[product] || { name: "This product", line: "" };
  const body = `<div class="card"><h1>${esc(t.name)} is ready to turn on</h1>
<p>${esc(t.line)}</p>
<p class="mute">It's installed here but isn't part of your license yet. A Threadwire admin can add it with a license key that includes it, from Install settings.</p>
<p><a class="btn" href="${esc(docsUrl)}install/">Install settings</a> <a class="btn g" href="mailto:sales@threadwire.ai?subject=${encodeURIComponent("Turn on " + t.name)}">Ask Threadwire about it</a></p></div>`;
  return shell(t.name + " is locked", body);
}

function blockedPage(message, docsUrl) {
  const body = `<div class="card"><h1>Threadwire is paused</h1><p>${esc(message)}</p>
<p class="mute">Your documents and data are still in your database. Everything opens again as soon as an admin enters a current license key.</p>
<p><a class="btn" href="${esc(docsUrl)}install/">Install settings</a></p></div>`;
  return shell("Threadwire is paused", body);
}

function messagePage(title, message) {
  return shell(title, `<div class="card"><h1>${esc(title)}</h1><p>${esc(message)}</p><p><button class="btn g" onclick="location.reload()">Try again</button></p></div>`);
}

module.exports = { setupPage, adminPage, lockedPage, blockedPage, messagePage, TEASERS, esc };
