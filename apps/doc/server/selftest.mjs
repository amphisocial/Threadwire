// Quick checks of the vault rules: node server/selftest.mjs
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { buildDemoVault, DEMO_USERS } from "../src/core/seed.js";
import { applyOp, canRead, canEdit, visibleState, currentVersion, retentionDue, ensureUser } from "../src/core/vault.js";
import { search, browseView, relationships } from "../src/core/search.js";
import { suggestMetadata, answerLocally, summarize, keyInfo } from "../src/core/ai.js";
import { diffLines, diffStats } from "../src/core/diff.js";
import { bomDiff } from "../src/core/bom.js";
import { customersOf, ecosOf, ecoRevisions, ecoUsedBy, TEMPLATES } from "../src/core/vault.js";

const blobs = new Map();
const putBlob = async (text) => { const sha = createHash("sha256").update(text).digest("hex"); blobs.set(sha, text); return { sha, size: Buffer.byteLength(text) }; };
const s = await buildDemoVault({ putBlob });
const [alex, sam, priya, chris] = s.users;
const objs = Object.values(s.objects);
console.log("objects", objs.length, "audit", s.audit.length, "assignments", s.assignments.length);

const hb = objs.find((o) => o.title.startsWith("Employee handbook"));
assert.equal(canRead(s, priya, hb), false, "HR doc hidden from sales");
assert.equal(canRead(s, chris, hb), true);
assert.equal(visibleState(s, priya).objects[hb.id], undefined);

const dwg = objs.find((o) => o.title.startsWith("DWG-4410"));
assert.equal(s.workflows.find((w) => w.id === dwg.workflow.id).states.find((x) => x.id === dwg.workflow.state).name, "Effective");
assert.equal(canEdit(s, priya, dwg), false, "locked when effective");
assert.throws(() => applyOp(s, priya, "checkOut", { id: dwg.id }));
console.log("dwg versions", dwg.versions.length, dwg.versions.map((v) => v.comment).join(" | "));
const vs = dwg.versions.filter((v) => v.files.length);
const a = vs.find((v) => v.files[0].text.includes("Rev B")), b = currentVersion(dwg);
console.log("diff", diffStats(diffLines(a.files[0].text, b.files[0].text)));

const r = search(s, alex, { q: "torque" });
console.log("search torque:", r.results.map((x) => x.obj.title));
const r2 = search(s, alex, { q: "class:contract customer:harbor" });
console.log("search contract harbor:", r2.results.map((x) => x.obj.title));
const v = browseView(s, alex, s.views.find((x) => x.id === "v_customer"), []);
console.log("view customers:", v.folders.map((f) => f.label + " " + f.count).join(", "));
console.log("expiring:", browseView(s, alex, s.views.find((x) => x.id === "v_expiring"), [ "c_contract" ]).items.map((o) => o.title));
const harbor = objs.find((o) => o.title === "Harbor Marine Inc.");
console.log("rels harbor:", relationships(s, harbor).length);

const sug = suggestMetadata(s, { filename: "Invoice 5521 Ridgeline.pdf", text: "Invoice INV-5521\nBill to Ridgeline Trailers LLC\nAmount due: $4,210.00\nDue date: 2027-02-01. Payment terms net 30." });
console.log("suggest:", sug.classId, sug.confidence.toFixed(2), JSON.stringify(sug.props));
const sug2 = suggestMetadata(s, { filename: "NDA-coastal.docx", text: "This Non-Disclosure Agreement is made between Coastal Coatings Co. and Ridge & Rivet. It expires on March 3, 2028." });
console.log("suggest2:", sug2.classId, JSON.stringify(sug2.props));
console.log("answer:", answerLocally(s, alex, "What torque do the pontoon brackets need?").text.slice(0, 300));
console.log("answer2:", answerLocally(s, priya, "when does the Harbor Marine agreement expire").text.slice(0, 300));
console.log("summary:", summarize(objs.find((o) => o.title.startsWith("Master")).versions.at(-1).files[0].text));
console.log("keyinfo:", JSON.stringify(keyInfo(objs.find((o) => o.title.startsWith("Master")).versions.at(-1).files[0].text)).slice(0, 500));

