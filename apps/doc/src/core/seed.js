// Example vault for the demo: a 40-person metal fabrication shop with three
// customers, two suppliers, three projects and the documents such a shop
// actually keeps. Every name here is made up.

import { applyOp, newVault } from "./vault.js";

export const DEMO_USERS = [
  { id: "alex@yourshop.example", name: "Alex Morgan", role: "admin", title: "Owner" },
  { id: "sam@yourshop.example", name: "Sam Rivera", role: "member", title: "Quality manager" },
  { id: "priya@yourshop.example", name: "Priya Shah", role: "member", title: "Sales" },
  { id: "chris@yourshop.example", name: "Chris Ng", role: "member", title: "Office and HR" },
];

const day = 86400000;

export async function buildDemoVault({ putBlob, now = Date.now() }) {
  const s = newVault("Ridge & Rivet Fabrication");
  s.users = DEMO_USERS.map(({ id, name, role }) => ({ id, name, role }));
  s.groups.find((g) => g.id === "g_approvers").members = ["alex@yourshop.example", "sam@yourshop.example"];
  s.groups.find((g) => g.id === "g_hr").members = ["chris@yourshop.example"];
  const [alex, sam, priya, chris] = s.users;
  const d = (offset) => new Date(now + offset * day).toISOString().slice(0, 10);
  const long = (offset) => new Date(now + offset * day).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  // Spread creation times over the past months so views and audit look lived in.
  let clock = now - 120 * day;
  const tick = (days = 3) => (clock = Math.min(now - 60000, clock + days * day + Math.floor(Math.random() * 3600000)));
  const op = (user, name, args) => applyOp(s, user, name, args, tick(2));
  const file = async (name, text, mime = "text/markdown") => {
    const { sha, size } = await putBlob(text, mime);
    return { name, size, mime, sha, text };
  };

  const mk = (user, type, classId, title, props) => op(user, "createObject", { type, classId, title, props }).id;
  const harbor = mk(priya, "customer", "c_customer", "Harbor Marine Inc.", { p_email: "purchasing@harbormarine.example", p_city: "Duluth, MN", p_owner: priya.id, p_status: "Active" });
  const ridge = mk(priya, "customer", "c_customer", "Ridgeline Trailers LLC", { p_email: "ap@ridgelinetrailers.example", p_city: "Billings, MT", p_owner: priya.id, p_status: "Active" });
  const north = mk(priya, "customer", "c_customer", "Northfield Fabrication", { p_city: "Fargo, ND", p_owner: alex.id, p_status: "Active" });
  const apex = mk(sam, "supplier", "c_supplier", "Apex Steel Supply", { p_email: "orders@apexsteel.example", p_city: "Gary, IN", p_status: "Active" });
  const coastal = mk(sam, "supplier", "c_supplier", "Coastal Coatings Co.", { p_email: "quality@coastalcoatings.example", p_city: "Mobile, AL", p_status: "Active" });
  const pPontoon = mk(alex, "project", "c_project", "Harbor Marine pontoon brackets", { p_customer: [harbor], p_owner: alex.id, p_status: "Active", p_start: d(-110), p_due: d(45) });
  const pAxle = mk(priya, "project", "c_project", "Ridgeline axle mount redesign", { p_customer: [ridge], p_owner: priya.id, p_status: "Active", p_start: d(-40), p_due: d(70) });
  const pBlanket = mk(alex, "project", "c_project", "Northfield 2027 blanket order", { p_customer: [north], p_owner: alex.id, p_status: "On hold", p_start: d(-20) });

  const doc = async (user, classId, title, files, props, extra = {}) => op(user, "createObject", { type: "document", classId, title, files: await Promise.all(files), props, ...extra }).id;
  const move = (user, id, transition, extra = {}) => op(user, "transition", { id, transition, ...extra });

  // 1. Master supply agreement, active, expiring in about two months.
  const msa = await doc(alex, "c_contract", "Master supply agreement - Harbor Marine", [file("Harbor-Marine-MSA.md", `# Master Supply Agreement

This Master Supply Agreement (the "Agreement") is made effective ${long(-300)} between Ridge & Rivet Fabrication ("Supplier") and Harbor Marine Inc. ("Customer").

## 1. Scope
Supplier shall manufacture welded aluminum pontoon brackets and related parts to the drawings Customer issues, including drawing DWG-4410.

## 2. Pricing and payment
Prices are set in each accepted quote. Customer shall pay each invoice within net 30 days of the invoice date. The estimated annual contract value is $186,000.

## 3. Quality
Supplier must keep an ISO 9001 quality system and shall notify Customer within 2 business days of any nonconformance found after shipment. Every lot ships with a certificate of conformance.

## 4. Delivery
Supplier will deliver within the lead time stated on each purchase order. Late deliveries over 5 business days require a written recovery plan.

## 5. Term and renewal
This Agreement expires on ${long(58)}. It renews automatically for one year unless either party gives written notice 60 days before expiry.

## 6. Termination
Either party may terminate for material breach not cured within 30 days of written notice.

Confidential. Signed by Alex Morgan for Supplier and by the Purchasing Director for Customer.`)], { p_contractno: "HM-MSA-0412", p_customer: [harbor], p_owner: alex.id, p_effective: d(-300), p_expiry: d(58), p_amount: 186000, p_conf: "Confidential" });
  move(alex, msa, "t_c_review");
  move(sam, msa, "t_c_ok", { signatureName: sam.name, comment: "Terms match our standard." });
  move(alex, msa, "t_c_signed", { signatureName: alex.name, comment: "Countersigned copy received." });

  // 2. NDA in draft.
  await doc(priya, "c_contract", "Mutual NDA - Ridgeline Trailers", [file("Ridgeline-NDA.md", `# Mutual Non-Disclosure Agreement

This Mutual Non-Disclosure Agreement is entered into as of ${long(-6)} between Ridge & Rivet Fabrication and Ridgeline Trailers LLC.

Each party shall keep the other party's confidential information secret and use it only to evaluate the axle mount redesign. Confidential information includes drawings, pricing and production volumes.

The obligations in this agreement last for 3 years from the effective date. This agreement is governed by the laws of the State of Montana.`)], { p_customer: [ridge], p_owner: priya.id, p_effective: d(-6), p_expiry: d(1089), p_conf: "Confidential" });

  // 3. Quote in review, waiting on Sam.
  const quote = await doc(priya, "c_quote", "Quote Q-2291 axle mount brackets", [file("Q-2291 Ridgeline axle mount.md", `# Quote Q-2291

Customer: Ridgeline Trailers LLC
Project: Ridgeline axle mount redesign
Date: ${long(-3)}

| Item | Qty | Unit price | Total |
|---|---|---|---|
| Axle mount bracket, 3/8 in. A36 steel, powder coated | 400 | $38.50 | $15,400.00 |
| Fixture and first article inspection | 1 | $2,150.00 | $2,150.00 |

Total: $17,550.00

Lead time: 4 weeks after the purchase order. This quote is valid until ${long(27)}.
Payment terms: net 30. Powder coat by Coastal Coatings Co.`)], { p_customer: [ridge], p_project: [pAxle], p_amount: 17550, p_expiry: d(27), p_owner: priya.id });
  move(priya, quote, "t_submit", { assignees: [sam.id] });

  // 4. Purchase order, approved.
  const po = await doc(sam, "c_po", "PO-7781 Apex Steel plate", [file("PO-7781.md", `# Purchase Order PO-7781

Vendor: Apex Steel Supply
Ship to: Ridge & Rivet Fabrication, Dock 2

| Item | Qty | Price |
|---|---|---|
| 6061-T6 aluminum plate, 0.25 in., 48 x 96 | 30 sheets | $412.00 each |

Total: $12,360.00
Delivery date: ${long(9)}
For project: Harbor Marine pontoon brackets.
Mill test reports must ship with the material.`)], { p_supplier: [apex], p_project: [pPontoon], p_docnumber: "PO-7781", p_amount: 12360, p_due: d(9) });
  move(sam, po, "t_submit", { assignees: [alex.id] });
  move(alex, po, "t_approve", { signatureName: alex.name, comment: "Approved, within budget." });

  // 5. Invoice in draft.
  await doc(chris, "c_invoice", "Invoice INV-10432 Harbor Marine", [file("INV-10432.md", `# Invoice INV-10432

Bill to: Harbor Marine Inc., Duluth, MN
Invoice date: ${long(-12)}
Payment terms: net 30
Due date: ${long(18)}

Pontoon bracket, welded, DWG-4410 Rev C: 250 pcs at $61.20 = $15,300.00
Freight: $480.00
Amount due: $15,780.00

Remit to Ridge & Rivet Fabrication. Thank you for your business.`)], { p_customer: [harbor], p_docnumber: "INV-10432", p_amount: 15780, p_due: d(18) });

  // 6. Drawing with two revisions.
  const dwg = await doc(alex, "c_drawing", "DWG-4410 pontoon bracket", [file("DWG-4410 notes.md", `# DWG-4410 Pontoon bracket, Rev B

Material: 6061-T6 aluminum, 0.25 in. plate
Finish: mill finish, deburr all edges
Weld: 5356 filler, continuous fillet 3/16 in.
Hole pattern: 4 x 0.406 in. through, on 3.000 in. bolt circle
Tolerance: +/- 0.010 in. unless noted
Fastener torque at assembly: 35 ft-lb
Inspection: first article plus 1 in 25 sampling`)], { p_project: [pPontoon], p_customer: [harbor], p_docnumber: "DWG-4410", p_revision: "B", p_owner: alex.id });
  move(alex, dwg, "t_d_review");
  move(sam, dwg, "t_d_release", { signatureName: sam.name, comment: "Rev B released." });
  move(alex, dwg, "t_d_revise");
  op(alex, "checkOut", { id: dwg });
  op(alex, "checkIn", { id: dwg, comment: "Rev C: thicker plate and higher torque after field feedback", files: [await file("DWG-4410 notes.md", `# DWG-4410 Pontoon bracket, Rev C

Material: 6061-T6 aluminum, 0.3125 in. plate
Finish: mill finish, deburr all edges
Weld: 5356 filler, continuous fillet 1/4 in.
Hole pattern: 4 x 0.406 in. through, on 3.000 in. bolt circle
Tolerance: +/- 0.010 in. unless noted
Fastener torque at assembly: 42 ft-lb
Inspection: first article plus 1 in 20 sampling
Change from Rev B: plate thickness, weld size, torque and sampling, per Harbor Marine field report.`)] });
  op(alex, "updateMetadata", { id: dwg, props: { p_revision: "C" }, comment: "Revision C" });
  move(alex, dwg, "t_d_review");
  move(sam, dwg, "t_d_release", { signatureName: sam.name, comment: "Rev C released for production." });

  // 7. SOP that is effective and needs everyone's acknowledgement.
  const sop = await doc(sam, "c_sop", "SOP-012 Torque check procedure", [file("SOP-012 Torque check.md", `# SOP-012 Torque check procedure

Purpose: make sure every bolted joint on brackets and frames meets the torque on its drawing before it ships.

Scope: all assembly cells. Applies to DWG-4410 and every drawing that lists a fastener torque.

Responsibilities: the assembler torques and marks each fastener. Quality checks 1 in 20 with a calibrated wrench.

Steps:
1. Check the torque wrench calibration sticker. Do not use a wrench past its due date.
2. Set the wrench to the torque on the current drawing revision.
3. Torque in a cross pattern, then mark each fastener with paint pen.
4. Record the wrench ID and torque on the traveler.
5. If any fastener reads low, stop, tag the part on hold and tell Quality.

Safety: wear eye protection. Keep hands clear of pinch points.

Next review: ${long(150)}.`)], { p_dept: "Quality", p_docnumber: "SOP-012", p_revision: "4", p_owner: sam.id, p_review: d(150) });
  move(sam, sop, "t_d_review");
  move(alex, sop, "t_d_release", { signatureName: alex.name, comment: "Annual review, no changes." });
  op(priya, "acknowledge", { id: sop });

  // 8. SOP draft.
  await doc(sam, "c_sop", "SOP-020 Shipping and packing", [file("SOP-020 Shipping.md", `# SOP-020 Shipping and packing (draft)

Purpose: ship parts undamaged, with the right paperwork, on the promised date.

1. Pull the packing list and certificate of conformance for the order.
2. Wrap brackets in VCI film, 10 per bundle, and band to the pallet.
3. Photograph the pallet and attach the photo to the order.
4. Book the carrier by 2 PM for next-day pickup.

Next review: ${long(-5)}.`)], { p_dept: "Operations", p_docnumber: "SOP-020", p_revision: "1", p_owner: sam.id, p_review: d(-5) });

  // 9. Supplier certificate expiring soon.
  await doc(sam, "c_cert", "ISO 9001 certificate - Coastal Coatings", [file("Coastal-ISO9001.md", `# Certificate of Registration

Coastal Coatings Co., Mobile, AL, is certified to ISO 9001:2015 for powder coating and wet paint of metal parts.

Certificate number: QMS-88213
Issued: ${long(-1055)}
This certificate expires on ${long(40)}.`)], { p_supplier: [coastal], p_docnumber: "QMS-88213", p_expiry: d(40) });

  // 10. Certificate of insurance.
  await doc(chris, "c_cert", "Certificate of insurance - Apex Steel", [file("Apex-COI.md", `# Certificate of Liability Insurance

Insured: Apex Steel Supply, Gary, IN
General liability: $2,000,000 per occurrence
Policy period: ${long(-200)} to ${long(165)}.
Certificate holder: Ridge & Rivet Fabrication.`)], { p_supplier: [apex], p_expiry: d(165) });

  // 11. A customer email saved to the vault.
  await doc(priya, "c_email", "Lead time on bracket reorder", [file("Lead time on bracket reorder.eml", `From: Dana Whitfield <purchasing@harbormarine.example>
To: Priya Shah <priya@yourshop.example>
Date: ${new Date(now - 2 * day).toUTCString()}
Subject: Lead time on bracket reorder

Hi Priya,

We need another 300 pontoon brackets to DWG-4410 Rev C for the spring season. Can you ship by ${long(30)}? Please confirm the price still matches quote Q-2207.

Thanks,
Dana`, "message/rfc822")], { p_from: "Dana Whitfield <purchasing@harbormarine.example>", p_to: "Priya Shah <priya@yourshop.example>", p_sent: d(-2), p_customer: [harbor], p_project: [pPontoon] });

  // 12. HR document, readable only by admins and HR.
  await doc(chris, "c_hr", "Employee handbook 2027", [file("Employee handbook 2027.md", `# Employee handbook 2027

Hours: first shift 6:00 AM to 2:30 PM, second shift 2:30 PM to 11:00 PM.
Paid time off: 10 days in year one, rising to 15 days after three years.
Safety glasses and steel-toe boots are required on the shop floor at all times.
Report injuries to your supervisor the same shift.
This handbook is effective ${long(12)}.`)], { p_owner: chris.id, p_effective: d(12), p_conf: "Internal" });

  // 13. Supplier quality agreement in internal review.
  const sqa = await doc(sam, "c_contract", "Supplier quality agreement - Coastal Coatings", [file("Coastal-SQA.md", `# Supplier Quality Agreement

This agreement is made effective ${long(10)} between Ridge & Rivet Fabrication and Coastal Coatings Co.

Coastal Coatings shall keep ISO 9001 registration current and send the new certificate before the old one expires.
Coastal Coatings must report any change of powder supplier 30 days in advance.
Each lot shall ship with film thickness readings. Rejected lots will be recoated at no charge within 5 business days.

This agreement expires on ${long(740)}.`)], { p_supplier: [coastal], p_owner: sam.id, p_effective: d(10), p_expiry: d(740) });
  move(sam, sqa, "t_c_review", { assignees: [alex.id] });

  // 14. Quote template.
  await doc(priya, "c_quote", "Template: standard quote", [file("Quote template.md", `# Quote {{Document number}}

Customer: {{Customer}}
Project: {{Project}}
Date: {{Today}}

| Item | Qty | Unit price | Total |
|---|---|---|---|
|  |  |  |  |

Lead time: 4 weeks after the purchase order. This quote is valid for 30 days.
Payment terms: net 30.

Prepared by {{Owner}}.`)], { p_customer: [north], p_owner: priya.id }, { isTemplate: true, workflow: null });

  // 15. A part built to the customer's drawing and BOM: two customer
  // revisions, the one released for build now, and what shipped at each.
  op(alex, "addTemplate", { template: "customer_revisions" });
  // The customer runs its own engineering changes and sends the ECO with each
  // new drawing revision. These are kept as Customer ECO records with the
  // customer's own paperwork, and linked to the revisions they changed.
  const eco = async (number, title, dateOffset, text) => doc(alex, "c_custeco", `${number} ${title}`, [file(`${number}.md`, text)], { p_customer: [harbor], p_econumber: number, p_ecodate: d(dateOffset), p_owner: alex.id }, { type: "eco" });
  const ecoB = await eco("ECO-2207", "Release PB-2 for production", -95, "# Harbor Marine engineering change order ECO-2207\n\nAffected part: HM-PB-2 pontoon bracket\nNew revision: B\nReason for change: first production release after prototype trials.\nEffectivity: all orders from this date.\nDisposition of stock: not applicable.");
  const ecoC = await eco("ECO-2311", "Add third gusset and isolation pad to PB-2", -30, "# Harbor Marine engineering change order ECO-2311\n\nAffected parts: HM-PB-2 drawing and bill of materials\nOld revision: B. New revision: C\nReason for change: field reports of cracking at the base plate weld on high-load pontoons.\nChange: add a third gusset, add an EPDM isolation pad under the base plate, increase bolts from 4 to 6.\nEffectivity: next order after release.\nDisposition of stock: use up rev B parts already built.");
  const pb2 = mk(alex, "product", "c_product", "Pontoon bracket PB-2", { p_customer: [harbor], p_partno: "HM-PB-2", p_owner: alex.id, p_status: "Active" });
  const bom = (rev, screws, gusset) => `Find,Part number,Description,Qty
1,AL-6061-PL,Base plate 6061-T6 3/8 in,1
2,AL-6061-GU,Gusset 6061-T6 1/4 in,${gusset}
3,SS-316-HHB,Hex bolt 316 SS 3/8-16 x 1.25,${screws}
4,SS-316-NUT,Nylock nut 316 SS 3/8-16,${screws}
${rev === "C" ? "5,EPDM-PAD-2,EPDM isolation pad,1\n" : ""}`;
  const pbBom = await doc(alex, "c_custbom", "HM-PB-2 bill of materials", [file("HM-PB-2 BOM.csv", bom("B", 4, 2), "text/csv")], { p_customer: [harbor], p_product: pb2, p_revision: "B", p_ecos: [ecoB], p_owner: alex.id });
  move(sam, pbBom, "t_cr_release", { signatureName: sam.name, comment: "Rev B checked against the drawing" });
  const pbDwg = await doc(alex, "c_custdrawing", "HM-PB-2 bracket drawing", [file("HM-PB-2 drawing notes.md", "# HM-PB-2 pontoon bracket, rev B\n\nMaterial 6061-T6. Weld per AWS D1.2. Break all edges 0.02 in.")], { p_customer: [harbor], p_product: pb2, p_docnumber: "HM-PB-2", p_revision: "B", p_ecos: [ecoB], p_owner: alex.id });
  move(sam, pbDwg, "t_cr_release", { signatureName: sam.name });
  await doc(priya, "c_shipment", "Harbor PO 7781 - 120 x HM-PB-2", [file("PO-7781 certificate of conformance.md", "# Certificate of conformance\n\n120 pcs HM-PB-2 rev B, lot 24-311, built to Harbor Marine drawing HM-PB-2 rev B.")], { p_customer: [harbor], p_product: pb2, p_revbuilt: "B", p_qty: 120, p_shipdate: d(-50), p_order: "PO-7781", p_lot: "24-311" }, { type: "shipment" });
  // Harbor sends rev C: a third gusset, longer bolts count, and an isolation pad.
  for (const [id, text, name] of [[pbBom, bom("C", 6, 3), "HM-PB-2 BOM.csv"], [pbDwg, "# HM-PB-2 pontoon bracket, rev C\n\nMaterial 6061-T6. Weld per AWS D1.2. Break all edges 0.02 in.\nAdd third gusset. Add EPDM isolation pad under base plate.", "HM-PB-2 drawing notes.md"]]) {
    move(alex, id, "t_cr_newrev", { comment: "Rev C received from Harbor Marine under ECO-2311" });
    op(alex, "checkOut", { id });
    op(alex, "updateMetadata", { id, props: { ...s.objects[id].props, p_revision: "C", p_ecos: [ecoC] } });
    op(alex, "checkIn", { id, replaceFile: await file(name, text, name.endsWith(".csv") ? "text/csv" : "text/markdown"), comment: "Rev C from customer" });
    move(sam, id, "t_cr_release", { signatureName: sam.name });
  }
  await doc(priya, "c_shipment", "Harbor PO 7920 - 80 x HM-PB-2", [file("PO-7920 certificate of conformance.md", "# Certificate of conformance\n\n80 pcs HM-PB-2 rev C, lot 24-388.")], { p_customer: [harbor], p_product: pb2, p_revbuilt: "C", p_qty: 80, p_shipdate: d(-6), p_order: "PO-7920", p_lot: "24-388" }, { type: "shipment" });

  // 16. A controlled document: numbered by the system, released revision by
  // revision. Rev A went through release; the customer then sent an ECO, and
  // rev B, built for it, is waiting on the last approval.
  const ctl = (await doc(priya, "c_controlled", "Deck cleat DC-7 drawing", [
    file("DC-7 drawing rev 1.md", "# DC-7 deck cleat, customer rev 1\n\nMaterial 316 stainless. Two 1/4-20 mounting holes, 3.0 in centers. Electropolish."),
    file("DC-7 material spec.md", "# DC-7 material and finish\n\n316 stainless bar per ASTM A276. Electropolish per ASTM B912. Passivate per A967."),
  ], { p_customer: [harbor], p_contractno: "HM-MSA-0412", p_owner: priya.id }, { customerRev: "1", note: "First release to Harbor Marine's drawing." }));
  op(priya, "submitRev", { id: ctl, comment: "Checked against Harbor's drawing" });
  op(sam, "decideRev", { id: ctl, decision: "approve", signatureName: sam.name, comment: "Dimensions and material checked" });
  op(alex, "decideRev", { id: ctl, decision: "approve", signatureName: alex.name });
  const ecoCl = await eco("ECO-2405", "Wider hole spacing on DC-7", -12, "# Harbor Marine engineering change order ECO-2405\n\nAffected part: DC-7 deck cleat\nCustomer revision: 1 to 2\nReason for change: matches the new deck rail spacing.\nChange: mounting holes from 3.0 in to 3.5 in centers; add a load check.\nEffectivity: next order after release.");
  op(priya, "reviseDoc", { id: ctl, reason: "Harbor Marine ECO-2405: wider hole spacing", customerRev: "2", ecos: [ecoCl] });
  const oldDwg = s.objects[ctl].revs[1].files.find((f) => f.name.startsWith("DC-7 drawing"));
  op(priya, "removeRevFile", { id: ctl, rev: "B", sha: oldDwg.sha });
  op(priya, "addRevFiles", { id: ctl, rev: "B", eco: ecoCl, files: await Promise.all([
    file("DC-7 drawing rev 2.md", "# DC-7 deck cleat, customer rev 2\n\nMaterial 316 stainless. Two 1/4-20 mounting holes, 3.5 in centers. Electropolish."),
    file("DC-7 load check.md", "# DC-7 load check for 3.5 in hole spacing\n\nWorking load 1,200 lbf. Safety factor 4.1 at the new spacing. Passes."),
  ]) });
  op(priya, "submitRev", { id: ctl, approvers: [chris.id], comment: "Rev B for ECO-2405" });
  op(sam, "decideRev", { id: ctl, decision: "approve", signatureName: sam.name, comment: "Load check reviewed" });
  op(chris, "decideRev", { id: ctl, decision: "approve", signatureName: chris.name, comment: "Packaging note unchanged" });

  // Recent activity for the owner.
  op(alex, "comment", { id: msa, text: "@Priya renewal notice is due 60 days before expiry. Can you check pricing with Harbor first?" });
  op(alex, "favorite", { id: msa });
  op(alex, "favorite", { id: dwg });
  op(alex, "checkOut", { id: await doc(alex, "c_other", "Shop floor layout ideas", [file("Layout ideas.md", "# Shop floor layout ideas\n\nMove the saw next to the plate rack. Add a second weld cell for bracket volume from Harbor Marine.")], { p_project: [pPontoon], p_keywords: "layout, weld cell" }) });
  for (const id of [msa, dwg, quote, sop]) op(alex, "opened", { id });
  s.audit.sort((a, b) => (a.at < b.at ? -1 : 1));
  return s;
}
