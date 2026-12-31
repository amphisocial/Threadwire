// Checks that a vault written to the Docs tables reads back the same.
// Needs Postgres with migrations 023 and 025: DATABASE_URL=postgresql://... node server/roundtrip.mjs
import { createRequire } from "node:module";
import crypto from "node:crypto";
import * as vault from "../src/core/vault.js";
import * as ai from "../src/core/ai.js";
import { buildDemoVault } from "../src/core/seed.js";

const require = createRequire(import.meta.url);
const pgm = require("./pgmodel.cjs");
const { Pool } = require("pg");
const core = { vault, ai };
const url = process.env.DATABASE_URL;
if (!url) { console.log("roundtrip: skipped (no DATABASE_URL)"); process.exit(0); }
const pool = new Pool({ connectionString: url });
const ORG = "33333333-3333-4333-8333-333333333333";

const putBlob = async (text, mime) => ({ sha: crypto.createHash("sha256").update(text).digest("hex"), size: Buffer.byteLength(text), mime });
const plain = (o) => JSON.parse(JSON.stringify(o));
let fails = 0;
function diff(a, b, at = "", out = []) {
  if (out.length > 25) return out;
  if (a === b) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push(`${at}.${k}: only after reading back (${JSON.stringify(b[k]).slice(0, 80)})`);
      else if (!(k in b)) out.push(`${at}.${k}: lost (${JSON.stringify(a[k]).slice(0, 80)})`);
      else diff(a[k], b[k], `${at}.${k}`, out);
    }
    return out;
  }
  out.push(`${at}: ${JSON.stringify(a)?.slice(0, 80)} became ${JSON.stringify(b)?.slice(0, 80)}`);
  return out;
}
function same(label, a, b) {
  const d = diff(a, b);
  if (!d.length) return console.log("ok  ", label);
  fails++;
  console.log("FAIL", label);
  for (const x of d) console.log("     ", x);
}

async function write(prev, state) {
  const next = pgm.index(pgm.toRows(state, core));
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await pgm.save(c, ORG, prev, next);
    await c.query("COMMIT");
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
  return next;
}
const read = async () => { const c = await pool.connect(); try { return await pgm.load(c, ORG); } finally { c.release(); } };

