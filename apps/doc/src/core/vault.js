// Threadwire Docs vault core.
//
// One vault = everything a company keeps: object types (documents, customers,
// projects, suppliers), classes and properties (the metadata structure),
// workflows, objects with their full version history, assignments, views,
// share links, notifications and the audit trail.
//
// Every change goes through applyOp(state, user, op, args), which checks
// permissions, records a new version where M-Files would, and writes the audit
// log. The same file runs in the browser (demo vault kept in IndexedDB) and in
// the document API on the server (server/doc-api.cjs), so the rules are
// identical in both places.

export const VAULT_FORMAT = 1;

let counter = 0;
export function uid(prefix = "id") {
  counter = (counter + 1) % 1e6;
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rnd}`;
}

export function token(len = 24) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let s = "";
  const cr = typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues ? globalThis.crypto : null;
  const buf = new Uint8Array(len);
  if (cr) cr.getRandomValues(buf);
  else for (let i = 0; i < len; i++) buf[i] = Math.floor(Math.random() * 256);
  for (let i = 0; i < len; i++) s += abc[buf[i] % abc.length];
  return s;
}

const iso = (d) => new Date(d).toISOString();
const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

// ---------------------------------------------------------------------------
// Default metadata structure for a small company
// ---------------------------------------------------------------------------

export function defaultStructure() {
  const objectTypes = [
    { id: "document", name: "Document", plural: "Documents", icon: "file", hasFiles: true },
    { id: "customer", name: "Customer", plural: "Customers", icon: "building", hasFiles: false },
    { id: "project", name: "Project", plural: "Projects", icon: "folder-kanban", hasFiles: false },
    { id: "supplier", name: "Supplier", plural: "Suppliers", icon: "truck", hasFiles: false },
  ];

  const props = [
    { id: "p_customer", name: "Customer", type: "lookup", lookup: "customer", multi: true },
    { id: "p_project", name: "Project", type: "lookup", lookup: "project", multi: true },
    { id: "p_supplier", name: "Supplier", type: "lookup", lookup: "supplier", multi: true },
    { id: "p_owner", name: "Owner", type: "user" },
    { id: "p_docnumber", name: "Document number", type: "text" },
    { id: "p_revision", name: "Revision", type: "text" },
    { id: "p_effective", name: "Effective date", type: "date" },
    { id: "p_expiry", name: "Expiry date", type: "date" },
    { id: "p_review", name: "Next review", type: "date" },
    { id: "p_amount", name: "Amount", type: "number", unit: "USD" },
    { id: "p_dept", name: "Department", type: "choice", options: ["Sales", "Operations", "Quality", "Finance", "HR", "Engineering", "Purchasing"] },
    { id: "p_conf", name: "Confidentiality", type: "choice", options: ["Public", "Internal", "Confidential"] },
    { id: "p_keywords", name: "Keywords", type: "text" },
    { id: "p_from", name: "From", type: "text" },
    { id: "p_to", name: "To", type: "text" },
    { id: "p_sent", name: "Sent", type: "date" },
    { id: "p_email", name: "Email", type: "text" },
    { id: "p_phone", name: "Phone", type: "text" },
    { id: "p_city", name: "City", type: "text" },
    { id: "p_status", name: "Status", type: "choice", options: ["Active", "On hold", "Closed"] },
    { id: "p_start", name: "Start date", type: "date" },
    { id: "p_due", name: "Due date", type: "date" },
  ];

  const workflows = [
    {
      id: "wf_approval",
      name: "Review and approve",
      states: [
        { id: "draft", name: "Draft", color: "#8A96A8" },
        { id: "review", name: "In review", color: "#F0A93B" },
        { id: "approved", name: "Approved", color: "#2BC4B0", locked: true, final: true },
        { id: "rejected", name: "Rejected", color: "#F0646A" },
      ],
      transitions: [
        { id: "t_submit", from: "draft", to: "review", name: "Send for review", assign: "approvers" },
        { id: "t_approve", from: "review", to: "approved", name: "Approve", signature: "Approved", approverOnly: true },
        { id: "t_reject", from: "review", to: "rejected", name: "Reject", approverOnly: true, needsComment: true },
        { id: "t_redo", from: "rejected", to: "draft", name: "Rework" },
        { id: "t_reopen", from: "approved", to: "draft", name: "Reopen", adminOnly: true },
      ],
    },
    {
      id: "wf_contract",
      name: "Contract lifecycle",
      states: [
        { id: "draft", name: "Draft", color: "#8A96A8" },
        { id: "legal", name: "Internal review", color: "#F0A93B" },
        { id: "signature", name: "Out for signature", color: "#7AA7FF" },
        { id: "active", name: "Active", color: "#2BC4B0", locked: true },
        { id: "ended", name: "Expired or ended", color: "#5B6577", locked: true, final: true },
      ],
      transitions: [
        { id: "t_c_review", from: "draft", to: "legal", name: "Send for internal review", assign: "approvers" },
        { id: "t_c_ok", from: "legal", to: "signature", name: "Approve for signature", signature: "Reviewed and approved", approverOnly: true },
        { id: "t_c_back", from: "legal", to: "draft", name: "Send back", approverOnly: true, needsComment: true },
        { id: "t_c_signed", from: "signature", to: "active", name: "Mark as signed", signature: "Countersigned" },
        { id: "t_c_end", from: "active", to: "ended", name: "End contract" },
        { id: "t_c_amend", from: "active", to: "draft", name: "Start an amendment" },
      ],
    },
    {
      id: "wf_doccontrol",
      name: "Document control",
      states: [
        { id: "draft", name: "Draft", color: "#8A96A8" },
        { id: "review", name: "In review", color: "#F0A93B" },
        { id: "effective", name: "Effective", color: "#2BC4B0", locked: true, requireAck: true },
        { id: "obsolete", name: "Obsolete", color: "#5B6577", locked: true, final: true },
      ],
      transitions: [
        { id: "t_d_review", from: "draft", to: "review", name: "Send for review", assign: "approvers" },
        { id: "t_d_release", from: "review", to: "effective", name: "Release", signature: "Approved for release", approverOnly: true },
        { id: "t_d_back", from: "review", to: "draft", name: "Send back", approverOnly: true, needsComment: true },
        { id: "t_d_revise", from: "effective", to: "draft", name: "Start a new revision" },
        { id: "t_d_obsolete", from: "effective", to: "obsolete", name: "Make obsolete", adminOnly: true },
      ],
    },
  ];

  const classes = [
    { id: "c_contract", type: "document", name: "Contract", props: ["p_customer", "p_supplier", "p_owner", "p_effective", "p_expiry", "p_amount", "p_conf"], required: ["p_owner"], workflow: "wf_contract", retention: { basis: "p_expiry", years: 7, action: "review" }, keywords: "contract agreement nda non-disclosure terms parties hereby whereas term termination governing law indemn", defaultAcl: null },
    { id: "c_quote", type: "document", name: "Quote", props: ["p_customer", "p_project", "p_amount", "p_expiry", "p_owner"], required: ["p_customer"], workflow: "wf_approval", retention: { basis: "created", years: 3, action: "archive" }, keywords: "quote quotation proposal estimate pricing valid lead time unit price total" },
    { id: "c_po", type: "document", name: "Purchase order", props: ["p_supplier", "p_project", "p_docnumber", "p_amount", "p_due"], required: ["p_supplier"], workflow: "wf_approval", retention: { basis: "created", years: 7, action: "archive" }, keywords: "purchase order po ship to vendor supplier qty quantity delivery date bill to" },
    { id: "c_invoice", type: "document", name: "Invoice", props: ["p_customer", "p_supplier", "p_docnumber", "p_amount", "p_due"], required: ["p_docnumber"], workflow: "wf_approval", retention: { basis: "created", years: 7, action: "review" }, keywords: "invoice amount due remit payment terms net 30 balance tax subtotal" },
    { id: "c_drawing", type: "document", name: "Drawing or spec", props: ["p_project", "p_customer", "p_docnumber", "p_revision", "p_owner"], required: ["p_docnumber", "p_revision"], workflow: "wf_doccontrol", retention: { basis: "created", years: 10, action: "review" }, keywords: "drawing specification spec tolerance dimension material finish revision rev mm inch torque" },
    { id: "c_sop", type: "document", name: "Procedure (SOP)", props: ["p_dept", "p_docnumber", "p_revision", "p_owner", "p_review"], required: ["p_dept", "p_owner"], workflow: "wf_doccontrol", retention: { basis: "created", years: 10, action: "review" }, keywords: "procedure sop work instruction step purpose scope responsibilities safety ppe policy" },
    { id: "c_cert", type: "document", name: "Certificate", props: ["p_supplier", "p_customer", "p_docnumber", "p_expiry"], required: [], workflow: null, retention: { basis: "p_expiry", years: 5, action: "archive" }, keywords: "certificate conformance coc iso 9001 certified insurance liability expires accreditation" },
    { id: "c_hr", type: "document", name: "HR document", props: ["p_owner", "p_effective", "p_conf"], required: [], workflow: null, retention: { basis: "created", years: 7, action: "review" }, keywords: "employee employment offer letter salary benefits handbook leave payroll", defaultAcl: { read: ["role:admin", "group:g_hr"], edit: ["role:admin", "group:g_hr"] } },
    { id: "c_email", type: "document", name: "Email", props: ["p_from", "p_to", "p_sent", "p_customer", "p_project"], required: [], workflow: null, retention: { basis: "created", years: 3, action: "archive" }, keywords: "from to subject sent regards thanks" },
    { id: "c_other", type: "document", name: "Other document", props: ["p_customer", "p_project", "p_keywords"], required: [], workflow: null, retention: null, keywords: "" },
    { id: "c_customer", type: "customer", name: "Customer", props: ["p_email", "p_phone", "p_city", "p_owner", "p_status"], required: [], workflow: null },
    { id: "c_project", type: "project", name: "Project", props: ["p_customer", "p_owner", "p_status", "p_start", "p_due"], required: [], workflow: null },
    { id: "c_supplier", type: "supplier", name: "Supplier", props: ["p_email", "p_phone", "p_city", "p_status"], required: [], workflow: null },
  ];

  const views = [
    { id: "v_class", name: "By document class", builtin: true, filter: { type: "document" }, groupBy: ["class"] },
    { id: "v_customer", name: "By customer", builtin: true, filter: { type: "document" }, groupBy: ["p_customer", "class"] },
    { id: "v_project", name: "By project", builtin: true, filter: { type: "document" }, groupBy: ["p_project", "class"] },
    { id: "v_state", name: "By workflow state", builtin: true, filter: { type: "document" }, groupBy: ["workflow", "state"] },
    { id: "v_expiring", name: "Expiring in 90 days", builtin: true, filter: { type: "document", expiringDays: 90 }, groupBy: ["class"] },
    { id: "v_customers", name: "Customers", builtin: true, filter: { type: "customer" }, groupBy: [] },
    { id: "v_projects", name: "Projects", builtin: true, filter: { type: "project" }, groupBy: ["p_status"] },
    { id: "v_suppliers", name: "Suppliers", builtin: true, filter: { type: "supplier" }, groupBy: [] },
  ];

  return { objectTypes, props, workflows, classes, views };
}

export function emptyVault(name = "Company vault", now = Date.now()) {
  const s = defaultStructure();
  return {
    format: VAULT_FORMAT,
    rev: 0,
    name,
    createdAt: iso(now),
    users: [],
    groups: [
      { id: "g_approvers", name: "Approvers", members: [] },
      { id: "g_hr", name: "HR", members: [] },
    ],
    ...s,
    objects: {},
    assignments: [],
    audit: [],
    notifications: [],
    shareLinks: [],
    recent: {},
    settings: { duplicateDetection: true, aiSuggestions: true },
  };
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export const getClass = (s, id) => s.classes.find((c) => c.id === id);
export const getProp = (s, id) => s.props.find((p) => p.id === id);
export const getWorkflow = (s, id) => s.workflows.find((w) => w.id === id);
export const getType = (s, id) => s.objectTypes.find((t) => t.id === id);
export const getUser = (s, id) => s.users.find((u) => u.id === id);

export function userName(s, id) {
  if (!id) return "";
  const u = getUser(s, id);
  return u ? u.name : id;
}

export function currentVersion(obj) {
  return obj.versions[obj.versions.length - 1];
}

export function stateOf(s, obj) {
  if (!obj.workflow) return null;
  const wf = getWorkflow(s, obj.workflow.id);
  if (!wf) return null;
  return wf.states.find((x) => x.id === obj.workflow.state) || null;
}

export function displayValue(s, propId, value) {
  const p = getProp(s, propId);
  if (value === undefined || value === null || value === "" || (Array.isArray(value) && !value.length)) return "";
  if (!p) return String(value);
  if (p.type === "lookup") {
    const ids = Array.isArray(value) ? value : [value];
    return ids.map((id) => (s.objects[id] ? s.objects[id].title : "(removed)")).join(", ");
  }
  if (p.type === "user") return userName(s, value);
  if (p.type === "number") {
    const n = Number(value);
    if (Number.isNaN(n)) return String(value);
    return p.unit === "USD" ? "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 }) : n.toLocaleString("en-US");
  }
  if (p.type === "date") return String(value).slice(0, 10);
  if (p.type === "bool") return value ? "Yes" : "No";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export function isAdmin(user) {
  return !!user && user.role === "admin";
}

// Someone from one of the company's customers, signed in to the customer
// portal. They see only what is shared with their own company, and can add
// files only to classes the admin opened to the portal.
export function isPortal(user) {
  return !!user && user.role === "portal";
}

export const customersOf = (o) => [].concat((o && o.props && o.props.p_customer) || []);

function portalCanRead(s, user, obj) {
  if (obj.deleted || obj.isTemplate || !user.customer) return false;
  if (obj.id === user.customer) return true;
  // Only records that belong to this one customer and no other, so one
  // customer's drawings can never show up for another.
  const cs = customersOf(obj);
  if (cs.length !== 1 || cs[0] !== user.customer) return false;
  if (obj.type === "product") return true;
  return obj.createdBy === user.id || obj.portal === true;
}

function principalMatches(s, user, p) {
  if (isPortal(user)) return false;
  if (p === "everyone") return true;
  if (p === "role:admin") return isAdmin(user);
  if (p.startsWith("user:")) return p.slice(5) === user.id;
  if (p.startsWith("group:")) {
    const g = s.groups.find((x) => x.id === p.slice(6));
    return !!g && g.members.includes(user.id);
  }
  return false;
}

export function effectiveAcl(s, obj) {
  if (obj.acl) return obj.acl;
  const cls = getClass(s, obj.classId);
  if (cls && cls.defaultAcl) return cls.defaultAcl;
  return { read: ["everyone"], edit: ["everyone"] };
}

export function canRead(s, user, obj) {
  if (!user || !obj) return false;
  if (isPortal(user)) return portalCanRead(s, user, obj);
  if (isAdmin(user) || obj.createdBy === user.id) return true;
  const acl = effectiveAcl(s, obj);
  return [...(acl.read || []), ...(acl.edit || [])].some((p) => principalMatches(s, user, p));
}

export function canEdit(s, user, obj) {
  if (!user || !obj || obj.deleted) return false;
  if (isPortal(user)) return false;
  // A locked state (approved, effective, active) stops edits for everyone,
  // admins too. Move it back in its workflow to change it.
  const st = stateOf(s, obj);
  if (st && st.locked) return false;
  if (isAdmin(user)) return true;
  const acl = effectiveAcl(s, obj);
  return obj.createdBy === user.id || (acl.edit || []).some((p) => principalMatches(s, user, p));
}

export function isApprover(s, user) {
  if (isPortal(user)) return false;
  if (isAdmin(user)) return true;
  const g = s.groups.find((x) => x.id === "g_approvers");
  return !!g && g.members.includes(user.id);
}

function deny(msg) {
  const e = new Error(msg);
  e.status = 403;
  throw e;
}
function bad(msg) {
  const e = new Error(msg);
  e.status = 400;
  throw e;
}

// ---------------------------------------------------------------------------
// Audit, notifications
// ---------------------------------------------------------------------------

function audit(s, user, action, obj, detail, now) {
  s.audit.push({
    id: uid("a"),
    at: iso(now),
    by: user ? user.id : "system",
    action,
    objectId: obj ? obj.id : null,
    title: obj ? obj.title : null,
    detail: detail || "",
  });
  if (s.audit.length > 20000) s.audit.splice(0, s.audit.length - 20000);
}

function notify(s, to, text, obj, now, from) {
  if (!to || to === from) return;
  s.notifications.push({ id: uid("n"), to, at: iso(now), text, objectId: obj ? obj.id : null, read: false });
  if (s.notifications.length > 5000) s.notifications.splice(0, s.notifications.length - 5000);
}

function touchRecent(s, user, obj) {
  if (!user || !obj) return;
  const list = (s.recent[user.id] = (s.recent[user.id] || []).filter((id) => id !== obj.id));
  list.unshift(obj.id);
  if (list.length > 30) list.length = 30;
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function cleanProps(s, cls, props) {
  const out = {};
  const allowed = new Set(cls ? cls.props : []);
  for (const [k, v] of Object.entries(props || {})) {
    if (!allowed.has(k)) continue;
    const p = getProp(s, k);
    if (!p) continue;
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue;
    if (p.type === "number") {
      const n = Number(String(v).replace(/[$,\s]/g, ""));
      if (!Number.isNaN(n)) out[k] = n;
    } else if (p.type === "date") {
      const d = String(v).slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out[k] = d;
    } else if (p.type === "lookup") {
      const ids = (Array.isArray(v) ? v : [v]).filter((id) => s.objects[id] && s.objects[id].type === p.lookup && !s.objects[id].deleted);
      if (ids.length) out[k] = p.multi ? ids : ids[0];
    } else if (p.type === "choice") {
      if (!p.options || p.options.includes(v)) out[k] = v;
    } else if (p.type === "bool") {
      out[k] = !!v;
    } else {
      out[k] = String(v).slice(0, 2000);
    }
  }
  return out;
}

function checkRequired(s, cls, props) {
  if (!cls) return;
  const missing = (cls.required || []).filter((id) => props[id] === undefined);
  if (missing.length) bad("Fill in " + missing.map((id) => getProp(s, id)?.name || id).join(", ") + " first.");
}

function cleanFiles(files) {
  return (files || []).map((f) => ({
    name: String(f.name || "file").slice(0, 255),
    size: Number(f.size) || 0,
    mime: String(f.mime || "application/octet-stream").slice(0, 120),
    sha: String(f.sha || ""),
    text: typeof f.text === "string" ? f.text.slice(0, 400000) : "",
  })).filter((f) => /^[a-f0-9]{64}$/.test(f.sha));
}

// ---------------------------------------------------------------------------
// Duplicates
// ---------------------------------------------------------------------------

export function findDuplicates(s, files, exceptId) {
  const shas = new Set((files || []).map((f) => f.sha));
  const hits = [];
  if (!shas.size) return hits;
  for (const o of Object.values(s.objects)) {
    if (o.deleted || o.id === exceptId) continue;
    const cur = currentVersion(o);
    if (cur && cur.files.some((f) => shas.has(f.sha))) hits.push(o.id);
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Operations
// ---------------------------------------------------------------------------

function mustObj(s, id) {
  const o = s.objects[id];
  if (!o) bad("That document no longer exists.");
  return o;
}

function newVersion(s, user, obj, { files, props, title, comment, signature }, now) {
  const prev = currentVersion(obj);
  const v = {
    v: prev ? prev.v + 1 : 1,
    at: iso(now),
    by: user.id,
    comment: comment || "",
    title: title !== undefined ? title : obj.title,
    files: files !== undefined ? files : prev ? clone(prev.files) : [],
    props: clone(props !== undefined ? props : obj.props),
  };
  if (signature) v.signature = signature;
  obj.versions.push(v);
  obj.title = v.title;
  obj.props = clone(v.props);
  obj.modifiedAt = v.at;
  obj.modifiedBy = user.id;
  return v;
}

function startAssignment(s, user, obj, { assignees, title, kind, due, transitionId }, now) {
  const list = [...new Set((assignees || []).filter((id) => getUser(s, id)))];
  if (!list.length) return null;
  const a = {
    id: uid("as"),
    objectId: obj.id,
    title: title || "Review " + obj.title,
    kind: kind || "task",
    assignees: list,
    due: due || null,
    createdBy: user.id,
    createdAt: iso(now),
    done: false,
    completedBy: [],
    outcome: null,
    transitionId: transitionId || null,
  };
  s.assignments.push(a);
  for (const id of list) notify(s, id, `${userName(s, user.id)} assigned you: ${a.title}`, obj, now, user.id);
  return a;
}

function approverIds(s) {
  const g = s.groups.find((x) => x.id === "g_approvers");
  const ids = g && g.members.length ? g.members : s.users.filter((u) => u.role === "admin").map((u) => u.id);
  return ids.filter((id) => !isPortal(getUser(s, id)));
}

export const OPS = {
  // --- objects -----------------------------------------------------------
  createObject(s, user, a, now) {
    const type = getType(s, a.type || "document");
    if (!type) bad("Unknown object type.");
    const cls = getClass(s, a.classId) || s.classes.find((c) => c.type === type.id);
    if (!cls || cls.type !== type.id) bad("Pick a class for this " + type.name.toLowerCase() + ".");
    const title = String(a.title || "").trim().slice(0, 300);
    if (!title) bad("Give it a name.");
    const portal = isPortal(user);
    if (portal) {
      if (!cls.portalUpload) deny("You can't add that kind of document here.");
      if (!getProp(s, "p_customer") || !cls.props.includes("p_customer")) deny("You can't add that kind of document here.");
      a = { ...a, acl: null, isTemplate: false, workflow: undefined, props: { ...(a.props || {}), p_customer: [user.customer] } };
      // Links to other records (a product, say) must be ones this customer can see.
      for (const pid of cls.props) {
        const pd = getProp(s, pid);
        if (pd && pd.type === "user") { delete a.props[pid]; continue; } // staff names aren't picked from the portal
        if (!pd || pd.type !== "lookup" || pid === "p_customer" || a.props[pid] == null || a.props[pid] === "") continue;
        for (const id of [].concat(a.props[pid])) {
          const o = s.objects[id];
          if (!o || !portalCanRead(s, user, o)) deny("You can't link to that.");
        }
      }
    }
    const props = cleanProps(s, cls, a.props);
    if (cls.props.includes("p_owner") && !props.p_owner) props.p_owner = user.id;
    checkRequired(s, cls, props);
    checkSameCustomer(s, cls, props);
    const files = type.hasFiles ? cleanFiles(a.files) : [];
    const id = uid(type.id === "document" ? "d" : type.id.slice(0, 3));
    const obj = {
      id,
      type: type.id,
      classId: cls.id,
      title,
      props,
      versions: [],
      createdAt: iso(now),
      createdBy: user.id,
      modifiedAt: iso(now),
      modifiedBy: user.id,
      checkedOutBy: null,
      checkedOutAt: null,
      workflow: null,
      acl: a.acl ? normalizeAcl(a.acl) : null,
      comments: [],
      acks: [],
      favoritesBy: [],
      deleted: false,
      archived: false,
      isTemplate: !!a.isTemplate,
      retention: null,
      portal: portal ? true : !!a.portal,
    };
    s.objects[id] = obj;
    newVersion(s, user, obj, { files, props, title, comment: a.comment || "Created" }, now);
    const wfId = a.workflow === undefined ? cls.workflow : a.workflow;
    if (wfId && getWorkflow(s, wfId)) {
      const wf = getWorkflow(s, wfId);
      obj.workflow = { id: wf.id, state: wf.states[0].id, history: [{ at: iso(now), by: user.id, to: wf.states[0].id, name: "Started" }] };
    }
    const dups = s.settings.duplicateDetection && !portal ? findDuplicates(s, files, id) : [];
    audit(s, user, "created", obj, `${cls.name}${files.length ? ", " + files.map((f) => f.name).join(", ") : ""}`, now);
    if (dups.length) audit(s, user, "duplicate-detected", obj, "Same file as " + dups.map((d) => s.objects[d].title).join(", "), now);
    touchRecent(s, user, obj);
    if (portal) {
      // Tell the people who look after this customer that something came in.
      const cust = s.objects[user.customer];
      const to = cust && cust.props.p_owner ? [cust.props.p_owner] : s.users.filter((u) => u.role === "admin").map((u) => u.id);
      for (const t of to) notify(s, t, `${userName(s, user.id)} from ${cust ? cust.title : "a customer"} added ${title} in the customer portal`, obj, now, user.id);
    }
    return { id, duplicates: dups };
  },

  updateMetadata(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canEdit(s, user, obj)) deny(stateOf(s, obj)?.locked ? `"${obj.title}" is ${stateOf(s, obj).name.toLowerCase()} and locked. Move it back in its workflow to change it.` : "You can't edit this document.");
    if (obj.checkedOutBy && obj.checkedOutBy !== user.id) deny(`${userName(s, obj.checkedOutBy)} has this checked out.`);
    let cls = getClass(s, obj.classId);
    if (a.classId && a.classId !== obj.classId) {
      const nc = getClass(s, a.classId);
      if (!nc || nc.type !== obj.type) bad("That class doesn't fit this object.");
      obj.classId = nc.id;
      cls = nc;
    }
    const merged = { ...obj.props, ...(a.props || {}) };
    for (const [k, v] of Object.entries(a.props || {})) if (v === null || v === "") delete merged[k];
    const props = cleanProps(s, cls, merged);
    checkRequired(s, cls, props);
    checkSameCustomer(s, cls, props);
    if (getType(s, obj.type)?.sameCustomer && JSON.stringify(customersOf({ props })) !== JSON.stringify(customersOf(obj))) {
      const used = ecoUsedBy(s, obj.id);
      if (used.length) bad(`${used.length === 1 ? used[0].title + " is" : used.length + " records are"} linked to this under its current customer. Unlink ${used.length === 1 ? "it" : "them"} first.`);
    }
    const title = a.title !== undefined ? String(a.title).trim().slice(0, 300) || obj.title : obj.title;
    const changed = [];
    if (title !== obj.title) changed.push("Name");
    for (const k of new Set([...Object.keys(props), ...Object.keys(obj.props)])) {
      if (JSON.stringify(props[k]) !== JSON.stringify(obj.props[k])) changed.push(getProp(s, k)?.name || k);
    }
    if (!changed.length && !a.classId) return { id: obj.id, unchanged: true };
    newVersion(s, user, obj, { props, title, comment: a.comment || "Changed " + changed.join(", ") }, now);
    audit(s, user, "metadata-changed", obj, changed.join(", "), now);
    touchRecent(s, user, obj);
    return { id: obj.id };
  },

  checkOut(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canEdit(s, user, obj)) deny("You can't edit this document in its current state.");
    if (obj.checkedOutBy && obj.checkedOutBy !== user.id) deny(`${userName(s, obj.checkedOutBy)} already has it checked out.`);
    obj.checkedOutBy = user.id;
    obj.checkedOutAt = iso(now);
    audit(s, user, "checked-out", obj, "", now);
    touchRecent(s, user, obj);
    return { id: obj.id };
  },

  undoCheckOut(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!obj.checkedOutBy) return { id: obj.id };
    if (obj.checkedOutBy !== user.id && !isAdmin(user)) deny("Only the person who checked it out, or an admin, can undo it.");
    audit(s, user, obj.checkedOutBy !== user.id ? "check-out-forced-undo" : "check-out-undone", obj, userName(s, obj.checkedOutBy), now);
    obj.checkedOutBy = null;
    obj.checkedOutAt = null;
    return { id: obj.id };
  },

  checkIn(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (obj.checkedOutBy !== user.id) deny("Check it out first, so nobody else changes it at the same time.");
    if (!canEdit(s, user, obj)) deny("You can't edit this document in its current state.");
    const type = getType(s, obj.type);
    let files = undefined;
    if (a.files && type.hasFiles) {
      files = cleanFiles(a.files);
      if (!files.length) bad("Add at least one file.");
    } else if (a.replaceFile && type.hasFiles) {
      const cur = clone(currentVersion(obj).files);
      const nf = cleanFiles([a.replaceFile])[0];
      if (!nf) bad("That file couldn't be read.");
      const i = typeof a.replaceIndex === "number" ? a.replaceIndex : 0;
      cur[i] = nf;
      files = cur;
    }
    const v = newVersion(s, user, obj, { files, comment: a.comment || "Checked in" }, now);
    obj.checkedOutBy = null;
    obj.checkedOutAt = null;
    audit(s, user, "checked-in", obj, `Version ${v.v}${a.comment ? ": " + a.comment : ""}`, now);
    if (obj.props.p_owner && obj.props.p_owner !== user.id) notify(s, obj.props.p_owner, `${userName(s, user.id)} saved version ${v.v} of ${obj.title}`, obj, now, user.id);
    touchRecent(s, user, obj);
    return { id: obj.id, v: v.v };
  },

  addFiles(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (obj.checkedOutBy && obj.checkedOutBy !== user.id) deny(`${userName(s, obj.checkedOutBy)} has this checked out.`);
    if (!canEdit(s, user, obj)) deny("You can't edit this document in its current state.");
    const nf = cleanFiles(a.files);
    if (!nf.length) bad("Add at least one file.");
    const files = [...clone(currentVersion(obj).files), ...nf];
    const v = newVersion(s, user, obj, { files, comment: a.comment || "Added " + nf.map((f) => f.name).join(", ") }, now);
    audit(s, user, "files-added", obj, nf.map((f) => f.name).join(", "), now);
    return { id: obj.id, v: v.v };
  },

  rollback(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canEdit(s, user, obj)) deny("You can't edit this document in its current state.");
    if (obj.checkedOutBy && obj.checkedOutBy !== user.id) deny(`${userName(s, obj.checkedOutBy)} has this checked out.`);
    const old = obj.versions.find((x) => x.v === a.v);
    if (!old) bad("That version doesn't exist.");
    const v = newVersion(s, user, obj, { files: clone(old.files), props: clone(old.props), title: old.title, comment: `Restored version ${old.v}` }, now);
    audit(s, user, "rolled-back", obj, `Version ${old.v} restored as version ${v.v}`, now);
    return { id: obj.id, v: v.v };
  },

  setWorkflow(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canEdit(s, user, obj) && !isAdmin(user)) deny("You can't change this document's workflow.");
    if (!a.workflow) {
      obj.workflow = null;
      audit(s, user, "workflow-removed", obj, "", now);
      return { id: obj.id };
    }
    const wf = getWorkflow(s, a.workflow);
    if (!wf) bad("Unknown workflow.");
    obj.workflow = { id: wf.id, state: wf.states[0].id, history: [{ at: iso(now), by: user.id, to: wf.states[0].id, name: "Started" }] };
    audit(s, user, "workflow-set", obj, wf.name, now);
    return { id: obj.id };
  },

  transition(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canRead(s, user, obj)) deny("You can't see this document.");
    if (!obj.workflow) bad("This document has no workflow.");
    if (obj.checkedOutBy) deny(`${userName(s, obj.checkedOutBy)} has it checked out. Check it in first.`);
    const wf = getWorkflow(s, obj.workflow.id);
    const t = wf.transitions.find((x) => x.id === a.transition);
    if (!t || t.from !== obj.workflow.state) bad("That step isn't available from here.");
    if (t.adminOnly && !isAdmin(user)) deny("Only an admin can do that.");
    if (t.approverOnly && !isApprover(s, user)) deny("Only someone in the Approvers group can do that.");
    if (!t.approverOnly && !t.adminOnly) {
      // Ordinary steps need edit rights on the document, ignoring the lock of the current state.
      const acl = effectiveAcl(s, obj);
      const ok = isAdmin(user) || obj.createdBy === user.id || (acl.edit || []).some((p) => principalMatches(s, user, p));
      if (!ok) deny("You can't move this document in its workflow.");
    }
    if (t.needsComment && !String(a.comment || "").trim()) bad("Add a comment that says why.");
    let signature = null;
    if (t.signature) {
      const typed = String(a.signatureName || "").trim().toLowerCase();
      const me = getUser(s, user.id);
      if (!typed || !me || typed !== me.name.trim().toLowerCase()) bad(`Type your full name exactly (${me ? me.name : user.id}) to sign.`);
      signature = { by: user.id, name: me.name, meaning: t.signature, reason: String(a.comment || "").slice(0, 500), at: iso(now) };
    }
    const from = obj.workflow.state;
    obj.workflow.state = t.to;
    obj.workflow.history.push({ at: iso(now), by: user.id, from, to: t.to, name: t.name, comment: a.comment || "", signature });
    const st = wf.states.find((x) => x.id === t.to);
    // Record the state change and any signature as a version, like M-Files does.
    newVersion(s, user, obj, { comment: `${t.name}${a.comment ? ": " + a.comment : ""}`, signature }, now);
    audit(s, user, signature ? "signed" : "state-changed", obj, `${t.name} → ${st.name}${signature ? ` (signed: ${signature.meaning})` : ""}`, now);
    // Close open assignments tied to this document's previous state.
    for (const as of s.assignments) {
      if (as.objectId === obj.id && !as.done && as.kind === "approve") {
        as.done = true;
        as.outcome = t.approverOnly ? (st.id === "draft" || st.id === "rejected" ? "rejected" : "approved") : "closed";
        as.completedBy = [user.id];
        as.completedAt = iso(now);
      }
    }
    if (t.assign === "approvers") {
      const ids = (a.assignees && a.assignees.length ? a.assignees : approverIds(s)).filter((x) => x !== user.id || s.users.length === 1);
      startAssignment(s, user, obj, { assignees: ids, title: `${t.name}: ${obj.title}`, kind: "approve", due: a.due, transitionId: t.id }, now);
    }
    if (st.requireAck) {
      obj.acks = obj.acks.filter((k) => k.v === currentVersion(obj).v);
      const everyone = s.users.filter((u) => !isPortal(u)).map((u) => u.id).filter((id) => id !== user.id);
      startAssignment(s, user, obj, { assignees: everyone, title: `Read and acknowledge: ${obj.title}`, kind: "ack" }, now);
    }
    const owner = obj.props.p_owner || obj.createdBy;
    notify(s, owner, `${obj.title} is now ${st.name.toLowerCase()} (${userName(s, user.id)})`, obj, now, user.id);
    touchRecent(s, user, obj);
    return { id: obj.id, state: st.id };
  },

  acknowledge(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canRead(s, user, obj)) deny("You can't see this document.");
    const v = currentVersion(obj).v;
    if (!obj.acks.some((k) => k.by === user.id && k.v === v)) obj.acks.push({ by: user.id, at: iso(now), v });
    for (const as of s.assignments) {
      if (as.objectId === obj.id && as.kind === "ack" && !as.done && as.assignees.includes(user.id)) {
        if (!as.completedBy.includes(user.id)) as.completedBy.push(user.id);
        if (as.completedBy.length >= as.assignees.length) { as.done = true; as.completedAt = iso(now); as.outcome = "acknowledged"; }
      }
    }
    audit(s, user, "acknowledged", obj, `Read and understood version ${v}`, now);
    return { id: obj.id };
  },

  assign(s, user, a, now) {
    const obj = mustObj(s, a.objectId);
    if (!canRead(s, user, obj)) deny("You can't see this document.");
    const as = startAssignment(s, user, obj, { assignees: a.assignees, title: a.title || `Look at ${obj.title}`, kind: a.kind === "approve" ? "approve" : "task", due: a.due }, now);
    if (!as) bad("Pick at least one person.");
    audit(s, user, "assigned", obj, `${as.title} → ${as.assignees.map((x) => userName(s, x)).join(", ")}`, now);
    return { id: as.id };
  },

  completeAssignment(s, user, a, now) {
    const as = s.assignments.find((x) => x.id === a.id);
    if (!as) bad("That assignment is gone.");
    if (!as.assignees.includes(user.id) && !isAdmin(user)) deny("This isn't assigned to you.");
    if (as.done) return { id: as.id };
    if (!as.completedBy.includes(user.id)) as.completedBy.push(user.id);
    as.done = true;
    as.outcome = a.outcome || "done";
    as.comment = a.comment || "";
    as.completedAt = iso(now);
    const obj = s.objects[as.objectId];
    audit(s, user, "assignment-done", obj, `${as.title}: ${as.outcome}${a.comment ? " — " + a.comment : ""}`, now);
    notify(s, as.createdBy, `${userName(s, user.id)} completed: ${as.title}`, obj, now, user.id);
    return { id: as.id };
  },

  comment(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canRead(s, user, obj)) deny("You can't see this document.");
    const text = String(a.text || "").trim().slice(0, 4000);
    if (!text) bad("Write a comment first.");
    const c = { id: uid("c"), by: user.id, at: iso(now), text, v: currentVersion(obj).v };
    obj.comments.push(c);
    audit(s, user, "commented", obj, text.slice(0, 140), now);
    for (const u of s.users) {
      if (text.toLowerCase().includes("@" + u.name.split(" ")[0].toLowerCase())) notify(s, u.id, `${userName(s, user.id)} mentioned you on ${obj.title}`, obj, now, user.id);
    }
    const owner = obj.props.p_owner || obj.createdBy;
    notify(s, owner, `${userName(s, user.id)} commented on ${obj.title}`, obj, now, user.id);
    return { id: c.id };
  },

  setAcl(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!isAdmin(user) && obj.createdBy !== user.id && obj.props.p_owner !== user.id) deny("Only the owner or an admin can change who has access.");
    obj.acl = a.acl ? normalizeAcl(a.acl) : null;
    audit(s, user, "permissions-changed", obj, obj.acl ? `Read: ${obj.acl.read.join(", ") || "owner only"}; Edit: ${obj.acl.edit.join(", ") || "owner only"}` : "Back to class default", now);
    return { id: obj.id };
  },

  favorite(s, user, a) {
    const obj = mustObj(s, a.id);
    if (!canRead(s, user, obj)) deny("You can't see this document.");
    obj.favoritesBy = obj.favoritesBy.includes(user.id) ? obj.favoritesBy.filter((x) => x !== user.id) : [...obj.favoritesBy, user.id];
    return { id: obj.id, favorite: obj.favoritesBy.includes(user.id) };
  },

  opened(s, user, a) {
    const obj = s.objects[a.id];
    if (obj && canRead(s, user, obj)) touchRecent(s, user, obj);
    return {};
  },

  remove(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!isAdmin(user) && obj.createdBy !== user.id) deny("Only the creator or an admin can delete this.");
    if (obj.checkedOutBy && obj.checkedOutBy !== user.id) deny(`${userName(s, obj.checkedOutBy)} has this checked out.`);
    if (obj.retention && obj.retention.hold) deny("This document is on legal hold and can't be deleted.");
    obj.deleted = true;
    obj.deletedAt = iso(now);
    obj.deletedBy = user.id;
    audit(s, user, "deleted", obj, "Moved to deleted items", now);
    return { id: obj.id };
  },

  restore(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!isAdmin(user) && obj.createdBy !== user.id) deny("Only the creator or an admin can restore this.");
    obj.deleted = false;
    obj.archived = false;
    audit(s, user, "restored", obj, "", now);
    return { id: obj.id };
  },

  destroy(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can delete permanently.");
    const obj = mustObj(s, a.id);
    if (!obj.deleted) bad("Move it to deleted items first.");
    if (obj.retention && obj.retention.hold) deny("This document is on legal hold.");
    audit(s, user, "destroyed", obj, `Permanently deleted (${obj.versions.length} versions)`, now);
    delete s.objects[obj.id];
    s.assignments = s.assignments.filter((x) => x.objectId !== obj.id);
    s.shareLinks = s.shareLinks.filter((x) => x.objectId !== obj.id);
    return { id: a.id };
  },

  setTemplate(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!isAdmin(user) && obj.createdBy !== user.id) deny("Only the creator or an admin can make this a template.");
    obj.isTemplate = !!a.isTemplate;
    audit(s, user, a.isTemplate ? "template-on" : "template-off", obj, "", now);
    return { id: obj.id };
  },

  setHold(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can set a legal hold.");
    const obj = mustObj(s, a.id);
    obj.retention = { ...(obj.retention || {}), hold: !!a.hold };
    audit(s, user, a.hold ? "legal-hold-on" : "legal-hold-off", obj, a.reason || "", now);
    return { id: obj.id };
  },

  createShareLink(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canRead(s, user, obj)) deny("You can't see this document.");
    const conf = obj.props.p_conf;
    if (conf === "Confidential" && !isAdmin(user)) deny("Confidential documents can only be shared by an admin.");
    const days = Math.max(1, Math.min(365, Number(a.days) || 14));
    const link = {
      token: token(28),
      objectId: obj.id,
      v: a.pinVersion ? currentVersion(obj).v : null,
      createdBy: user.id,
      createdAt: iso(now),
      expiresAt: iso(now + days * 86400000),
      revoked: false,
      downloads: 0,
    };
    s.shareLinks.push(link);
    audit(s, user, "share-link-created", obj, `Expires ${link.expiresAt.slice(0, 10)}`, now);
    return { token: link.token };
  },

  revokeShareLink(s, user, a, now) {
    const link = s.shareLinks.find((x) => x.token === a.token);
    if (!link) bad("That link is gone.");
    if (link.createdBy !== user.id && !isAdmin(user)) deny("Only whoever made the link, or an admin, can turn it off.");
    link.revoked = true;
    audit(s, user, "share-link-revoked", s.objects[link.objectId], "", now);
    return {};
  },

  readNotifications(s, user) {
    for (const n of s.notifications) if (n.to === user.id) n.read = true;
    return {};
  },

  // --- views --------------------------------------------------------------
  saveView(s, user, a) {
    const name = String(a.name || "").trim().slice(0, 80);
    if (!name) bad("Give the view a name.");
    const v = { id: a.id && !String(a.id).startsWith("v_") ? a.id : uid("view"), name, owner: user.id, shared: !!a.shared && isAdmin(user), filter: a.filter || {}, groupBy: (a.groupBy || []).slice(0, 3) };
    const i = s.views.findIndex((x) => x.id === v.id);
    if (i >= 0) {
      if (s.views[i].builtin || (s.views[i].owner !== user.id && !isAdmin(user))) deny("You can't change that view.");
      s.views[i] = v;
    } else s.views.push(v);
    return { id: v.id };
  },

  deleteView(s, user, a) {
    const v = s.views.find((x) => x.id === a.id);
    if (!v) return {};
    if (v.builtin || (v.owner !== user.id && !isAdmin(user))) deny("You can't remove that view.");
    s.views = s.views.filter((x) => x.id !== a.id);
    return {};
  },

  // --- admin: metadata structure ------------------------------------------
  saveProperty(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can change the metadata structure.");
    const types = ["text", "number", "date", "choice", "lookup", "user", "bool"];
    if (!types.includes(a.type)) bad("Pick a property type.");
    const name = String(a.name || "").trim().slice(0, 60);
    if (!name) bad("Give the property a name.");
    const p = { id: a.id || uid("p"), name, type: a.type };
    if (a.type === "choice") p.options = (a.options || []).map((x) => String(x).trim()).filter(Boolean).slice(0, 50);
    if (a.type === "lookup") {
      if (!getType(s, a.lookup)) bad("Pick which kind of object it points to.");
      p.lookup = a.lookup;
      p.multi = !!a.multi;
    }
    if (a.type === "number" && a.unit) p.unit = String(a.unit).slice(0, 8);
    const i = s.props.findIndex((x) => x.id === p.id);
    if (i >= 0) s.props[i] = p;
    else s.props.push(p);
    audit(s, user, "structure-changed", null, `Property ${p.name}`, now);
    return { id: p.id };
  },

  saveClass(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can change the metadata structure.");
    const name = String(a.name || "").trim().slice(0, 60);
    if (!name) bad("Give the class a name.");
    if (!getType(s, a.type)) bad("Pick an object type.");
    const propsIds = (a.props || []).filter((id) => getProp(s, id));
    const c = {
      id: a.id || uid("c"),
      type: a.type,
      name,
      props: propsIds,
      required: (a.required || []).filter((id) => propsIds.includes(id)),
      workflow: a.workflow && getWorkflow(s, a.workflow) ? a.workflow : null,
      retention: a.retention && a.retention.years ? { basis: a.retention.basis || "created", years: Math.max(1, Math.min(100, Number(a.retention.years))), action: ["archive", "review"].includes(a.retention.action) ? a.retention.action : "review" } : null,
      keywords: String(a.keywords || "").slice(0, 600),
      defaultAcl: a.defaultAcl ? normalizeAcl(a.defaultAcl) : null,
      portalUpload: !!a.portalUpload,
    };
    const i = s.classes.findIndex((x) => x.id === c.id);
    if (i >= 0) s.classes[i] = c;
    else s.classes.push(c);
    audit(s, user, "structure-changed", null, `Class ${c.name}`, now);
    return { id: c.id };
  },

  saveObjectType(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can change the metadata structure.");
    const name = String(a.name || "").trim().slice(0, 40);
    if (!name) bad("Give it a name.");
    const id = a.id || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || uid("t");
    const t = { id, name, plural: String(a.plural || name + "s").slice(0, 40), icon: a.icon || "box", hasFiles: !!a.hasFiles };
    const i = s.objectTypes.findIndex((x) => x.id === id);
    if (i >= 0) s.objectTypes[i] = { ...s.objectTypes[i], ...t, hasFiles: s.objectTypes[i].hasFiles };
    else {
      s.objectTypes.push(t);
      s.classes.push({ id: uid("c"), type: id, name, props: [], required: [], workflow: null });
      s.views.push({ id: uid("view"), name: t.plural, builtin: false, shared: true, owner: user.id, filter: { type: id }, groupBy: [] });
    }
    audit(s, user, "structure-changed", null, `Object type ${name}`, now);
    return { id };
  },

  saveWorkflow(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can change workflows.");
    const name = String(a.name || "").trim().slice(0, 60);
    if (!name) bad("Give the workflow a name.");
    const states = (a.states || []).map((x) => ({ id: x.id || uid("st"), name: String(x.name || "").trim().slice(0, 40), color: x.color || "#8A96A8", locked: !!x.locked, final: !!x.final, requireAck: !!x.requireAck })).filter((x) => x.name);
    if (states.length < 2) bad("A workflow needs at least two states.");
    const ids = new Set(states.map((x) => x.id));
    const transitions = (a.transitions || []).map((t) => ({ id: t.id || uid("t"), from: t.from, to: t.to, name: String(t.name || "").trim().slice(0, 60), assign: t.assign === "approvers" ? "approvers" : null, signature: t.signature ? String(t.signature).slice(0, 60) : null, approverOnly: !!t.approverOnly, adminOnly: !!t.adminOnly, needsComment: !!t.needsComment })).filter((t) => t.name && ids.has(t.from) && ids.has(t.to) && t.from !== t.to);
    const wf = { id: a.id || uid("wf"), name, states, transitions };
    const i = s.workflows.findIndex((x) => x.id === wf.id);
    if (i >= 0) {
      // Documents in a state that no longer exists go back to the first state.
      for (const o of Object.values(s.objects)) if (o.workflow && o.workflow.id === wf.id && !ids.has(o.workflow.state)) o.workflow.state = states[0].id;
      s.workflows[i] = wf;
    } else s.workflows.push(wf);
    audit(s, user, "structure-changed", null, `Workflow ${wf.name}`, now);
    return { id: wf.id };
  },

  // --- admin: people --------------------------------------------------------
  saveGroup(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can change groups.");
    const name = String(a.name || "").trim().slice(0, 60);
    if (!name) bad("Give the group a name.");
    const g = { id: a.id || uid("g"), name, members: (a.members || []).filter((id) => getUser(s, id) && !isPortal(getUser(s, id))) };
    const i = s.groups.findIndex((x) => x.id === g.id);
    if (i >= 0) s.groups[i] = g;
    else s.groups.push(g);
    audit(s, user, "group-changed", null, `${g.name}: ${g.members.map((m) => userName(s, m)).join(", ")}`, now);
    return { id: g.id };
  },

  saveUser(s, user, a, now) {
    // Server mode adds people automatically when they sign in; this is for
    // admins adding colleagues ahead of time and for the browser demo.
    if (!isAdmin(user)) deny("Only an admin can add people.");
    const id = String(a.id || "").trim().toLowerCase().slice(0, 200);
    if (!/^[^@\s]+@[^@\s]+$/.test(id)) bad("Enter an email address.");
    const name = String(a.name || id.split("@")[0]).trim().slice(0, 80);
    if (isPortal(getUser(s, id))) bad("That person uses the customer portal. Manage them under Customer portal.");
    const u = { id, name, role: a.role === "admin" ? "admin" : "member" };
    const i = s.users.findIndex((x) => x.id === id);
    if (i >= 0) s.users[i] = { ...s.users[i], ...u };
    else s.users.push(u);
    audit(s, user, "user-changed", null, `${u.name} (${u.role})`, now);
    return { id };
  },

  // Share a record with the customer it belongs to, in the customer portal.
  // Link or unlink a customer ECO. It's reference information about why the
  // revision changed, not a change to the drawing itself, so it is allowed on
  // a released (locked) record too, by anyone who may edit it otherwise. Each
  // change is kept as a new version and in the history.
  linkEco(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (!canChangeLinks(s, user, obj)) deny("You can't change this.");
    if (obj.checkedOutBy && obj.checkedOutBy !== user.id) deny(`${userName(s, obj.checkedOutBy)} has this checked out.`);
    const pid = ecoPropOf(s, obj);
    if (!pid) bad("This kind of record doesn't take customer ECOs.");
    const eco = mustObj(s, a.eco);
    if (eco.type !== "eco" || eco.deleted || !canRead(s, user, eco)) bad("Pick a customer ECO.");
    const list = ecosOf(s, obj);
    const on = a.on !== false;
    if (on === list.includes(eco.id)) return { id: obj.id };
    const props = { ...obj.props, [pid]: on ? [...list, eco.id] : list.filter((x) => x !== eco.id) };
    if (!props[pid].length) delete props[pid];
    checkSameCustomer(s, getClass(s, obj.classId), props);
    const v = newVersion(s, user, obj, { props, comment: (on ? "Linked " : "Unlinked ") + eco.title }, now);
    if (on) shareLinkedEcos(s, user, obj, now);
    audit(s, user, on ? "eco-linked" : "eco-unlinked", obj, eco.title, now);
    return { id: obj.id, v: v.v };
  },

  setPortal(s, user, a, now) {
    const obj = mustObj(s, a.id);
    if (isPortal(user) || !canRead(s, user, obj)) deny("You can't share this.");
    const acl = effectiveAcl(s, obj);
    const may = isAdmin(user) || obj.createdBy === user.id || (acl.edit || []).some((p) => principalMatches(s, user, p));
    if (!may) deny("You can't share this with the customer.");
    const on = !!a.on;
    if (on && !customersOf(obj).length) bad("Pick the customer in its details first, so the portal knows who may see it.");
    if (on && customersOf(obj).length > 1) bad("This is linked to more than one customer. Keep just one customer on it before you share it, so no customer sees another's files.");
    obj.portal = on;
    if (on) shareLinkedEcos(s, user, obj, now);
    audit(s, user, on ? "shared-in-portal" : "unshared-in-portal", obj, customersOf(obj).map((id) => s.objects[id]?.title || id).join(", "), now);
    return { id: obj.id, portal: on };
  },

  addTemplate(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can add a ready-made setup.");
    const t = TEMPLATES[a.template];
    if (!t) bad("That setup doesn't exist.");
    const added = [];
    for (const x of t.objectTypes) if (!getType(s, x.id)) { s.objectTypes.push(clone(x)); added.push(x.plural); }
    for (const x of t.props) if (!getProp(s, x.id)) s.props.push(clone(x));
    for (const x of t.workflows || []) if (!getWorkflow(s, x.id)) s.workflows.push(clone(x));
    for (const x of t.classes) if (!getClass(s, x.id)) { s.classes.push({ defaultAcl: null, ...clone(x) }); added.push(x.name); }
    for (const x of t.views) if (!s.views.some((v) => v.id === x.id)) s.views.push({ builtin: false, shared: true, owner: user.id, ...clone(x) });
    s.settings.templates = [...new Set([...(s.settings.templates || []), a.template])];
    extendTemplateClasses(s);
    audit(s, user, "structure-changed", null, `Added ${t.name}`, now);
    return { added };
  },

  saveSettings(s, user, a, now) {
    if (!isAdmin(user)) deny("Only an admin can change settings.");
    if (typeof a.duplicateDetection === "boolean") s.settings.duplicateDetection = a.duplicateDetection;
    if (typeof a.aiSuggestions === "boolean") s.settings.aiSuggestions = a.aiSuggestions;
    if (a.name) s.name = String(a.name).slice(0, 80);
    audit(s, user, "settings-changed", null, JSON.stringify(a).slice(0, 200), now);
    return {};
  },

  runRetention(s, user, a, now) {
    if (user && !isAdmin(user)) deny("Only an admin can run retention.");
    const results = [];
    for (const o of Object.values(s.objects)) {
      if (o.deleted || o.archived) continue;
      const due = retentionDue(s, o);
      if (!due || due > iso(now).slice(0, 10)) continue;
      if (o.retention && (o.retention.hold || o.retention.flagged)) continue;
      const cls = getClass(s, o.classId);
      if (cls.retention.action === "archive") {
        o.archived = true;
        audit(s, user, "archived", o, `Retention: ${cls.retention.years} years reached on ${due}`, now);
        results.push({ id: o.id, action: "archived" });
      } else {
        o.retention = { ...(o.retention || {}), flagged: iso(now) };
        const admins = s.users.filter((u) => u.role === "admin").map((u) => u.id);
        startAssignment(s, user || { id: "system" }, o, { assignees: admins, title: `Retention review: keep or delete ${o.title}`, kind: "task" }, now);
        audit(s, user, "retention-review", o, `Retention period ended ${due}`, now);
        results.push({ id: o.id, action: "review" });
      }
    }
    return { results };
  },
};

function normalizeAcl(acl) {
  const ok = (p) => typeof p === "string" && /^(everyone|role:admin|user:.+|group:.+)$/.test(p);
  return { read: [...new Set((acl.read || []).filter(ok))], edit: [...new Set((acl.edit || []).filter(ok))] };
}

export function retentionDue(s, o) {
  const cls = getClass(s, o.classId);
  if (!cls || !cls.retention) return null;
  const basis = cls.retention.basis === "created" ? o.createdAt.slice(0, 10) : o.props[cls.retention.basis];
  if (!basis) return null;
  const d = new Date(basis + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCFullYear(d.getUTCFullYear() + cls.retention.years);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Ready-made setups an admin can add to a vault. Each one only adds what is
// missing, so adding it twice changes nothing and nothing already there is
// overwritten. They are ordinary object types, classes and workflows, so an
// admin can rename or change any part afterwards.
// ---------------------------------------------------------------------------

export const TEMPLATES = {
  customer_revisions: {
    name: "Customer drawings, revisions and shipments",
    summary: "For shops that build to their customers' drawings: keep each customer part, the drawing and BOM revisions the customer sends, which revision is released for build, and what was built and shipped at which revision.",
    objectTypes: [
      { id: "product", name: "Product", plural: "Products", icon: "box", hasFiles: false },
      { id: "shipment", name: "Shipment", plural: "Shipments", icon: "truck", hasFiles: true },
    ],
    props: [
      { id: "p_product", name: "Product", type: "lookup", lookup: "product", multi: false },
      { id: "p_partno", name: "Customer part number", type: "text" },
      { id: "p_revision", name: "Revision", type: "text" },
      { id: "p_docnumber", name: "Document number", type: "text" },
      { id: "p_revbuilt", name: "Revision built", type: "text" },
      { id: "p_qty", name: "Quantity", type: "number" },
      { id: "p_shipdate", name: "Ship date", type: "date" },
      { id: "p_order", name: "Customer order", type: "text" },
      { id: "p_lot", name: "Lot or serial numbers", type: "text" },
    ],
    workflows: [
      {
        id: "wf_custrev",
        name: "Customer revision",
        states: [
          { id: "received", name: "Received from customer", color: "#7AA7FF" },
          { id: "released", name: "Released for build", color: "#2BC4B0", locked: true },
          { id: "stopped", name: "No longer built", color: "#5B6577", locked: true, final: true },
        ],
        transitions: [
          { id: "t_cr_release", from: "received", to: "released", name: "Release for build", signature: "Released for build", approverOnly: true, assign: null },
          { id: "t_cr_newrev", from: "released", to: "received", name: "New revision from customer" },
          { id: "t_cr_stop", from: "released", to: "stopped", name: "Stop building this part" },
          { id: "t_cr_restart", from: "stopped", to: "received", name: "Build it again", adminOnly: true },
        ],
      },
    ],
    classes: [
      { id: "c_product", type: "product", name: "Product", props: ["p_customer", "p_partno", "p_owner", "p_status"], required: ["p_customer", "p_partno"], workflow: null },
      { id: "c_custdrawing", type: "document", name: "Customer drawing", props: ["p_customer", "p_product", "p_docnumber", "p_revision", "p_owner"], required: ["p_customer", "p_product", "p_revision"], workflow: "wf_custrev", portalUpload: true, retention: { basis: "created", years: 10, action: "review" }, keywords: "drawing dwg print customer part number revision rev tolerance dimension material finish" },
      { id: "c_custbom", type: "document", name: "Customer BOM", props: ["p_customer", "p_product", "p_revision", "p_owner"], required: ["p_customer", "p_product", "p_revision"], workflow: "wf_custrev", portalUpload: true, retention: { basis: "created", years: 10, action: "review" }, keywords: "bom bill of materials item part number qty quantity description find number" },
      { id: "c_shipment", type: "shipment", name: "Shipment", props: ["p_customer", "p_product", "p_revbuilt", "p_qty", "p_shipdate", "p_order", "p_lot"], required: ["p_customer", "p_product", "p_revbuilt", "p_qty", "p_shipdate"], workflow: null, retention: { basis: "created", years: 10, action: "review" }, keywords: "packing list certificate of conformance coc shipped ship date lot serial" },
    ],
    views: [
      { id: "v_products", name: "Products by customer", filter: { type: "product" }, groupBy: ["p_customer"] },
      { id: "v_byproduct", name: "Drawings and BOMs by product", filter: { type: "document", classes: ["c_custdrawing", "c_custbom"] }, groupBy: ["p_customer", "p_product"] },
      { id: "v_shipments", name: "Shipments by customer", filter: { type: "shipment" }, groupBy: ["p_customer", "p_product"] },
    ],
  },
  customer_ecos: {
    name: "Customer engineering changes (ECOs)",
    summary: "For shops whose customers run their own engineering changes: keep each customer's ECO number and the ECO documents they send, and link them to the drawings and BOMs they change, revision by revision.",
    objectTypes: [
      // sameCustomer: a record can only link to an ECO of its own customer.
      { id: "eco", name: "Customer ECO", plural: "Customer ECOs", icon: "git-pull-request", hasFiles: true, sameCustomer: true },
    ],
    props: [
      { id: "p_econumber", name: "ECO number", type: "text" },
      { id: "p_ecodate", name: "ECO date", type: "date" },
      { id: "p_ecos", name: "Customer ECOs", type: "lookup", lookup: "eco", multi: true },
    ],
    workflows: [],
    classes: [
      { id: "c_custeco", type: "eco", name: "Customer ECO", props: ["p_customer", "p_econumber", "p_ecodate", "p_owner"], required: ["p_customer", "p_econumber"], workflow: null, portalUpload: true, retention: { basis: "created", years: 10, action: "review" }, keywords: "eco ecn ecr engineering change order notice request reason for change affected parts effectivity disposition" },
    ],
    // Classes that get an "ECOs" field when they are in the vault, now or later.
    extendClasses: { c_custdrawing: ["p_ecos"], c_custbom: ["p_ecos"], c_drawing: ["p_ecos"] },
    views: [
      { id: "v_ecos", name: "Customer ECOs by customer", filter: { type: "eco" }, groupBy: ["p_customer"] },
    ],
  },
};

function extendTemplateClasses(s) {
  for (const key of (s.settings && s.settings.templates) || []) {
    const t = TEMPLATES[key];
    if (!t || !t.extendClasses) continue;
    for (const [cid, pids] of Object.entries(t.extendClasses)) {
      const c = getClass(s, cid);
      if (!c) continue;
      for (const pid of pids) if (getProp(s, pid) && !c.props.includes(pid)) c.props.push(pid);
    }
  }
}

// --- Customer ECOs ---------------------------------------------------------

// The field on this record's class that links to customer ECOs, if any.
export function ecoPropOf(s, obj) {
  const cls = obj && getClass(s, obj.classId);
  if (!cls) return null;
  return cls.props.find((pid) => { const p = getProp(s, pid); return p && p.type === "lookup" && p.lookup === "eco"; }) || null;
}

export function ecosOf(s, obj) {
  const pid = ecoPropOf(s, obj);
  return pid ? [].concat(obj.props[pid] || []) : [];
}

// Which ECOs came with each revision, oldest first, from the version history.
export function ecoRevisions(s, obj) {
  const pid = ecoPropOf(s, obj);
  if (!pid) return [];
  const out = [];
  for (const v of obj.versions) {
    const rev = (v.props && v.props.p_revision) || "";
    let row = out.find((r) => r.revision === rev);
    if (!row) { row = { revision: rev, ecos: [], since: v.at }; out.push(row); }
    for (const id of [].concat((v.props && v.props[pid]) || [])) if (!row.ecos.includes(id)) row.ecos.push(id);
  }
  return out.filter((r) => r.ecos.length);
}

// Drawings, BOMs and other records that name this ECO now.
export function ecoUsedBy(s, ecoId) {
  return Object.values(s.objects).filter((o) => !o.deleted && ecosOf(s, o).includes(ecoId));
}

// Who may add or remove links and sharing on a record, even while it is
// released and locked: an admin, whoever made it, or anyone who may edit it.
export function canChangeLinks(s, user, obj) {
  if (!user || !obj || obj.deleted || isPortal(user) || !canRead(s, user, obj)) return false;
  if (isAdmin(user) || obj.createdBy === user.id) return true;
  return (effectiveAcl(s, obj).edit || []).some((p) => principalMatches(s, user, p));
}

// A record may only link to records of a "sameCustomer" type (customer ECOs)
// that belong to its own customer, so one customer's changes can never be
// tied to another customer's drawing.
function checkSameCustomer(s, cls, props) {
  const own = getType(s, cls.type);
  if (own && own.sameCustomer && customersOf({ props }).length > 1) bad(`A ${own.name.toLowerCase()} belongs to one customer. Keep just one.`);
  for (const pid of cls.props) {
    const p = getProp(s, pid);
    if (!p || p.type !== "lookup" || props[pid] == null) continue;
    const t = getType(s, p.lookup);
    if (!t || !t.sameCustomer) continue;
    const mine = new Set(customersOf({ props }));
    for (const id of [].concat(props[pid])) {
      const o = s.objects[id];
      const theirs = customersOf(o);
      if (!mine.size) bad(`Pick the customer first, then link ${t.plural.toLowerCase()}.`);
      if (!theirs.length || theirs.some((c) => !mine.has(c))) bad(`${o.title} belongs to a different customer than this record.`);
    }
  }
}

// When a record is shared in the customer portal, the ECOs behind it go with
// it, as long as they belong to that same one customer.
function shareLinkedEcos(s, user, obj, now) {
  const cs = customersOf(obj);
  if (!obj.portal || cs.length !== 1) return;
  for (const id of ecosOf(s, obj)) {
    const e = s.objects[id];
    if (!e || e.portal || e.deleted) continue;
    const ec = customersOf(e);
    if (ec.length !== 1 || ec[0] !== cs[0]) continue;
    e.portal = true;
    audit(s, user, "shared-in-portal", e, `With ${obj.title}`, now);
  }
}

export function templateAdded(s, key) {
  return ((s.settings && s.settings.templates) || []).includes(key);
}

// The only things someone in the customer portal can do.
const PORTAL_OPS = new Set(["createObject", "opened", "favorite", "readNotifications"]);

export function applyOp(state, user, op, args, now = Date.now()) {
  const fn = OPS[op];
  if (!fn) bad("Unknown action " + op);
  if (!user) deny("Sign in first.");
  if (isPortal(user) && !PORTAL_OPS.has(op)) deny("That isn't available in the customer portal.");
  const result = fn(state, user, args || {}, now);
  state.rev = (state.rev || 0) + 1;
  return result;
}

// ---------------------------------------------------------------------------
// What one person may see. The server sends only this, never the whole vault.
// ---------------------------------------------------------------------------

// What someone in the customer portal sees: the records shared with their
// company, without internal comments, permissions, audit or other people.
function portalState(s, user) {
  const objects = {};
  const people = new Set([user.id]);
  for (const o of Object.values(s.objects)) {
    if (!canRead(s, user, o)) continue;
    objects[o.id] = {
      ...o,
      acl: null,
      comments: [],
      acks: [],
      retention: null,
      checkedOutBy: o.checkedOutBy ? "someone" : null,
      favoritesBy: (o.favoritesBy || []).filter((x) => x === user.id),
      workflow: o.workflow && { id: o.workflow.id, state: o.workflow.state, history: [] },
      versions: o.versions.map((v) => ({ ...v, signature: v.signature && { name: v.signature.name, meaning: v.signature.meaning, at: v.signature.at } })),
    };
    people.add(o.createdBy);
    for (const v of o.versions) people.add(v.by);
  }
  const classIds = new Set(Object.values(objects).map((o) => o.classId));
  for (const c of s.classes) if (c.portalUpload) classIds.add(c.id);
  return {
    format: s.format,
    rev: s.rev,
    name: s.name,
    createdAt: s.createdAt,
    users: s.users.filter((u) => people.has(u.id)).map((u) => ({ id: u.id, name: u.name, role: u.id === user.id ? u.role : "member", ...(u.id === user.id ? { customer: u.customer } : {}) })),
    groups: [],
    objectTypes: s.objectTypes.filter((t) => [...classIds].some((cid) => getClass(s, cid)?.type === t.id) || Object.values(objects).some((o) => o.type === t.id)),
    props: s.props,
    workflows: s.workflows.map((w) => ({ ...w, transitions: [] })),
    classes: s.classes.filter((c) => classIds.has(c.id)).map((c) => ({ ...c, defaultAcl: null, retention: null })),
    views: [],
    objects,
    assignments: [],
    audit: [],
    notifications: s.notifications.filter((n) => n.to === user.id && (!n.objectId || objects[n.objectId])).slice(-200),
    shareLinks: [],
    recent: { [user.id]: (s.recent[user.id] || []).filter((id) => objects[id]) },
    settings: { duplicateDetection: false, aiSuggestions: false },
  };
}

export function visibleState(s, user) {
  if (isPortal(user)) return portalState(s, user);
  const objects = {};
  for (const o of Object.values(s.objects)) {
    if (canRead(s, user, o)) objects[o.id] = o;
  }
  const admin = isAdmin(user);
  return {
    ...s,
    objects,
    assignments: s.assignments.filter((a) => objects[a.objectId]),
    audit: admin ? s.audit.slice(-3000) : s.audit.filter((a) => a.objectId && objects[a.objectId]).slice(-1500),
    notifications: s.notifications.filter((n) => n.to === user.id).slice(-200),
    shareLinks: s.shareLinks.filter((l) => objects[l.objectId] && (admin || l.createdBy === user.id)),
    recent: { [user.id]: (s.recent[user.id] || []).filter((id) => objects[id]) },
    views: s.views.filter((v) => v.builtin || v.shared || v.owner === user.id),
  };
}

// Make sure a signed-in person exists in the vault. The first person in a
// vault becomes its admin.
export function ensureUser(s, ident) {
  let u = getUser(s, ident.id);
  if (ident.role === "portal" || (u && isPortal(u))) {
    // Portal people take their role and company from Threadwire every time,
    // so nobody can be turned into staff, or moved to another customer, here.
    const role = ident.role === "portal" ? "portal" : ident.role === "admin" ? "admin" : "member";
    if (!u) { u = { id: ident.id, name: ident.name || ident.id, role }; s.users.push(u); }
    u.name = ident.name || u.name;
    u.role = role;
    if (role === "portal") u.customer = String(ident.customer || "");
    else delete u.customer;
    for (const g of s.groups) if (role === "portal") g.members = g.members.filter((m) => m !== u.id);
    s.rev = (s.rev || 0) + 1;
    return u;
  }
  if (!u) {
    u = { id: ident.id, name: ident.name || ident.id, role: s.users.filter((x) => !isPortal(x)).length === 0 || ident.role === "admin" ? "admin" : "member" };
    s.users.push(u);
    if (u.role === "admin") {
      const g = s.groups.find((x) => x.id === "g_approvers");
      if (g && !g.members.includes(u.id)) g.members.push(u.id);
    }
    s.rev = (s.rev || 0) + 1;
  } else {
    let changed = false;
    if (ident.name && u.name !== ident.name) { u.name = ident.name; changed = true; }
    if (ident.role === "admin" && u.role !== "admin") { u.role = "admin"; changed = true; }
    if (changed) s.rev = (s.rev || 0) + 1;
  }
  return u;
}

// Which file blobs a person may download: any file of any version of an
// object they can read.
export function canReadBlob(s, user, objectId, sha) {
  const o = s.objects[objectId];
  if (!o || !canRead(s, user, o)) return false;
  return o.versions.some((v) => v.files.some((f) => f.sha === sha));
}

export function shareLinkFile(s, tok, now = Date.now()) {
  const link = s.shareLinks.find((x) => x.token === tok);
  if (!link || link.revoked || link.expiresAt < iso(now)) return null;
  const o = s.objects[link.objectId];
  if (!o || o.deleted) return null;
  const ver = link.v ? o.versions.find((x) => x.v === link.v) : currentVersion(o);
  if (!ver) return null;
  return { link, obj: o, version: ver };
}