// Workflow + signature rules
const q = objs.find((o) => o.title.startsWith("Quote Q-2291"));
assert.throws(() => applyOp(s, priya, "transition", { id: q.id, transition: "t_approve", signatureName: "Priya Shah" }), /Approvers/);
assert.throws(() => applyOp(s, sam, "transition", { id: q.id, transition: "t_approve", signatureName: "Wrong" }), /full name/);
applyOp(s, sam, "transition", { id: q.id, transition: "t_approve", signatureName: "Sam Rivera", comment: "ok" });
assert.equal(q.workflow.state, "approved");
assert.ok(currentVersion(q).signature);
// share link and retention
const tok = applyOp(s, priya, "createShareLink", { id: q.id, days: 7 }).token;
assert.ok(tok.length >= 20);
const ret = applyOp(s, alex, "runRetention", {}, Date.now() + 9 * 365 * 86400000);
console.log("retention in 9 years:", ret.results.length, "objects flagged/archived");
// delete / restore / destroy
const nda = objs.find((o) => o.title.startsWith("Mutual NDA"));
assert.throws(() => applyOp(s, sam, "remove", { id: nda.id }));
applyOp(s, priya, "remove", { id: nda.id });
applyOp(s, alex, "restore", { id: nda.id });
// Customer drawings, revisions and shipments setup
assert.throws(() => applyOp(s, priya, "addTemplate", { template: "customer_revisions" }), /admin/);
const nClasses = s.classes.length;
assert.ok(s.classes.some((c) => c.id === "c_shipment"), "the sample vault has the setup");
applyOp(s, alex, "addTemplate", { template: "customer_revisions" });
assert.equal(s.classes.length, nClasses, "adding it again changes nothing");
const pbBom = objs.find((o) => o.title === "HM-PB-2 bill of materials");
assert.equal(pbBom.props.p_revision, "C");
assert.equal(pbBom.workflow.state, "released");
const pbv = pbBom.versions.filter((x) => x.files.length);
const pbd = bomDiff(pbv[0].files[0].text, pbv.at(-1).files[0].text);
console.log("HM-PB-2 rev B to C:", JSON.stringify(pbd));
assert.equal(pbd.added.length, 1);
assert.equal(pbd.changed.length, 3);
assert.deepEqual(s.settings.templates, ["customer_revisions", "customer_ecos"]);
const cust = harbor.id;
const prod = applyOp(s, priya, "createObject", { type: "product", classId: "c_product", title: "Bracket BR-100", props: { p_customer: [cust], p_partno: "BR-100" } }).id;
const bomText = (q) => `Find,Part number,Description,Qty\n1,PL-1,Plate,1\n2,SC-4,Screw,${q}\n`;
const filesFor = async (name, text) => { const { sha, size } = await putBlob(text); return [{ name, size, mime: "text/csv", sha, text }]; };
const bomA = await filesFor("bom.csv", bomText(4));
assert.throws(() => applyOp(s, priya, "createObject", { classId: "c_custbom", title: "BR-100 BOM", props: { p_customer: [cust], p_product: prod }, files: bomA }), /Revision/);
const bomId = applyOp(s, priya, "createObject", { classId: "c_custbom", title: "BR-100 BOM", props: { p_customer: [cust], p_product: prod, p_revision: "A" }, files: await filesFor("bom.csv", bomText(4)) }).id;
assert.equal(s.objects[bomId].workflow.state, "received");
applyOp(s, sam, "transition", { id: bomId, transition: "t_cr_release", signatureName: "Sam Rivera" });
assert.equal(s.objects[bomId].workflow.state, "released");
assert.throws(() => applyOp(s, priya, "checkOut", { id: bomId }), /current state/);
applyOp(s, priya, "transition", { id: bomId, transition: "t_cr_newrev" });
applyOp(s, priya, "checkOut", { id: bomId });
applyOp(s, priya, "updateMetadata", { id: bomId, props: { ...s.objects[bomId].props, p_revision: "B" } });
applyOp(s, priya, "checkIn", { id: bomId, replaceFile: (await filesFor("bom.csv", bomText(6)))[0], comment: "Rev B from customer" });
const bvs = s.objects[bomId].versions.filter((x) => x.files.length);
const bd = bomDiff(bvs[0].files[0].text, bvs.at(-1).files[0].text);
assert.deepEqual(bd.changed.map((x) => [x.pn, x.from, x.to]), [["SC-4", 4, 6]]);
applyOp(s, priya, "createObject", { type: "shipment", classId: "c_shipment", title: "Harbor order 5512", props: { p_customer: [cust], p_product: prod, p_revbuilt: "A", p_qty: 40, p_shipdate: "2026-12-01" }, files: await filesFor("coc.txt", "Certificate of conformance") });
const byProd = browseView(s, alex, s.views.find((x) => x.id === "v_byproduct"), []);
assert.equal(byProd.folders.length, 1);
assert.ok(relationships(s, s.objects[prod]).filter((x) => x.dir === "from").length >= 2, "product shows its BOM and shipment");
console.log("customer revisions setup: ok");