try {
  await pool.query("DELETE FROM organizations WHERE id = $1", [ORG]);
  await pool.query("INSERT INTO organizations (id, legal_name, normalized_name) VALUES ($1, 'Roundtrip test', 'roundtrip test')", [ORG]);
  await pool.query("INSERT INTO doc_vaults (org_id, rev) VALUES ($1, 0)", [ORG]);

  const s = await buildDemoVault({ putBlob, now: Date.parse("2026-06-01T12:00:00Z") });
  let idx = await write(null, s);
  same("sample vault, full write", plain(s), await read());

  // A run of changes, each saved as a difference.
  const alex = vault.getUser(s, "alex@yourshop.example");
  const sam = vault.getUser(s, "sam@yourshop.example");
  const docs = Object.values(s.objects).filter((o) => o.type === "document");
  const d0 = docs[0], d1 = docs[1], d2 = docs[2];
  const step = async (label, fn) => { fn(); idx = await write(idx, s); same(label, plain(s), await read()); };
  await step("comment", () => vault.applyOp(s, alex, "comment", { id: d0.id, text: "Looks right to me." }));
  await step("customer portal person and shared record", () => {
    const cust = Object.values(s.objects).find((o) => o.type === "customer");
    vault.ensureUser(s, { id: "buyer@customer.example", name: "Portal Buyer", role: "portal", customer: cust.id });
    const doc = Object.values(s.objects).find((o) => o.type === "document" && vault.customersOf(o).length === 1);
    vault.applyOp(s, alex, "setPortal", { id: doc.id, on: true });
  });
  await step("favorite", () => vault.applyOp(s, sam, "favorite", { id: d0.id }));
  await step("metadata change", () => vault.applyOp(s, alex, "updateMetadata", { id: d1.id, props: { p_revision: "Z" }, comment: "rev Z" }));
  await step("permissions on one record", () => vault.applyOp(s, alex, "setAcl", { id: d1.id, acl: { read: ["g_approvers"], edit: [alex.id] } }));
  await step("share link", () => vault.applyOp(s, alex, "createShareLink", { id: d0.id, days: 7 }));
  await step("saved view", () => vault.applyOp(s, alex, "saveView", { name: "Mine", filter: { props: {} }, groupBy: ["class"] }));
  await step("customer revisions setup", () => vault.applyOp(s, alex, "addTemplate", { template: "customer_revisions" }));
  await step("customer ECO linked to a released drawing", () => {
    vault.applyOp(s, alex, "addTemplate", { template: "customer_ecos" });
    const dwg = Object.values(s.objects).find((o) => o.classId === "c_custdrawing" && vault.customersOf(o).length === 1 && !o.deleted);
    const e = vault.applyOp(s, alex, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-RT-1 test", props: { p_customer: vault.customersOf(dwg), p_econumber: "ECO-RT-1" } });
    vault.applyOp(s, alex, "linkEco", { id: dwg.id, eco: e.id });
  });
  {
    const ctl = Object.values(s.objects).find((o) => o.revs && o.revs.some((r) => r.state === "review"));
    const fsha = crypto.createHash("sha256").update("rev c file").digest("hex");
    await step("controlled document: last approval releases rev B", () => vault.applyOp(s, alex, "decideRev", { id: ctl.id, decision: "approve", signatureName: alex.name, comment: "Released" }));
    await step("controlled document: rev C with a file and an ECO", () => {
      vault.applyOp(s, alex, "reviseDoc", { id: ctl.id, reason: "Round trip", customerRev: "3" });
      vault.applyOp(s, alex, "addRevFiles", { id: ctl.id, files: [{ name: "c.txt", size: 10, mime: "text/plain", sha: fsha, text: "rev c file" }] });
      const e = vault.applyOp(s, alex, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-RT-2", props: { p_customer: vault.customersOf(ctl), p_econumber: "ECO-RT-2" } }).id;
      vault.applyOp(s, alex, "linkRevEco", { id: ctl.id, eco: e });
      vault.applyOp(s, alex, "relateRevFile", { id: ctl.id, rev: "C", sha: fsha, eco: e });
    });
    await step("controlled document: sent for release and sent back", () => {
      vault.applyOp(s, alex, "submitRev", { id: ctl.id, approvers: [s.users[2].id] });
      vault.applyOp(s, s.users[1], "decideRev", { id: ctl.id, decision: "reject", comment: "Not yet" });
    });
    await step("document numbering", () => vault.applyOp(s, alex, "saveNumbering", { name: "Drawings", prefix: "DRW-", digits: 6, start: 100 }));
    const n = (await pool.query("SELECT (SELECT count(*) FROM doc_revisions WHERE org_id=$1) r, (SELECT count(*) FROM doc_revision_files WHERE org_id=$1) f, (SELECT count(*) FROM doc_revision_ecos WHERE org_id=$1) e, (SELECT count(*) FROM doc_revision_approvals WHERE org_id=$1) a, (SELECT count(*) FROM doc_number_schemes WHERE org_id=$1) n", [ORG])).rows[0];
    console.log("revision tables:", n);
    if (!(Number(n.r) >= 3 && Number(n.f) >= 3 && Number(n.e) >= 2 && Number(n.a) >= 3 && Number(n.n) === 2)) { fails++; console.log("FAIL revision rows"); }
  }
  const sha = crypto.createHash("sha256").update("new text").digest("hex");
  await step("check out", () => vault.applyOp(s, alex, "checkOut", { id: d1.id }));
  await step("check in a new file", () => vault.applyOp(s, alex, "checkIn", { id: d1.id, files: [{ name: "new.txt", size: 8, mime: "text/plain", sha, text: "new text" }] }));
  await step("new choice property", () => vault.applyOp(s, alex, "saveProperty", { name: "Plant", type: "choice", options: ["North", "South"] }));
  await step("new workflow", () => vault.applyOp(s, alex, "saveWorkflow", { name: "Simple", states: [{ id: "a", name: "Draft" }, { id: "b", name: "Done", final: true, locked: true }], transitions: [{ from: "a", to: "b", name: "Finish", signature: "Approved" }] }));
  await step("legal hold", () => vault.applyOp(s, alex, "setHold", { id: d0.id, hold: true, reason: "Dispute" }));
  await step("group", () => vault.applyOp(s, alex, "saveGroup", { name: "Floor leads", members: [sam.id] }));
  const signable = Object.values(s.objects).find((o) => o.workflow && (vault.getWorkflow(s, o.workflow.id).transitions || []).some((t) => t.from === o.workflow.state && t.signature));
  if (signable) {
    const t = vault.getWorkflow(s, signable.workflow.id).transitions.find((x) => x.from === signable.workflow.state && x.signature);
    await step("signed workflow step", () => vault.applyOp(s, alex, "transition", { id: signable.id, transition: t.id, signatureName: alex.name, comment: "Signed in test" }));
  }
  const open = s.assignments.find((a) => !a.done);
  if (open) await step("assignment", () => { try { vault.applyOp(s, vault.getUser(s, open.assignees[0]), "completeAssignment", { id: open.id, outcome: "approved" }); } catch (e) { console.log("      (assignment not completed:", e.message + ")"); } });
  await step("delete", () => vault.applyOp(s, alex, "remove", { id: d2.id }));
  await step("destroy", () => vault.applyOp(s, alex, "destroy", { id: d2.id }));

  const audit = await pgm.verifyAudit(pool, ORG);
  console.log(audit.ok ? "ok  " : "FAIL", "audit chain", audit.rows, "rows");
  if (!audit.ok) fails++;
  await pool.query("UPDATE doc_audit SET detail = 'edited' WHERE org_id = $1 AND seq = (SELECT min(seq) + 3 FROM doc_audit WHERE org_id = $1)", [ORG]);
  const tampered = await pgm.verifyAudit(pool, ORG);
  console.log(!tampered.ok ? "ok  " : "FAIL", "an edited audit row breaks the chain");
  if (tampered.ok) fails++;
  const counts = (await pool.query(`SELECT relname, n_live_tup FROM pg_stat_user_tables WHERE relname LIKE 'doc\\_%' ORDER BY relname`)).rows;
  console.log("tables:", (await pool.query("SELECT (SELECT count(*) FROM doc_objects WHERE org_id=$1) o, (SELECT count(*) FROM doc_versions WHERE org_id=$1) v, (SELECT count(*) FROM doc_property_values WHERE org_id=$1) pv, (SELECT count(*) FROM doc_audit WHERE org_id=$1) a", [ORG])).rows[0]);
} finally {
  await pool.query("DELETE FROM organizations WHERE id = $1", [ORG]).catch(() => {});
  await pool.end();
}
console.log(fails ? `${fails} failed` : "roundtrip: all passed");
process.exit(fails ? 1 : 0);
