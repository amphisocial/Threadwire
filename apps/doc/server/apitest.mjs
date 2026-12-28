// End-to-end check of the document API against a stand-in for the main
// Threadwire API. Run with: npm run test:api -w @threadwire/doc
import http from "node:http";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = path.dirname(fileURLToPath(import.meta.url));
const PEOPLE = {
  "s-ann": { email: "ann@acme.example", full_name: "Ann Admin", role: "org_admin", org_id: "11111111-1111-1111-1111-111111111111", org: { legal_name: "Acme Fabrication" } },
  "s-bob": { email: "bob@acme.example", full_name: "Bob Member", role: "member", org_id: "11111111-1111-1111-1111-111111111111", org: { legal_name: "Acme Fabrication" } },
  "s-pat": { email: "pat@buyer.example", full_name: "Pat Buyer", role: "member", org_id: "11111111-1111-1111-1111-111111111111", org: { legal_name: "Acme Fabrication" }, portal: { customer: "PORTAL_CUST", customer_name: "Buyer Co" } },
  "s-eve": { email: "eve@other.example", full_name: "Eve Other", role: "org_admin", org_id: "22222222-2222-2222-2222-222222222222", org: { legal_name: "Other Co" } },
};
let aiCalls = 0;
const auth = http.createServer((req, res) => {
  const sid = ((req.headers.cookie || "").match(/tw_session=([\w-]+)/) || [])[1];
  const who = PEOPLE[sid];
  if (!who) { res.writeHead(401, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ detail: "Not authenticated" })); }
  if (req.url === "/api/me") { res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify(who)); }
  if (req.url === "/api/ai/chat") {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      aiCalls++;
      const body = JSON.parse(b);
      const ok = body.system.includes("Use only the numbered passages") && body.messages[0].content.includes("[1]");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ text: ok ? "Torque is 42 ft-lb [1]." : "bad prompt" }));
    });
    return;
  }
  res.writeHead(404); res.end();
});
// With DOC_STORE=postgres and DATABASE_URL set, run the same checks against a
// real Postgres database. The two test companies are added (and their Docs
// rows cleared) first, and removed again at the end.
const ORGS = { "11111111-1111-1111-1111-111111111111": "Acme Fabrication", "22222222-2222-2222-2222-222222222222": "Other Co" };
let pool = null;
if (process.env.DOC_STORE === "postgres") {
  const { Pool } = createRequire(import.meta.url)("pg");
  pool = new Pool({ connectionString: process.env.DATABASE_URL });
  for (const [id, name] of Object.entries(ORGS)) {
    await pool.query("DELETE FROM organizations WHERE id = $1", [id]);
    await pool.query("INSERT INTO organizations (id, legal_name, normalized_name) VALUES ($1, $2, $3)", [id, name, "doc-apitest-" + id]);
  }
}

