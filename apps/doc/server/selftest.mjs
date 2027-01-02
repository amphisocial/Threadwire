// Quick checks of the vault rules: node server/selftest.mjs
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { buildDemoVault, DEMO_USERS } from "../src/core/seed.js";
import { applyOp, canRead, canEdit, visibleState, currentVersion, retentionDue, ensureUser } from "../src/core/vault.js";
import { search, browseView, relationships } from "../src/core/search.js";
import { suggestMetadata, answerLocally, summarize, keyInfo } from "../src/core/ai.js";
import { diffLines, diffStats } from "../src/core/diff.js";
import { bomDiff } from "../src/core/bom.js";
import { customersOf, ecosOf, ecoRevisions, ecoUsedBy, TEMPLATES, nextLetter, nextDocNumber, ontology, contractFor, stateOf, upgradeVault, canReadBlob, newVault } from "../src/core/vault.js";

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
assert.deepEqual([...s.settings.templates].sort(), ["customer_ecos", "customer_revisions"]);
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
// Controlled documents: numbers, revisions, release, ECOs and the ontology.
{
  assert.deepEqual(["A", "H", "N", "Y", "AY", "YY"].map(nextLetter), ["B", "J", "P", "AA", "BA", "AAA"]);
  const demo = objs.find((o) => o.title === "Deck cleat DC-7 drawing");
  assert.deepEqual(demo.revs.map((r) => [r.letter, r.state, r.customerRev]), [["A", "released", "1"], ["B", "review", "2"]]);
  assert.match(demo.props.p_docnumber, /^DOC-\d{5}$/);
  assert.equal(stateOf(s, demo).name, "In review");
  assert.ok(s.assignments.some((a) => a.objectId === demo.id && a.rev === "B" && !a.done && a.assignees.includes(alex.id)), "waiting on the owner");
  assert.equal(contractFor(s, demo).title, "Master supply agreement - Harbor Marine");

  const harborId = customersOf(demo)[0];
  const ridgeId = objs.find((o) => o.title === "Ridgeline Trailers LLC").id;
  const f = async (name, text) => { const { sha, size } = await putBlob(text); return { name, size, mime: "text/plain", sha, text }; };
  const before = nextDocNumber(s, "ns_doc");
  assert.throws(() => applyOp(s, priya, "createObject", { classId: "c_controlled", title: "x", props: { p_customer: [harborId] } }), /Contract number/);
  assert.throws(() => applyOp(s, priya, "createObject", { classId: "c_controlled", title: "x", props: { p_customer: [harborId, ridgeId], p_contractno: "K" } }), /one customer/);
  const made = applyOp(s, priya, "createObject", { classId: "c_controlled", title: "Hinge HG-2", props: { p_customer: [harborId], p_contractno: "HM-MSA-0412", p_docnumber: "MINE-1" }, customerRev: "7", files: [await f("hg2.txt", "hinge rev 7")] });
  assert.equal(made.number, before, "the system gives the number, not the person");
  assert.equal(nextDocNumber(s, "ns_doc").slice(-5), String(Number(before.slice(-5)) + 1).padStart(5, "0"));
  const id = made.id;
  const o = s.objects[id];
  assert.equal(o.props.p_revision, "A");
  assert.throws(() => applyOp(s, priya, "checkOut", { id }), /revision/);
  assert.throws(() => applyOp(s, priya, "transition", { id, transition: "x" }), /Release tab/);
  assert.throws(() => applyOp(s, priya, "submitRev", { id, group: false, approvers: [] }), /approver/);
  assert.throws(() => applyOp(s, priya, "submitRev", { id, group: false, approvers: [priya.id] }), /approver/);
  applyOp(s, priya, "submitRev", { id, approvers: [chris.id] });
  assert.deepEqual(o.revs[0].approvals.map((a) => [a.user, a.adhoc]), [[alex.id, false], [sam.id, false], [chris.id, true]]);
  const late = await f("late.txt", "late");
  assert.throws(() => applyOp(s, priya, "addRevFiles", { id, files: [late] }), /locked/);
  assert.throws(() => applyOp(s, priya, "decideRev", { id, decision: "approve", signatureName: priya.name }), /aren't one of the approvers/);
  assert.throws(() => applyOp(s, sam, "decideRev", { id, decision: "approve", signatureName: "Sam" }), /full name/);
  assert.throws(() => applyOp(s, sam, "decideRev", { id, decision: "reject" }), /why/);
  applyOp(s, sam, "decideRev", { id, decision: "reject", comment: "Hole size missing" });
  assert.equal(o.revs[0].state, "draft");
  assert.equal(o.revs[0].rounds.length, 1);
  assert.ok(!s.assignments.some((a) => a.objectId === id && !a.done), "open approvals closed on reject");
  applyOp(s, priya, "addRevFiles", { id, files: [await f("hg2-holes.txt", "holes 6 mm")] });
  applyOp(s, priya, "submitRev", { id });
  applyOp(s, priya, "addRevApprover", { id, rev: "A", user: chris.id });
  for (const u of [alex, sam, chris]) applyOp(s, u, "decideRev", { id, decision: "approve", signatureName: u.name });
  assert.equal(o.revs[0].state, "released");
  assert.throws(() => applyOp(s, priya, "updateMetadata", { id, title: "renamed" }), /Start a new revision/);
  // The customer's ECO leads to rev B.
  const ecoId = applyOp(s, priya, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-5 hinge pin", props: { p_customer: [harborId], p_econumber: "ECO-5" }, files: [await f("eco5.txt", "eco 5")] }).id;
  const otherEco = applyOp(s, priya, "createObject", { type: "eco", classId: "c_custeco", title: "ECO-6 other", props: { p_customer: [ridgeId], p_econumber: "ECO-6" } }).id;
  assert.throws(() => applyOp(s, priya, "reviseDoc", { id, ecos: [otherEco] }), /different customer/);
  assert.equal(o.revs.length, 1, "a failed revise adds nothing");
  applyOp(s, priya, "reviseDoc", { id, reason: "ECO-5", customerRev: "8", ecos: [ecoId] });
  assert.throws(() => applyOp(s, priya, "reviseDoc", { id }), /still a draft/);
  const b = o.revs[1];
  assert.equal(b.letter, "B");
  assert.deepEqual(b.files.map((x) => x.from), ["A", "A"]);
  assert.throws(() => applyOp(s, priya, "linkRevEco", { id, eco: otherEco }), /different customer/);
  applyOp(s, priya, "addRevFiles", { id, eco: ecoId, files: [await f("pin.txt", "pin 8 mm")] });
  applyOp(s, priya, "relateRevFile", { id, rev: "B", sha: b.files[0].sha, eco: ecoId });
  assert.deepEqual(ecoUsedBy(s, ecoId).map((x) => x.id), [id]);
  const g = ontology(s, o, "B");
  const kinds = g.nodes.map((n) => n.kind).sort();
  assert.deepEqual(kinds, ["contract", "customer", "eco", "file", "file", "file", "rev", "rev"]);
  assert.equal(g.edges.filter((e) => e.label === "for").length, 2, "two files tied to the ECO");
  // A customer sees only released revisions and their files.
  const buyer = ensureUser(s, { id: "cleat@harbor.example", name: "Cleat Buyer", role: "portal", customer: harborId });
  applyOp(s, priya, "setPortal", { id, on: true });
  assert.ok(s.objects[ecoId].portal, "its ECO is shared along with it");
  let pv = visibleState(s, buyer).objects[id];
  assert.deepEqual(pv.revs.map((r) => r.letter), ["A"]);
  assert.ok(pv.versions.every((v) => v.rev === "A"));
  assert.equal(pv.props.p_revision, "A");
  const pinSha = b.files.find((x) => x.name === "pin.txt").sha;
  assert.equal(canReadBlob(s, buyer, id, pinSha), false, "draft files stay hidden");
  applyOp(s, priya, "submitRev", { id });
  for (const u of [alex, sam]) applyOp(s, u, "decideRev", { id, decision: "approve", signatureName: u.name });
  assert.deepEqual(o.revs.map((r) => r.state), ["superseded", "released"]);
  pv = visibleState(s, buyer).objects[id];
  assert.deepEqual(pv.revs.map((r) => r.letter), ["A", "B"]);
  assert.equal(canReadBlob(s, buyer, id, pinSha), true);
  // Admin numbering.
  assert.throws(() => applyOp(s, priya, "saveNumbering", { name: "x", prefix: "X-" }), /admin/);
  assert.throws(() => applyOp(s, alex, "saveNumbering", { name: "Docs again", prefix: "doc-" }), /already uses/);
  const ns = applyOp(s, alex, "saveNumbering", { name: "Drawings", prefix: "DWG-", digits: 4, start: 500 });
  assert.equal(ns.next, "DWG-4411", "one past the highest DWG- number already in the vault");
  applyOp(s, alex, "saveClass", { id: "c_dwgctl", type: "document", name: "Customer drawing (numbered)", props: ["p_customer", "p_contractno"], required: ["p_customer", "p_contractno"], controlled: true, numbering: ns.id });
  assert.equal(applyOp(s, priya, "createObject", { classId: "c_dwgctl", title: "Plate", props: { p_customer: [harborId], p_contractno: "K-1" } }).number, "DWG-4411");
  assert.throws(() => applyOp(s, alex, "saveClass", { id: "c_dwgctl", type: "document", name: "x", props: [], required: [], controlled: false }), /stays controlled/);
  // Upgrading twice changes nothing the second time.
  const old = newVault("old");
  assert.equal(upgradeVault(old), false);
  delete old.numbering; old.classes = old.classes.filter((c) => c.id !== "c_controlled");
  assert.equal(upgradeVault(old), true);
  assert.equal(upgradeVault(old), false);
}
console.log("controlled documents: ok");
console.log("ALL CHECKS PASSED");