// ---- customer portal ------------------------------------------------------
const ridge = objs.find((o) => o.title === "Ridgeline Trailers LLC").id;
const portalA = ensureUser(s, { id: "buyer@harbor.example", name: "Hana Buyer", role: "portal", customer: cust });
const portalB = ensureUser(s, { id: "eng@ridge.example", name: "Rio Engineer", role: "portal", customer: ridge });
assert.equal(portalA.role, "portal");
// Nothing shows until it's shared, except the customer's own record and products.
assert.equal(canRead(s, portalA, s.objects[bomId]), false, "not shared yet");
assert.equal(canRead(s, portalA, s.objects[prod]), true, "own product shows");
assert.equal(canRead(s, portalB, s.objects[prod]), false, "other customer's product hidden");
assert.throws(() => applyOp(s, alex, "setPortal", { id: hb.id, on: true }), /customer/i);
applyOp(s, priya, "setPortal", { id: bomId, on: true });
assert.equal(canRead(s, portalA, s.objects[bomId]), true, "shared BOM shows for its customer");
assert.equal(canRead(s, portalB, s.objects[bomId]), false, "never for another customer");
assert.equal(canEdit(s, portalA, s.objects[bomId]), false);
// A record linked to two customers is never shown in the portal.
const both = applyOp(s, priya, "createObject", { classId: "c_custdrawing", title: "Shared print", props: { p_customer: [cust, ridge], p_product: prod, p_revision: "A" }, files: await filesFor("p.txt", "print") }).id;
assert.throws(() => applyOp(s, priya, "setPortal", { id: both, on: true }), /more than one customer/);
s.objects[both].portal = true;
assert.equal(canRead(s, portalA, s.objects[both]), false);
assert.equal(canRead(s, portalB, s.objects[both]), false);
// Portal people can only add the allowed kinds, always for their own customer.
assert.throws(() => applyOp(s, portalA, "createObject", { classId: "c_contract", title: "x" }), /can't add/);
const up = applyOp(s, portalA, "createObject", { classId: "c_custdrawing", title: "BR-100 drawing rev B", props: { p_customer: [ridge], p_product: prod, p_revision: "B" }, files: await filesFor("dwg.txt", "drawing rev B") }).id;
assert.deepEqual(s.objects[up].props.p_customer, [cust], "upload is forced to their own customer");
assert.equal(canRead(s, portalA, s.objects[up]), true);
assert.equal(canRead(s, portalB, s.objects[up]), false);
assert.equal(canRead(s, priya, s.objects[up]), true, "staff see customer uploads");
const ridgeProd = applyOp(s, priya, "createObject", { type: "product", classId: "c_product", title: "Axle mount AM-7", props: { p_customer: [ridge], p_partno: "AM-7" } }).id;
const xFiles = await filesFor("x.txt", "x");
assert.throws(() => applyOp(s, portalA, "createObject", { classId: "c_custdrawing", title: "sneaky", props: { p_product: ridgeProd, p_revision: "A" }, files: xFiles }), /link/);
// Everything else is off limits.
for (const op of ["updateMetadata", "checkOut", "transition", "comment", "createShareLink", "setPortal", "saveUser", "remove"])
  assert.throws(() => applyOp(s, portalA, op, { id: bomId }), /customer portal|can't/i, op);
// What the portal sees is trimmed down.
const ps = visibleState(s, portalA);
const seen = Object.keys(ps.objects);
assert.ok(seen.includes(bomId) && seen.includes(up) && !seen.includes(both) && !seen.includes(hb.id));
assert.ok(Object.values(ps.objects).every((o) => customersOf(o).length === 1 && customersOf(o)[0] === cust || o.id === cust));
assert.equal(ps.audit.length, 0);
assert.equal(ps.groups.length, 0);
assert.ok(Object.values(ps.objects).every((o) => !(o.comments || []).length));
assert.ok(!ps.users.some((u) => u.id === portalB.id), "other customers' people stay hidden");
// A portal identity can't be turned into staff by the sign-in data.
const again = ensureUser(s, { id: "buyer@harbor.example", name: "Hana Buyer", role: "portal", customer: cust });
assert.equal(again.role, "portal");
assert.throws(() => applyOp(s, alex, "saveUser", { id: portalA.id, role: "admin" }), /customer portal/);
assert.ok(!(s.groups.find((g) => g.id === "g_approvers").members.includes(portalA.id)));
applyOp(s, priya, "setPortal", { id: bomId, on: false });
assert.equal(canRead(s, portalA, s.objects[bomId]), false, "unsharing hides it again");
console.log("customer portal: ok");

// ---- customer ECOs ----------------------------------------------------------
{
  // The sample vault links Harbor's ECOs to each revision of the PB-2 drawing.
  const dwg = objs.find((o) => o.title === "HM-PB-2 bracket drawing");
  const revs = ecoRevisions(s, dwg).map((r) => [r.revision, r.ecos.map((id) => s.objects[id].props.p_econumber)]);
  assert.deepEqual(revs, [["B", ["ECO-2207"]], ["C", ["ECO-2311"]]]);
  assert.ok(s.classes.find((c) => c.id === "c_custdrawing").props.includes("p_ecos"));
  assert.ok(s.classes.find((c) => c.id === "c_drawing").props.includes("p_ecos"), "ordinary drawings take ECOs too");
  // Adding the ECO setup before the revisions setup still gives drawings the field.
  const v2 = { ...JSON.parse(JSON.stringify(s)), classes: s.classes.filter((c) => !["c_custdrawing", "c_custbom"].includes(c.id)).map((c) => ({ ...c, props: c.props.filter((p) => p !== "p_ecos") })) };
  v2.settings.templates = ["customer_ecos"];
  applyOp(v2, alex, "addTemplate", { template: "customer_revisions" });
  assert.ok(v2.classes.find((c) => c.id === "c_custdrawing").props.includes("p_ecos"));
  assert.ok(TEMPLATES.customer_ecos.extendClasses);

  // Staff record an ECO and link it to a released drawing without unlocking it.
  const eFiles = await filesFor("ECO-9001.txt", "Engineering change ECO-9001: wider slot");
  assert.throws(() => applyOp(s, priya, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-9001", props: { p_customer: [cust] } }), /ECO number/);
  assert.throws(() => applyOp(s, priya, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-9001", props: { p_customer: [cust, ridge], p_econumber: "ECO-9001" } }), /one customer/);
  const e1 = applyOp(s, priya, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-9001 wider slot", props: { p_customer: [cust], p_econumber: "ECO-9001" }, files: eFiles }).id;
  const rel = applyOp(s, priya, "createObject", { classId: "c_custdrawing", title: "BR-100 drawing", props: { p_customer: [cust], p_product: prod, p_revision: "C" }, files: await filesFor("br.txt", "BR-100 rev C") }).id;
  applyOp(s, sam, "transition", { id: rel, transition: "t_cr_release", signatureName: "Sam Rivera" });
  assert.equal(canEdit(s, priya, s.objects[rel]), false, "released drawing is locked");
  const nv = s.objects[rel].versions.length;
  applyOp(s, priya, "linkEco", { id: rel, eco: e1 });
  assert.deepEqual(ecosOf(s, s.objects[rel]), [e1]);
  assert.equal(s.objects[rel].versions.length, nv + 1, "a link is kept as a new version");
  assert.equal(s.objects[rel].workflow.state, "released", "still released");
  assert.deepEqual(ecoUsedBy(s, e1).map((o) => o.id), [rel]);
  assert.ok(s.audit.some((a) => a.action === "eco-linked" && a.objectId === rel));
  // One customer's ECO can never be tied to another customer's drawing.
  const e2 = applyOp(s, priya, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-77 other", props: { p_customer: [ridge], p_econumber: "ECO-77" } }).id;
  assert.throws(() => applyOp(s, priya, "linkEco", { id: rel, eco: e2 }), /different customer/);
  assert.throws(() => applyOp(s, priya, "createObject", { classId: "c_custdrawing", title: "mix", props: { p_customer: [cust], p_product: prod, p_revision: "A", p_ecos: [e2] }, files: xFiles }), /different customer/);
  assert.throws(() => applyOp(s, priya, "updateMetadata", { id: e1, props: { p_customer: [ridge] } }), /Unlink/);
  // Someone who can only read can't link.
  s.objects[rel].acl = { read: ["everyone"], edit: ["user:" + sam.id] };
  assert.throws(() => applyOp(s, chris, "linkEco", { id: rel, eco: e1, on: false }), /can't change/);
  s.objects[rel].acl = null;
  // Sharing the drawing in the portal shares its ECO with that customer only.
  assert.equal(canRead(s, portalA, s.objects[e1]), false);
  applyOp(s, priya, "setPortal", { id: rel, on: true });
  assert.equal(canRead(s, portalA, s.objects[e1]), true, "ECO goes with the shared drawing");
  assert.equal(canRead(s, portalB, s.objects[e1]), false);
  assert.equal(canRead(s, portalB, s.objects[e2]), false, "not shared yet");
  // A customer sends a new revision with their own ECO in the portal.
  const pe = applyOp(s, portalA, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-9002", props: { p_customer: [ridge], p_econumber: "ECO-9002" }, files: await filesFor("e.txt", "ECO-9002") }).id;
  assert.deepEqual(s.objects[pe].props.p_customer, [cust], "forced to their own customer");
  const pd = applyOp(s, portalA, "createObject", { classId: "c_custdrawing", title: "BR-100 rev D", props: { p_product: prod, p_revision: "D", p_ecos: [pe] }, files: await filesFor("d.txt", "rev D") }).id;
  assert.deepEqual(ecosOf(s, s.objects[pd]), [pe]);
  assert.throws(() => applyOp(s, portalA, "createObject", { classId: "c_custdrawing", title: "x", props: { p_product: prod, p_revision: "E", p_ecos: [e2] }, files: xFiles }), /link/);
  assert.throws(() => applyOp(s, portalA, "linkEco", { id: pd, eco: e1 }), /customer portal/);
  const ps2 = visibleState(s, portalB);
  assert.ok(!Object.values(ps2.objects).some((o) => o.type === "eco" && customersOf(o)[0] !== ridge), "no other customer's ECOs");
  // Unlinking keeps the ECO.
  applyOp(s, priya, "linkEco", { id: rel, eco: e1, on: false });
  assert.deepEqual(ecosOf(s, s.objects[rel]), []);
  assert.ok(s.objects[e1] && !s.objects[e1].deleted);
}
console.log("customer ECOs: ok");
console.log("ALL CHECKS PASSED");