await new Promise((r) => auth.listen(0, "127.0.0.1", r));
const authPort = auth.address().port;
const data = mkdtempSync(path.join(tmpdir(), "twdoc-"));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const proc = spawn(process.execPath, [path.join(here, "doc-api.cjs")], { env: { ...process.env, DOC_STORE: process.env.DOC_STORE || "files", PORT: String(PORT), DOC_DATA_DIR: data, TW_API_URL: `http://127.0.0.1:${authPort}` }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => proc.stdout.once("data", r));

const base = `http://127.0.0.1:${PORT}`;
const call = async (method, p, { sid, body, headers = {}, raw } = {}) => {
  const h = { Host: `127.0.0.1:${PORT}`, ...(sid ? { Cookie: `tw_session=${sid}` } : {}), ...headers };
  if (body !== undefined && !raw) h["Content-Type"] = "application/json";
  const r = await fetch(base + p, { method, headers: h, body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined });
  const ct = r.headers.get("content-type") || "";
  return { status: r.status, headers: r.headers, json: ct.includes("json") ? await r.json() : null, text: ct.includes("json") ? null : await r.text() };
};
const op = (sid, name, args) => call("POST", "/api/doc/op", { sid, body: { op: name, args } });
let failed = 0;
const check = (cond, msg) => { if (!cond) { failed++; console.log("FAIL", msg); } else console.log("ok  ", msg); };

const upload = async (sid, text, name, mime = "text/plain") => {
  const buf = Buffer.from(text);
  const sha = createHash("sha256").update(buf).digest("hex");
  const r = await call("PUT", "/api/doc/blob", { sid, raw: true, body: buf, headers: { "Content-Type": "application/octet-stream", "X-File-Sha256": sha } });
  return { r, file: { name, size: buf.length, mime, sha, text } };
};

try {
  check((await call("GET", "/api/doc/session")).status === 401, "no cookie means sign in");
  const s1 = await call("GET", "/api/doc/session", { sid: "s-ann" });
  check(s1.status === 200 && s1.json.user.role === "admin", "org admin becomes vault admin");
  const s2 = await call("GET", "/api/doc/session", { sid: "s-bob" });
  check(s2.json.user.role === "member", "member stays member");

  const spec = await upload("s-ann", "Assembly spec\nFastener torque at assembly: 42 ft-lb.\nRev B", "spec.txt");
  check(spec.r.status === 200, "upload a file");
  const bad = await call("PUT", "/api/doc/blob", { sid: "s-ann", raw: true, body: Buffer.from("x"), headers: { "Content-Type": "application/octet-stream", "X-File-Sha256": "0".repeat(64) } });
  check(bad.status === 400, "upload with a wrong checksum is refused");
  const notUp = await op("s-ann", "createObject", { classId: "c_other", title: "Ghost", files: [{ name: "g.txt", size: 1, mime: "text/plain", sha: "a".repeat(64), text: "" }] });
  check(notUp.status === 400, "can't save a file that wasn't uploaded");

  const c1 = await op("s-ann", "createObject", { classId: "c_sop", title: "Assembly SOP", props: { p_dept: "Quality" }, files: [spec.file] });
  check(c1.status === 200 && c1.json.result.id, "create a document");
  const docId = c1.json.result.id;
  const hr = await upload("s-ann", "Salary bands for 2027", "salary.txt");
  const c2 = await op("s-ann", "createObject", { classId: "c_hr", title: "Salary bands", files: [hr.file] });
  check(c2.status === 200, "create an HR document");

  const bobState = await call("GET", "/api/doc/state", { sid: "s-bob" });
  check(bobState.json.objects[docId] && !bobState.json.objects[c2.json.result.id], "member sees the SOP but not the HR document");
  check((await call("GET", `/api/doc/blob/${hr.file.sha}?obj=${c2.json.result.id}`, { sid: "s-bob" })).status === 404, "member can't download the HR file");
  const g = await call("GET", `/api/doc/blob/${spec.file.sha}?obj=${docId}`, { sid: "s-bob" });
  check(g.status === 200 && g.text.includes("42 ft-lb") && g.headers.get("content-security-policy").includes("sandbox"), "member downloads the SOP file, sandboxed");

  const eve = await call("GET", "/api/doc/state", { sid: "s-eve" });
  check(eve.status === 200 && Object.keys(eve.json.objects).length === 0 && eve.json.name === "Other Co", "another company gets its own empty vault");
  check((await call("GET", `/api/doc/blob/${spec.file.sha}?obj=${docId}`, { sid: "s-eve" })).status === 404, "another company can't read the file");

  const same = await call("GET", "/api/doc/state?rev=" + bobState.json.rev, { sid: "s-bob" });
  check(same.status === 204, "unchanged vault answers 204");
  // Customer portal: someone from one customer sees only what's shared with that customer.
  const cu = await op("s-ann", "createObject", { type: "customer", classId: "c_customer", title: "Buyer Co" });
  const cu2 = await op("s-ann", "createObject", { type: "customer", classId: "c_customer", title: "Rival Co" });
  PEOPLE["s-pat"].portal.customer = cu.json.result.id;
  const pdwg = await upload("s-ann", "Buyer Co drawing rev A", "dwg.txt");
  const pd = await op("s-ann", "createObject", { classId: "c_drawing", title: "Buyer part drawing", props: { p_customer: [cu.json.result.id], p_docnumber: "BP-1", p_revision: "A" }, files: [pdwg.file] });
  const rdwg = await upload("s-ann", "Rival Co drawing", "rdwg.txt");
  const rd = await op("s-ann", "createObject", { classId: "c_drawing", title: "Rival part drawing", props: { p_customer: [cu2.json.result.id], p_docnumber: "RP-1", p_revision: "A" }, files: [rdwg.file] });
  check((await op("s-ann", "setPortal", { id: rd.json.result.id, on: true })).status === 200, "share the rival's drawing with the rival");
  const ps0 = await call("GET", "/api/doc/session", { sid: "s-pat" });
  check(ps0.status === 200 && ps0.json.user.role === "portal", "portal sign-in becomes a portal person");
  let pst = await call("GET", "/api/doc/state", { sid: "s-pat" });
  check(!pst.json.objects[pd.json.result.id] && !pst.json.objects[docId] && !pst.json.objects[rd.json.result.id], "nothing shows before it's shared, and never another customer's");
  await op("s-ann", "setPortal", { id: pd.json.result.id, on: true });
  pst = await call("GET", "/api/doc/state", { sid: "s-pat" });
  check(pst.json.objects[pd.json.result.id] && !pst.json.objects[rd.json.result.id] && pst.json.audit.length === 0, "shared drawing shows; the rival's doesn't; no audit log");
  check((await call("GET", `/api/doc/blob/${pdwg.file.sha}?obj=${pd.json.result.id}`, { sid: "s-pat" })).status === 200, "portal person downloads a shared file");
  check((await call("GET", `/api/doc/blob/${rdwg.file.sha}?obj=${rd.json.result.id}`, { sid: "s-pat" })).status === 404, "but never another customer's file");
  check((await op("s-pat", "comment", { id: pd.json.result.id, text: "hi" })).status === 403, "portal person can't comment");
  check((await call("POST", "/api/doc/ask", { sid: "s-pat", body: { question: "torque?" } })).status === 403, "portal person can't use Ask");
  const pAsMember = await call("GET", "/api/doc/session", { sid: "s-bob" });
  check(pAsMember.json.user.role === "member", "staff stay staff");


  check((await op("s-bob", "setAcl", { id: docId, acl: { read: ["everyone"], edit: [] } })).status === 403, "member can't change access");
  check((await op("s-ann", "setAcl", { id: docId, acl: { read: ["everyone"], edit: ["role:admin"] } })).status === 200, "admin limits editing to admins");
  check((await op("s-bob", "transition", { id: docId, transition: "t_d_review" })).status === 403, "member without edit rights can't move it on");
  const t1 = await op("s-ann", "transition", { id: docId, transition: "t_d_review" });
  check(t1.status === 200, "admin sends it to review");
  const t2 = await op("s-ann", "transition", { id: docId, transition: "t_d_release", signatureName: "Somebody Else" });
  check(t2.status === 400, "signature with the wrong name is refused");
  const t3 = await op("s-ann", "transition", { id: docId, transition: "t_d_release", signatureName: "ann admin", comment: "Checked" });
  check(t3.status === 200 && t3.json.state.objects[docId].versions.at(-1).signature.name === "Ann Admin", "signed release is recorded");
  check((await op("s-ann", "updateMetadata", { id: docId, title: "Changed" })).status === 403, "effective document is locked");

  const ack = await op("s-bob", "acknowledge", { id: docId });
  check(ack.status === 200, "member acknowledges the procedure");

  const cross = await call("POST", "/api/doc/op", { sid: "s-ann", body: { op: "favorite", args: { id: docId } }, headers: { Origin: "https://evil.example" } });
  check(cross.status === 403, "request from another site is refused");
  const form = await call("POST", "/api/doc/op", { sid: "s-ann", raw: true, body: "op=favorite", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  check(form.status === 415, "form posts are refused");
  check((await op("s-ann", "nope", {})).status === 400, "unknown action refused");

  const ask = await call("POST", "/api/doc/ask", { sid: "s-bob", body: { question: "What torque do we use?" } });
  check(ask.status === 200 && ask.json.source === "ai" && ask.json.citations[0].id === docId && aiCalls === 1, "ask uses cited passages and the AI endpoint");
  const askHr = await call("POST", "/api/doc/ask", { sid: "s-bob", body: { question: "salary bands 2027" } });
  check(!JSON.stringify(askHr.json).includes("Salary bands for"), "ask never quotes a document the person can't read");

  const sl = await op("s-ann", "createShareLink", { id: docId, days: 7 });
  const tok = sl.json.result.token;
  const sh = await call("GET", "/api/doc/share/" + tok);
  check(sh.status === 200 && sh.json.files[0].name === "spec.txt" && !sh.json.files[0].sha, "share link shows the file without signing in");
  const dl = await call("GET", `/api/doc/share/${tok}/file/0`);
  check(dl.status === 200 && dl.headers.get("content-disposition").startsWith("attachment") && dl.text.includes("42 ft-lb"), "share link downloads the file");
  await op("s-ann", "revokeShareLink", { token: tok });
  check((await call("GET", "/api/doc/share/" + tok)).status === 404, "turned-off link stops working");

  // Restart and check everything was saved to disk.
  proc.kill("SIGTERM");
  await new Promise((r) => proc.once("exit", r));
  const proc2 = spawn(process.execPath, [path.join(here, "doc-api.cjs")], { env: { ...process.env, DOC_STORE: process.env.DOC_STORE || "files", PORT: String(PORT), DOC_DATA_DIR: data, TW_API_URL: `http://127.0.0.1:${authPort}` }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((r) => proc2.stdout.once("data", r));
  const after = await call("GET", "/api/doc/state", { sid: "s-ann" });
  check(after.json.objects[docId] && after.json.objects[docId].acks.length === 1, "vault survives a restart");
  if (pool) {
    const sr = await call("GET", "/api/doc/search?q=" + encodeURIComponent("fastener torque"), { sid: "s-ann" });
    check(sr.status === 200 && sr.json.hits.some((h) => h.id === docId), "search in Postgres finds words inside a file");
    const se = await call("GET", "/api/doc/search?q=torque", { sid: "s-eve" });
    check(se.status === 200 && !se.json.hits.some((h) => h.id === docId), "search never shows another company's records");
    check((await call("POST", "/api/doc/sample", { sid: "s-bob", body: {} })).status === 403, "only an admin can load sample documents");
    check((await call("POST", "/api/doc/sample", { sid: "s-ann", body: {} })).status === 409, "sample documents only go into an empty vault");
    const eveBefore = Object.keys((await call("GET", "/api/doc/state", { sid: "s-eve" })).json.objects).length;
    const smp = eveBefore ? null : await call("POST", "/api/doc/sample", { sid: "s-eve", body: {} });
    check(smp && smp.status === 200 && smp.json.count > 10 && Object.keys(smp.json.state.objects).length === smp.json.count, "an admin loads sample documents into an empty vault");
    const sg = await call("GET", "/api/doc/search?q=" + encodeURIComponent("torque wrench"), { sid: "s-eve" });
    check(sg.status === 200 && sg.json.hits.length > 0, "sample documents can be searched");
    const other = "22222222-2222-2222-2222-222222222222";
    const ss = await call("GET", "/api/doc/session", { sid: "s-eve" });
    check(ss.json.storage && ss.json.storage.limit === 25 * 1024 ** 3, "the session shows the company's storage on its plan (Team, 25 GB)");
    await pool.query("INSERT INTO doc_files (org_id, sha256, size_bytes, mime) VALUES ($1, $2, $3, 'x/test')", [other, "f".repeat(64), 25 * 1024 ** 3]);
    const full = await upload("s-eve", "one more file once the plan is full", "full.txt");
    check(full.r.status === 413, "a company that has used all its storage can't add new files");
    await pool.query("DELETE FROM doc_files WHERE org_id = $1 AND sha256 = $2", [other, "f".repeat(64)]);
    check((await upload("s-eve", "one more file once the plan is full", "full.txt")).r.status === 200, "uploads work again once there is room");
  }
  proc2.kill("SIGTERM");
  await new Promise((r) => proc2.once("exit", r));
  if (pool) {
    const acme = "11111111-1111-1111-1111-111111111111";
    const v = await pool.query("SELECT rev, state FROM doc_vaults WHERE org_id = $1", [acme]);
    const o = await pool.query("SELECT title FROM doc_objects WHERE org_id = $1 AND id = $2", [acme, docId]);
    const vf = await pool.query("SELECT count(*)::int AS n FROM doc_version_files WHERE org_id = $1 AND object_id = $2", [acme, docId]);
    check(v.rows[0] && v.rows[0].state === null && Number(v.rows[0].rev) === after.json.rev && o.rows.length === 1 && vf.rows[0].n > 0, "records are in their own tables (doc_objects, doc_version_files)");
    const pgm = createRequire(import.meta.url)("./pgmodel.cjs");
    const chain = await pgm.verifyAudit(pool, acme);
    check(chain.ok && chain.rows > 5, "the audit trail is hash-chained and checks out");
    const f = await pool.query("SELECT sha256, size_bytes FROM doc_files WHERE org_id = $1 ORDER BY sha256", [acme]);
    check(f.rows.length === 4 && f.rows.some((r) => r.sha256 === spec.file.sha && Number(r.size_bytes) === spec.file.size), "uploaded files are listed in doc_files");
    const e = await pool.query("SELECT op, user_email, object_id FROM doc_events WHERE org_id = $1 ORDER BY id", [acme]);
    const ops = e.rows.map((r) => r.op);
    check(ops.includes("createObject") && ops.includes("transition") && ops.includes("share-link-download") && e.rows.find((r) => r.op === "acknowledge").user_email === "bob@acme.example", "each change is logged in doc_events");
    check(!e.rows.some((r) => r.op === "updateMetadata"), "a refused change leaves no log entry");
  }
} catch (e) {
  failed++;
  console.log("FAIL", e.stack);
} finally {
  try { proc.kill("SIGTERM"); } catch { /* already stopped */ }
  auth.close();
  rmSync(data, { recursive: true, force: true });
  if (pool) {
    for (const id of Object.keys(ORGS)) await pool.query("DELETE FROM organizations WHERE id = $1", [id]).catch(() => {});
    await pool.end();
  }
}
console.log(failed ? `${failed} FAILED` : "ALL API CHECKS PASSED");
process.exit(failed ? 1 : 0);
