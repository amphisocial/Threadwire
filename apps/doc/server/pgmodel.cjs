/*
 * Threadwire Docs: the vault as proper Postgres tables.
 *
 * The vault rules (../src/core/vault.js) work on one in-memory object per
 * company. This module maps that object to normalized tables and back:
 *
 *   toRows(state)       the vault as rows, table by table
 *   save(client, ...)   writes only the rows that changed since the last save
 *   load(client, org)   rebuilds the vault from the tables
 *
 * Every field the rules use has its own column. Anything else an entity
 * carries goes in that row's `extra` jsonb, so nothing is lost on the way
 * through. The audit trail is append-only and hash-chained (each row holds a
 * SHA-256 of the row before it plus itself), so an edited or deleted entry
 * shows up when the chain is checked.
 */
"use strict";

const crypto = require("node:crypto");
// Read Postgres `date` columns as plain YYYY-MM-DD strings, as the vault keeps them.
require("pg").types.setTypeParser(1082, (v) => v);

// --- helpers ----------------------------------------------------------------
// Timestamps are stored as timestamptz and read back as ISO strings.
function isoOrNull(v) {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
const fromTs = (d) => (d === null || d === undefined ? null : d instanceof Date ? d.toISOString() : String(d));
const bool = (v) => !!v;
const json = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
const num = (v) => (v === null || v === undefined ? null : Number(v));

// Keys of `o` not in `known`, as an object, or null when there are none.
function extraOf(o, known) {
  if (!o || typeof o !== "object") return null;
  const out = {};
  let any = false;
  for (const k of Object.keys(o)) {
    if (known.has(k) || o[k] === undefined) continue;
    out[k] = o[k];
    any = true;
  }
  return any ? out : null;
}
// Keys an entity leaves out are listed in extra.__absent, so reading back
// leaves them out too, while keys it holds as null or false come back as such.
function meta(o, known) {
  const extra = extraOf(o, known) || {};
  const absent = [...known].filter((k) => !(k in o) || o[k] === undefined);
  if (absent.length) extra.__absent = absent;
  return Object.keys(extra).length ? extra : null;
}
// Builds an entity from [key, value] pairs, leaving out keys listed as absent.
function mk(extra, pairs) {
  const absent = (extra && extra.__absent) || [];
  const o = {};
  for (const [k, v] of pairs) if (!absent.includes(k)) o[k] = v;
  if (extra) for (const k of Object.keys(extra)) if (k !== "__absent") o[k] = extra[k];
  return o;
}

// --- table definitions ------------------------------------------------------
// cols: every column except org_id, in insert order. pk: key columns (after
// org_id). jsonb: columns that hold JSON. mode: "sync" (insert, update and
// delete to match), "keep" (insert and update, never delete), "append"
// (insert new rows only).
const T = {
  doc_vaults: { cols: ["name", "format", "settings", "vault_created_at", "rev", "extra"], pk: [], jsonb: ["settings", "extra"], mode: "sync" },
  doc_people: { cols: ["user_key", "position", "name", "role", "extra"], pk: ["user_key"], jsonb: ["extra"], mode: "sync" },
  doc_groups: { cols: ["id", "position", "name", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync" },
  doc_group_members: { cols: ["group_id", "position", "user_key"], pk: ["group_id", "position"], mode: "sync" },
  doc_object_types: { cols: ["id", "position", "name", "plural", "icon", "has_files", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync" },
  doc_value_lists: { cols: ["id", "name"], pk: ["id"], mode: "sync" },
  doc_value_list_items: { cols: ["list_id", "position", "label"], pk: ["list_id", "position"], mode: "sync" },
  doc_properties: { cols: ["id", "position", "name", "data_type", "lookup_type", "multi", "unit", "value_list_id", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync" },
  doc_classes: { cols: ["id", "position", "object_type_id", "name", "workflow_id", "has_retention", "retention_basis", "retention_years", "retention_action", "retention_extra", "keywords", "has_default_acl", "extra"], pk: ["id"], jsonb: ["retention_extra", "extra"], mode: "sync" },
  doc_class_properties: { cols: ["class_id", "property_id", "position", "required_position"], pk: ["class_id", "property_id"], mode: "sync" },
  doc_acl_entries: { cols: ["owner_kind", "owner_id", "access", "position", "principal"], pk: ["owner_kind", "owner_id", "access", "position"], mode: "sync" },
  doc_workflows: { cols: ["id", "position", "name", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync" },
  doc_workflow_states: { cols: ["workflow_id", "id", "position", "name", "color", "locked", "final", "require_ack", "extra"], pk: ["workflow_id", "id"], jsonb: ["extra"], mode: "sync" },
  doc_workflow_transitions: { cols: ["workflow_id", "id", "position", "from_state", "to_state", "name", "assign_to", "signature_meaning", "approver_only", "admin_only", "needs_comment", "extra"], pk: ["workflow_id", "id"], jsonb: ["extra"], mode: "sync" },
  doc_views: { cols: ["id", "position", "name", "owner_key", "shared", "builtin", "filter", "group_by", "extra"], pk: ["id"], jsonb: ["filter", "group_by", "extra"], mode: "sync" },
  doc_objects: { cols: ["id", "position", "object_type_id", "class_id", "title", "created_at", "created_by", "modified_at", "modified_by", "checked_out_by", "checked_out_at", "deleted", "deleted_at", "deleted_by", "archived", "is_template", "has_custom_acl", "workflow_id", "state_id", "has_retention", "legal_hold", "retention_flagged_at", "retention_extra", "search_text", "extra"], pk: ["id"], jsonb: ["retention_extra", "extra"], mode: "sync" },
  doc_state_history: { cols: ["object_id", "position", "at", "by_user", "from_state", "to_state", "name", "comment", "signature_v", "extra"], pk: ["object_id", "position"], jsonb: ["extra"], mode: "sync" },
  doc_versions: { cols: ["object_id", "v", "position", "at", "by_user", "comment", "title", "extra"], pk: ["object_id", "v"], jsonb: ["extra"], mode: "sync" },
  doc_signatures: { cols: ["object_id", "v", "signed_by", "name", "meaning", "reason", "signed_at", "extra"], pk: ["object_id", "v"], jsonb: ["extra"], mode: "sync" },
  doc_version_files: { cols: ["object_id", "v", "position", "sha256", "name", "mime", "size_bytes", "text_override"], pk: ["object_id", "v", "position"], mode: "sync" },
  doc_property_values: { cols: ["object_id", "v", "property_id", "position", "prop_position", "is_array", "kind", "value_text", "value_number", "value_bool", "value_date"], pk: ["object_id", "v", "property_id", "position"], mode: "sync" },
  doc_files: { cols: ["sha256", "size_bytes", "mime", "text"], pk: ["sha256"], mode: "keep" },
  doc_comments: { cols: ["object_id", "id", "position", "by_user", "at", "body", "v", "extra"], pk: ["object_id", "id"], jsonb: ["extra"], mode: "sync" },
  doc_acknowledgements: { cols: ["object_id", "position", "by_user", "at", "v"], pk: ["object_id", "position"], mode: "sync" },
  doc_favorites: { cols: ["object_id", "position", "user_key"], pk: ["object_id", "position"], mode: "sync" },
  doc_assignments: { cols: ["id", "position", "object_id", "title", "kind", "due", "created_by", "created_at", "done", "outcome", "comment", "completed_at", "transition_id", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync" },
  doc_assignment_people: { cols: ["assignment_id", "role", "position", "user_key"], pk: ["assignment_id", "role", "position"], mode: "sync" },
  doc_notifications: { cols: ["id", "to_user", "at", "body", "object_id", "is_read", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync", ordered: true },
  doc_share_links: { cols: ["token", "position", "object_id", "v", "created_by", "created_at", "expires_at", "revoked", "downloads", "extra"], pk: ["token"], jsonb: ["extra"], mode: "sync" },
  doc_recent: { cols: ["user_key", "position", "user_position", "object_id"], pk: ["user_key", "position"], mode: "sync" },
  doc_audit: { cols: ["id", "at", "by_user", "action", "object_id", "title", "detail", "extra"], pk: ["id"], jsonb: ["extra"], mode: "append" },
  // Controlled documents (migration 028).
  doc_number_schemes: { cols: ["id", "position", "name", "prefix", "digits", "start_at", "extra"], pk: ["id"], jsonb: ["extra"], mode: "sync" },
  doc_revisions: { cols: ["object_id", "letter", "position", "state", "customer_rev", "note", "based_on", "created_at", "created_by", "submitted_at", "submitted_by", "released_at", "superseded_at", "superseded_by", "extra"], pk: ["object_id", "letter"], jsonb: ["extra"], mode: "sync" },
  doc_revision_files: { cols: ["object_id", "letter", "position", "sha256", "name", "mime", "size_bytes", "text_override", "eco_id", "carried_from", "added_at", "added_by", "extra"], pk: ["object_id", "letter", "position"], jsonb: ["extra"], mode: "sync" },
  doc_revision_ecos: { cols: ["object_id", "letter", "position", "eco_id"], pk: ["object_id", "letter", "position"], mode: "sync" },
  doc_revision_approvals: { cols: ["object_id", "letter", "position", "user_key", "adhoc", "decision", "decided_at", "comment", "signature_name", "signature_meaning", "signed_at", "extra"], pk: ["object_id", "letter", "position"], jsonb: ["extra"], mode: "sync" },
};
const TABLES = Object.keys(T);
const AUDIT_IN_MEMORY = 20000;

// --- state -> rows ----------------------------------------------------------
const K = (...xs) => new Set(xs);
const KNOWN = {
  vault: K("format", "rev", "name", "createdAt", "users", "groups", "objectTypes", "props", "workflows", "classes", "views", "objects", "assignments", "audit", "notifications", "shareLinks", "recent", "settings", "numbering"),
  scheme: K("id", "name", "prefix", "digits", "start"),
  rev: K("letter", "state", "customerRev", "note", "basedOn", "createdAt", "createdBy", "submittedAt", "submittedBy", "releasedAt", "supersededAt", "supersededBy", "files", "ecos", "approvals"),
  revFile: K("name", "size", "mime", "sha", "text", "ecoId", "from", "at", "by"),
  approval: K("user", "adhoc", "decision", "at", "comment", "signature"),
  user: K("id", "name", "role"),
  group: K("id", "name", "members"),
  type: K("id", "name", "plural", "icon", "hasFiles"),
  prop: K("id", "name", "type", "lookup", "multi", "unit", "options"),
  cls: K("id", "type", "name", "props", "required", "workflow", "retention", "keywords", "defaultAcl"),
  retention: K("basis", "years", "action"),
  wf: K("id", "name", "states", "transitions"),
  state: K("id", "name", "color", "locked", "final", "requireAck"),
  tr: K("id", "from", "to", "name", "assign", "signature", "approverOnly", "adminOnly", "needsComment"),
  view: K("id", "name", "owner", "shared", "builtin", "filter", "groupBy"),
  obj: K("id", "type", "classId", "title", "props", "versions", "createdAt", "createdBy", "modifiedAt", "modifiedBy", "checkedOutBy", "checkedOutAt", "workflow", "acl", "comments", "acks", "favoritesBy", "deleted", "deletedAt", "deletedBy", "archived", "isTemplate", "retention", "revs"),
  objRetention: K("hold", "flagged"),
  hist: K("at", "by", "from", "to", "name", "comment", "signature"),
  ver: K("v", "at", "by", "comment", "title", "files", "props", "signature"),
  sig: K("by", "name", "meaning", "reason", "at"),
  comment: K("id", "by", "at", "text", "v"),
  asg: K("id", "objectId", "title", "kind", "assignees", "due", "createdBy", "createdAt", "done", "completedBy", "outcome", "comment", "completedAt", "transitionId"),
  notif: K("id", "to", "at", "text", "objectId", "read"),
  link: K("token", "objectId", "v", "createdBy", "createdAt", "expiresAt", "revoked", "downloads"),
  audit: K("id", "at", "by", "action", "objectId", "title", "detail"),
};
// Fields a row restores as null when its column is empty, because the rules
// expect them to be present.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function propValueRows(rows, s, objId, v, props) {
  let pp = 0;
  for (const [pid, value] of Object.entries(props || {})) {
    if (value === undefined) continue;
    const def = (s.props || []).find((p) => p.id === pid);
    const isArray = Array.isArray(value);
    const list = isArray ? value : [value];
    list.forEach((x, i) => {
      let kind = "t", text = null, n = null, b = null, d = null;
      if (x === null) kind = "z";
      else if (typeof x === "number") { kind = "n"; n = x; }
      else if (typeof x === "boolean") { kind = "b"; b = x; }
      else if (typeof x === "string" && def && def.type === "date" && DATE_RE.test(x)) { kind = "d"; d = x; }
      else if (typeof x === "string" && def && def.type === "lookup") { kind = "r"; text = x; }
      else if (typeof x === "string") { kind = "t"; text = x; }
      else { kind = "j"; text = JSON.stringify(x); }
      rows.push([objId, v, pid, i, pp, isArray, kind, text, n, b, d]);
    });
    if (isArray && !list.length) rows.push([objId, v, pid, -1, pp, true, "e", null, null, null, null]);
    pp++;
  }
}

function aclRows(rows, kind, id, acl) {
  for (const access of ["read", "edit"]) {
    (acl && acl[access] ? acl[access] : []).forEach((p, i) => rows.push([kind, id, access, i, p]));
  }
}

// Words that describe an object, for full-text search on the server.
function searchText(s, core, o) {
  const parts = [o.title];
  const cls = (s.classes || []).find((c) => c.id === o.classId);
  if (cls) parts.push(cls.name);
  for (const [k, v] of Object.entries(o.props || {})) {
    try { parts.push(core.vault.displayValue(s, k, v)); } catch { parts.push(String(v)); }
  }
  try { const st = core.vault.stateOf(s, o); if (st) parts.push(st.name); } catch { /* no state */ }
  const cur = o.versions && o.versions[o.versions.length - 1];
  if (cur) for (const f of cur.files || []) parts.push(f.name);
  for (const c of o.comments || []) parts.push(c.text);
  return parts.filter(Boolean).join(" ").slice(0, 20000);
}

function toRows(s, core) {
  const R = {};
  for (const t of TABLES) R[t] = [];
  R.doc_vaults.push([s.name ?? null, s.format ?? null, json(s.settings), isoOrNull(s.createdAt), s.rev || 0, json(meta(s, KNOWN.vault))]);
  (s.users || []).forEach((u, i) => R.doc_people.push([u.id, i, u.name ?? null, u.role ?? null, json(meta(u, KNOWN.user))]));
  (s.groups || []).forEach((g, i) => {
    R.doc_groups.push([g.id, i, g.name ?? null, json(meta(g, KNOWN.group))]);
    (g.members || []).forEach((m, j) => R.doc_group_members.push([g.id, j, m]));
  });
  (s.objectTypes || []).forEach((t, i) => R.doc_object_types.push([t.id, i, t.name ?? null, t.plural ?? null, t.icon ?? null, bool(t.hasFiles), json(meta(t, KNOWN.type))]));
  (s.props || []).forEach((p, i) => {
    let list = null;
    if (Array.isArray(p.options)) {
      list = "vl_" + p.id;
      R.doc_value_lists.push([list, p.name ?? p.id]);
      p.options.forEach((o, j) => R.doc_value_list_items.push([list, j, String(o)]));
    }
    R.doc_properties.push([p.id, i, p.name ?? null, p.type ?? null, p.lookup ?? null, bool(p.multi), p.unit ?? null, list, json(meta(p, KNOWN.prop))]);
  });
  (s.classes || []).forEach((c, i) => {
    const r = c.retention;
    R.doc_classes.push([c.id, i, c.type ?? null, c.name ?? null, c.workflow ?? null, !!r, r ? r.basis ?? null : null, r ? num(r.years) : null, r ? r.action ?? null : null,
      json(r ? meta(r, KNOWN.retention) : null), c.keywords ?? null, !!c.defaultAcl, json(meta(c, KNOWN.cls))]);
    const props = c.props || [];
    const req = c.required || [];
    const all = [...new Set([...props, ...req])];
    for (const pid of all) {
      const pi = props.indexOf(pid);
      const ri = req.indexOf(pid);
      R.doc_class_properties.push([c.id, pid, pi >= 0 ? pi : null, ri >= 0 ? ri : null]);
    }
    if (c.defaultAcl) aclRows(R.doc_acl_entries, "class", c.id, c.defaultAcl);
  });
  (s.workflows || []).forEach((w, i) => {
    R.doc_workflows.push([w.id, i, w.name ?? null, json(meta(w, KNOWN.wf))]);
    (w.states || []).forEach((st, j) => R.doc_workflow_states.push([w.id, st.id, j, st.name ?? null, st.color ?? null, bool(st.locked), bool(st.final), bool(st.requireAck), json(meta(st, KNOWN.state))]));
    (w.transitions || []).forEach((t, j) => R.doc_workflow_transitions.push([w.id, t.id, j, t.from ?? null, t.to ?? null, t.name ?? null, t.assign ?? null, t.signature ?? null,
      bool(t.approverOnly), bool(t.adminOnly), bool(t.needsComment), json(meta(t, KNOWN.tr))]));
  });
  (s.views || []).forEach((v, i) => R.doc_views.push([v.id, i, v.name ?? null, v.owner ?? null, bool(v.shared), bool(v.builtin), json(v.filter ?? null), json(v.groupBy ?? null), json(meta(v, KNOWN.view))]));

  const fileText = new Map(); // sha -> { size, mime, text }
  Object.values(s.objects || {}).forEach((o, i) => {
    const r = o.retention;
    R.doc_objects.push([o.id, i, o.type ?? null, o.classId ?? null, o.title ?? null, isoOrNull(o.createdAt), o.createdBy ?? null, isoOrNull(o.modifiedAt), o.modifiedBy ?? null,
      o.checkedOutBy ?? null, isoOrNull(o.checkedOutAt), bool(o.deleted), isoOrNull(o.deletedAt), o.deletedBy ?? null, bool(o.archived), bool(o.isTemplate),
      !!o.acl, o.workflow ? o.workflow.id : null, o.workflow ? o.workflow.state ?? null : null, !!r, !!(r && r.hold), r ? isoOrNull(r.flagged) : null,
      json(r ? meta(r, KNOWN.objRetention) : null), core ? searchText(s, core, o) : null, json(meta(o, KNOWN.obj))]);
    if (o.acl) aclRows(R.doc_acl_entries, "object", o.id, o.acl);
    propValueRows(R.doc_property_values, s, o.id, 0, o.props);
    (o.versions || []).forEach((v, j) => {
      R.doc_versions.push([o.id, v.v, j, isoOrNull(v.at), v.by ?? null, v.comment ?? null, v.title ?? null, json(meta(v, KNOWN.ver))]);
      if (v.signature) {
        const g = v.signature;
        R.doc_signatures.push([o.id, v.v, g.by ?? null, g.name ?? null, g.meaning ?? null, g.reason ?? null, isoOrNull(g.at), json(meta(g, KNOWN.sig))]);
      }
      (v.files || []).forEach((f, k) => {
        const text = typeof f.text === "string" ? f.text : "";
        const seen = fileText.get(f.sha);
        if (!seen || (!seen.text && text)) fileText.set(f.sha, { size: f.size || 0, mime: f.mime || "application/octet-stream", text });
        R.doc_version_files.push([o.id, v.v, k, f.sha, f.name ?? null, f.mime ?? null, num(f.size), text]);
      });
      propValueRows(R.doc_property_values, s, o.id, v.v, v.props);
    });
    if (o.workflow) {
      (o.workflow.history || []).forEach((h, j) => {
        let sigV = null;
        if (h.signature) {
          const hit = (o.versions || []).find((v) => v.signature && v.signature.at === h.signature.at && v.signature.by === h.signature.by);
          sigV = hit ? hit.v : null;
        }
        const extra = meta(h, KNOWN.hist) || {};
        if (h.signature && sigV === null) extra.signature = h.signature; // keep it if no version holds it
        R.doc_state_history.push([o.id, j, isoOrNull(h.at), h.by ?? null, h.from ?? null, h.to ?? null, h.name ?? null, h.comment ?? null, sigV, json(Object.keys(extra).length ? extra : null)]);
      });
    }
    (o.comments || []).forEach((c, j) => R.doc_comments.push([o.id, c.id, j, c.by ?? null, isoOrNull(c.at), c.text ?? null, c.v ?? null, json(meta(c, KNOWN.comment))]));
    (o.acks || []).forEach((k, j) => R.doc_acknowledgements.push([o.id, j, k.by ?? null, isoOrNull(k.at), k.v ?? null]));
    (o.favoritesBy || []).forEach((u, j) => R.doc_favorites.push([o.id, j, u]));
    (o.revs || []).forEach((r, j) => {
      R.doc_revisions.push([o.id, r.letter, j, r.state, r.customerRev ?? null, r.note ?? null, r.basedOn ?? null, isoOrNull(r.createdAt), r.createdBy ?? null,
        isoOrNull(r.submittedAt), r.submittedBy ?? null, isoOrNull(r.releasedAt), isoOrNull(r.supersededAt), r.supersededBy ?? null, json(meta(r, KNOWN.rev))]);
      (r.files || []).forEach((f, k) => {
        const text = typeof f.text === "string" ? f.text : "";
        const seen = fileText.get(f.sha);
        if (!seen || (!seen.text && text)) fileText.set(f.sha, { size: f.size || 0, mime: f.mime || "application/octet-stream", text });
        R.doc_revision_files.push([o.id, r.letter, k, f.sha, f.name ?? null, f.mime ?? null, num(f.size), text, f.ecoId ?? null, f.from ?? null, isoOrNull(f.at), f.by ?? null, json(meta(f, KNOWN.revFile))]);
      });
      (r.ecos || []).forEach((e, k) => R.doc_revision_ecos.push([o.id, r.letter, k, e]));
      (r.approvals || []).forEach((a, k) => {
        const g = a.signature || null;
        const extra = meta(a, KNOWN.approval) || {};
        if (g) { const gx = meta(g, KNOWN.sig); extra.signature = { by: g.by, reason: g.reason, ...(gx || {}) }; }
        R.doc_revision_approvals.push([o.id, r.letter, k, a.user, bool(a.adhoc), a.decision ?? null, isoOrNull(a.at), a.comment ?? null,
          g ? g.name ?? null : null, g ? g.meaning ?? null : null, g ? isoOrNull(g.at) : null, json(Object.keys(extra).length ? extra : null)]);
      });
    });
  });
  // Files: text kept once per checksum; a version whose text differs keeps its own.
  for (const row of [...R.doc_version_files, ...R.doc_revision_files]) {
    const ft = fileText.get(row[3]);
    row[7] = ft && ft.text === row[7] ? null : row[7];
  }
  (s.numbering || []).forEach((n, i) => R.doc_number_schemes.push([n.id, i, n.name ?? null, n.prefix, num(n.digits) ?? 5, num(n.start) ?? 1, json(meta(n, KNOWN.scheme))]));
  for (const [sha, f] of fileText) R.doc_files.push([sha, f.size, f.mime, f.text || ""]);

  (s.assignments || []).forEach((a, i) => {
    R.doc_assignments.push([a.id, i, a.objectId ?? null, a.title ?? null, a.kind ?? null, a.due ?? null, a.createdBy ?? null, isoOrNull(a.createdAt), bool(a.done),
      a.outcome ?? null, a.comment ?? null, isoOrNull(a.completedAt), a.transitionId ?? null, json(meta(a, KNOWN.asg))]);
    (a.assignees || []).forEach((u, j) => R.doc_assignment_people.push([a.id, "assignee", j, u]));
    (a.completedBy || []).forEach((u, j) => R.doc_assignment_people.push([a.id, "completed", j, u]));
  });
  (s.notifications || []).forEach((n) => R.doc_notifications.push([n.id, n.to ?? null, isoOrNull(n.at), n.text ?? null, n.objectId ?? null, bool(n.read), json(meta(n, KNOWN.notif))]));
  (s.shareLinks || []).forEach((l, i) => R.doc_share_links.push([l.token, i, l.objectId ?? null, l.v ?? null, l.createdBy ?? null, isoOrNull(l.createdAt), isoOrNull(l.expiresAt), bool(l.revoked), l.downloads || 0, json(meta(l, KNOWN.link))]));
  Object.entries(s.recent || {}).forEach(([u, list], ui) => (list || []).forEach((id, j) => R.doc_recent.push([u, j, ui, id])));
  (s.audit || []).forEach((a) => R.doc_audit.push([a.id, isoOrNull(a.at), a.by ?? null, a.action ?? null, a.objectId ?? null, a.title ?? null, a.detail ?? null, json(meta(a, KNOWN.audit))]));
  return R;
}

// --- rows -> state ----------------------------------------------------------
const group = (rows, key) => {
  const m = new Map();
  for (const r of rows) {
    const k = typeof key === "function" ? key(r) : r[key];
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
};
const byPos = (a, b) => a.position - b.position;
const ex = (r) => r.extra || null;

function aclFrom(entries) {
  const acl = { read: [], edit: [] };
  for (const e of (entries || []).sort(byPos)) acl[e.access].push(e.principal);
  return acl;
}

function propsFrom(rows) {
  const out = {};
  const byProp = group(rows, "property_id");
  const order = [...byProp.entries()].sort((a, b) => a[1][0].prop_position - b[1][0].prop_position);
  for (const [pid, list] of order) {
    list.sort(byPos);
    const vals = list.filter((r) => r.kind !== "e").map((r) => {
      switch (r.kind) {
        case "n": return Number(r.value_number);
        case "b": return r.value_bool;
        case "d": return r.value_date;
        case "z": return null;
        case "j": return JSON.parse(r.value_text);
        default: return r.value_text;
      }
    });
    out[pid] = list[0].is_array ? vals : vals[0];
  }
  return out;
}

function fromRows(D) {
  const v0 = D.doc_vaults[0] || {};
  const s = mk(ex(v0), [
    ["format", v0.format ?? 1], ["rev", Number(v0.rev || 0)], ["name", v0.name ?? "Company vault"], ["createdAt", fromTs(v0.vault_created_at)],
  ]);
  const members = group(D.doc_group_members, "group_id");
  s.users = D.doc_people.sort(byPos).map((u) => mk(ex(u), [["id", u.user_key], ["name", u.name], ["role", u.role]]));
  s.groups = D.doc_groups.sort(byPos).map((g) => mk(ex(g), [["id", g.id], ["name", g.name], ["members", (members.get(g.id) || []).sort(byPos).map((m) => m.user_key)]]));
  s.objectTypes = D.doc_object_types.sort(byPos).map((t) => mk(ex(t), [["id", t.id], ["name", t.name], ["plural", t.plural], ["icon", t.icon], ["hasFiles", t.has_files]]));
  const items = group(D.doc_value_list_items, "list_id");
  s.props = D.doc_properties.sort(byPos).map((p) => mk(ex(p), [
    ["id", p.id], ["name", p.name], ["type", p.data_type], ["lookup", p.lookup_type], ["multi", p.multi], ["unit", p.unit],
    ["options", p.value_list_id ? (items.get(p.value_list_id) || []).sort(byPos).map((x) => x.label) : null],
  ]));
  const acl = group(D.doc_acl_entries, (r) => r.owner_kind + ":" + r.owner_id);
  const wfStates = group(D.doc_workflow_states, "workflow_id");
  const wfTrans = group(D.doc_workflow_transitions, "workflow_id");
  s.workflows = D.doc_workflows.sort(byPos).map((w) => mk(ex(w), [
    ["id", w.id], ["name", w.name],
    ["states", (wfStates.get(w.id) || []).sort(byPos).map((st) => mk(ex(st), [
      ["id", st.id], ["name", st.name], ["color", st.color], ["locked", st.locked], ["final", st.final], ["requireAck", st.require_ack],
    ]))],
    ["transitions", (wfTrans.get(w.id) || []).sort(byPos).map((t) => mk(ex(t), [
      ["id", t.id], ["from", t.from_state], ["to", t.to_state], ["name", t.name], ["assign", t.assign_to], ["signature", t.signature_meaning],
      ["approverOnly", t.approver_only], ["adminOnly", t.admin_only], ["needsComment", t.needs_comment],
    ]))],
  ]));
  const classProps = group(D.doc_class_properties, "class_id");
  s.classes = D.doc_classes.sort(byPos).map((c) => {
    const cp = classProps.get(c.id) || [];
    return mk(ex(c), [
      ["id", c.id], ["type", c.object_type_id], ["name", c.name],
      ["props", cp.filter((r) => r.position !== null).sort((a, b) => a.position - b.position).map((r) => r.property_id)],
      ["required", cp.filter((r) => r.required_position !== null).sort((a, b) => a.required_position - b.required_position).map((r) => r.property_id)],
      ["workflow", c.workflow_id],
      ["retention", c.has_retention ? mk(c.retention_extra, [["basis", c.retention_basis], ["years", num(c.retention_years)], ["action", c.retention_action]]) : null],
      ["keywords", c.keywords],
      ["defaultAcl", c.has_default_acl ? aclFrom(acl.get("class:" + c.id)) : null],
    ]);
  });
  s.views = D.doc_views.sort(byPos).map((v) => mk(ex(v), [
    ["id", v.id], ["name", v.name], ["owner", v.owner_key], ["shared", v.shared], ["builtin", v.builtin], ["filter", v.filter], ["groupBy", v.group_by],
  ]));

  const vers = group(D.doc_versions, "object_id");
  const sigs = new Map(D.doc_signatures.map((g) => [g.object_id + "#" + g.v, g]));
  const vfiles = group(D.doc_version_files, (r) => r.object_id + "#" + r.v);
  const files = new Map(D.doc_files.map((f) => [f.sha256, f]));
  const pvals = group(D.doc_property_values, (r) => r.object_id + "#" + r.v);
  const hist = group(D.doc_state_history, "object_id");
  const comments = group(D.doc_comments, "object_id");
  const acks = group(D.doc_acknowledgements, "object_id");
  const favs = group(D.doc_favorites, "object_id");
  const revRows = group(D.doc_revisions || [], "object_id");
  const revFiles = group(D.doc_revision_files || [], (r) => r.object_id + "#" + r.letter);
  const revEcos = group(D.doc_revision_ecos || [], (r) => r.object_id + "#" + r.letter);
  const revApps = group(D.doc_revision_approvals || [], (r) => r.object_id + "#" + r.letter);
  const revsFrom = (id) => {
    const list = (revRows.get(id) || []).sort(byPos);
    if (!list.length) return undefined;
    return list.map((r) => {
      const k = id + "#" + r.letter;
      const x = { ...(ex(r) || {}) };
      return mk(x, [
        ["letter", r.letter], ["state", r.state], ["customerRev", r.customer_rev ?? ""], ["note", r.note ?? ""], ["basedOn", r.based_on],
        ["createdAt", fromTs(r.created_at)], ["createdBy", r.created_by], ["submittedAt", fromTs(r.submitted_at)], ["submittedBy", r.submitted_by],
        ["releasedAt", fromTs(r.released_at)], ["supersededAt", fromTs(r.superseded_at)], ["supersededBy", r.superseded_by],
        ["files", (revFiles.get(k) || []).sort(byPos).map((f) => {
          const o = mk(ex(f), [["name", f.name], ["size", num(f.size_bytes)], ["mime", f.mime], ["sha", f.sha256],
            ["text", f.text_override !== null ? f.text_override : (files.get(f.sha256) || {}).text || ""], ["at", fromTs(f.added_at)], ["by", f.added_by]]);
          if (f.eco_id) o.ecoId = f.eco_id;
          if (f.carried_from) o.from = f.carried_from;
          return o;
        })],
        ["ecos", (revEcos.get(k) || []).sort(byPos).map((e) => e.eco_id)],
        ["approvals", (revApps.get(k) || []).sort(byPos).map((a) => {
          const x2 = { ...(ex(a) || {}) };
          const gx = x2.signature; delete x2.signature;
          const o = mk(Object.keys(x2).length ? x2 : null, [["user", a.user_key], ["adhoc", a.adhoc], ["decision", a.decision], ["at", fromTs(a.decided_at)], ["comment", a.comment]]);
          if (a.signature_name || gx) {
            const { by, reason, ...more } = gx || {};
            o.signature = { by: by ?? a.user_key, name: a.signature_name, meaning: a.signature_meaning, reason: reason ?? "", at: fromTs(a.signed_at), ...more };
          }
          return o;
        })],
      ]);
    });
  };
  const sigFrom = (g) => mk(ex(g), [["by", g.signed_by], ["name", g.name], ["meaning", g.meaning], ["reason", g.reason], ["at", fromTs(g.signed_at)]]);

  s.objects = {};
  for (const r of D.doc_objects.sort(byPos)) {
    const versions = (vers.get(r.id) || []).sort(byPos).map((v) => {
      const g = sigs.get(r.id + "#" + v.v);
      return mk(ex(v), [
        ["v", v.v], ["at", fromTs(v.at)], ["by", v.by_user], ["comment", v.comment], ["title", v.title],
        ["files", (vfiles.get(r.id + "#" + v.v) || []).sort(byPos).map((f) => ({
          name: f.name, size: num(f.size_bytes), mime: f.mime, sha: f.sha256,
          text: f.text_override !== null ? f.text_override : (files.get(f.sha256) || {}).text || "",
        }))],
        ["props", propsFrom(pvals.get(r.id + "#" + v.v) || [])],
        ["signature", g ? sigFrom(g) : null],
      ]);
    });
    s.objects[r.id] = mk(ex(r), [
      ["id", r.id], ["type", r.object_type_id], ["classId", r.class_id], ["title", r.title],
      ["props", propsFrom(pvals.get(r.id + "#0") || [])],
      ["versions", versions],
      ["createdAt", fromTs(r.created_at)], ["createdBy", r.created_by],
      ["modifiedAt", fromTs(r.modified_at)], ["modifiedBy", r.modified_by],
      ["checkedOutBy", r.checked_out_by], ["checkedOutAt", fromTs(r.checked_out_at)],
      ["workflow", r.workflow_id ? {
        id: r.workflow_id, state: r.state_id,
        history: (hist.get(r.id) || []).sort(byPos).map((h) => {
          const g = h.signature_v !== null ? sigs.get(r.id + "#" + h.signature_v) : null;
          return mk(ex(h), [
            ["at", fromTs(h.at)], ["by", h.by_user], ["from", h.from_state], ["to", h.to_state], ["name", h.name], ["comment", h.comment],
            ["signature", g ? sigFrom(g) : null],
          ]);
        }),
      } : null],
      ["acl", r.has_custom_acl ? aclFrom(acl.get("object:" + r.id)) : null],
      ["comments", (comments.get(r.id) || []).sort(byPos).map((c) => mk(ex(c), [["id", c.id], ["by", c.by_user], ["at", fromTs(c.at)], ["text", c.body], ["v", c.v]]))],
      ["acks", (acks.get(r.id) || []).sort(byPos).map((k) => ({ by: k.by_user, at: fromTs(k.at), v: k.v }))],
      ["favoritesBy", (favs.get(r.id) || []).sort(byPos).map((f) => f.user_key)],
      ["deleted", r.deleted], ["deletedAt", fromTs(r.deleted_at)], ["deletedBy", r.deleted_by],
      ["archived", r.archived], ["isTemplate", r.is_template],
      ["retention", r.has_retention ? mk(r.retention_extra, [["hold", r.legal_hold], ["flagged", fromTs(r.retention_flagged_at)]]) : null],
    ]);
    const revs = revsFrom(r.id);
    if (revs) s.objects[r.id].revs = revs;
  }

  const people = group(D.doc_assignment_people, "assignment_id");
  s.assignments = D.doc_assignments.sort(byPos).map((a) => {
    const pp = (people.get(a.id) || []).sort(byPos);
    return mk(ex(a), [
      ["id", a.id], ["objectId", a.object_id], ["title", a.title], ["kind", a.kind],
      ["assignees", pp.filter((x) => x.role === "assignee").map((x) => x.user_key)],
      ["due", a.due], ["createdBy", a.created_by], ["createdAt", fromTs(a.created_at)], ["done", a.done],
      ["completedBy", pp.filter((x) => x.role === "completed").map((x) => x.user_key)],
      ["outcome", a.outcome], ["comment", a.comment], ["completedAt", fromTs(a.completed_at)], ["transitionId", a.transition_id],
    ]);
  });
  s.audit = D.doc_audit.map((a) => mk(ex(a), [["id", a.id], ["at", fromTs(a.at)], ["by", a.by_user], ["action", a.action], ["objectId", a.object_id], ["title", a.title], ["detail", a.detail]]));
  s.notifications = D.doc_notifications.map((n) => mk(ex(n), [["id", n.id], ["to", n.to_user], ["at", fromTs(n.at)], ["text", n.body], ["objectId", n.object_id], ["read", n.is_read]]));
  s.shareLinks = D.doc_share_links.sort(byPos).map((l) => mk(ex(l), [
    ["token", l.token], ["objectId", l.object_id], ["v", l.v], ["createdBy", l.created_by], ["createdAt", fromTs(l.created_at)],
    ["expiresAt", fromTs(l.expires_at)], ["revoked", l.revoked], ["downloads", l.downloads],
  ]));
  s.recent = {};
  for (const r of D.doc_recent.sort((a, b) => a.user_position - b.user_position || a.position - b.position)) (s.recent[r.user_key] ||= []).push(r.object_id);
  if (v0.settings !== null && v0.settings !== undefined) s.settings = v0.settings;
  if (D.doc_number_schemes && D.doc_number_schemes.length) s.numbering = D.doc_number_schemes.sort(byPos).map((n) => mk(ex(n), [["id", n.id], ["name", n.name], ["prefix", n.prefix], ["digits", Number(n.digits)], ["start", Number(n.start_at)]]));
  return s;
}

// --- reading and writing ----------------------------------------------------
const ORDER_BY = { doc_audit: "seq DESC", doc_notifications: "seq" };

async function load(client, org) {
  const D = {};
  for (const t of TABLES) {
    const limit = t === "doc_audit" ? ` LIMIT ${AUDIT_IN_MEMORY}` : "";
    const order = ORDER_BY[t] ? ` ORDER BY ${ORDER_BY[t]}` : "";
    const cols = t === "doc_files" ? "sha256, size_bytes, mime, text" : "*";
    const where = t === "doc_files"
      ? "org_id = $1 AND sha256 IN (SELECT sha256 FROM doc_version_files WHERE org_id = $1)"
        + " OR org_id = $1 AND sha256 IN (SELECT sha256 FROM doc_revision_files WHERE org_id = $1)"
      : "org_id = $1";
    D[t] = (await client.query(`SELECT ${cols} FROM ${t} WHERE ${where}${order}${limit}`, [org])).rows;
  }
  if (!D.doc_vaults.length || D.doc_vaults[0].format === null) return null;
  D.doc_audit.reverse();
  return fromRows(D);
}

const keyOf = (t, row) => JSON.stringify(T[t].pk.map((c) => row[T[t].cols.indexOf(c)]));

// Turn rows into { table: Map(key -> JSON of row) } so two saves can be compared.
function index(R) {
  const I = {};
  for (const t of TABLES) {
    const m = new Map();
    for (const row of R[t]) m.set(keyOf(t, row), row);
    I[t] = m;
  }
  return I;
}

async function lastAuditHash(client, org) {
  const r = await client.query("SELECT hash FROM doc_audit WHERE org_id = $1 ORDER BY seq DESC LIMIT 1", [org]);
  return r.rows[0] ? r.rows[0].hash : "";
}

// The hash covers each audit row in one fixed form: JSON with sorted keys and
// timestamps as ISO strings, so reading it back from Postgres gives the same hash.
function canon(v) {
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  return JSON.stringify(v === undefined ? null : v);
}
// row: [id, at, by, action, objectId, title, detail, extra(object or null)]
const auditHash = (prev, row) => crypto.createHash("sha256").update(prev + "\n" + canon(row)).digest("hex");
const auditRow = (row) => [row[0], row[1], row[2], row[3], row[4], row[5], row[6], row[7] === null ? null : JSON.parse(row[7])];

async function upsert(client, org, t, rows) {
  const def = T[t];
  const cols = ["org_id", ...def.cols];
  const pk = ["org_id", ...def.pk];
  const per = Math.max(1, Math.floor(30000 / cols.length));
  const updates = def.cols.filter((c) => !def.pk.includes(c));
  const onConflict = t === "doc_files"
    ? "DO UPDATE SET size_bytes = EXCLUDED.size_bytes, mime = EXCLUDED.mime, text = CASE WHEN EXCLUDED.text <> '' THEN EXCLUDED.text ELSE doc_files.text END"
    : updates.length ? "DO UPDATE SET " + updates.map((c) => `${c} = EXCLUDED.${c}`).join(", ") : "DO NOTHING";
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const params = [];
    const values = chunk.map((row) => {
      const vals = [org, ...row];
      return "(" + vals.map((v) => { params.push(v); return "$" + params.length; }).join(", ") + ")";
    });
    const pkClause = def.pk.length ? `(${pk.join(", ")})` : "(org_id)";
    await client.query(`INSERT INTO ${t} (${cols.join(", ")}) VALUES ${values.join(", ")} ON CONFLICT ${pkClause} ${onConflict}`, params);
  }
}

async function remove(client, org, t, keys) {
  const def = T[t];
  const per = 500;
  for (let i = 0; i < keys.length; i += per) {
    const chunk = keys.slice(i, i + per);
    const params = [org];
    const ors = chunk.map((k) => {
      const vals = JSON.parse(k);
      return "(" + def.pk.map((c, j) => { params.push(vals[j]); return `${c} = $${params.length}`; }).join(" AND ") + ")";
    });
    await client.query(`DELETE FROM ${t} WHERE org_id = $1 AND (${ors.join(" OR ")})`, params);
  }
}

// Write what changed between two indexes (prev may be null for a full write).
async function save(client, org, prev, next) {
  for (const t of TABLES) {
    const def = T[t];
    const a = prev ? prev[t] : new Map();
    const b = next[t];
    if (def.mode === "append") {
      const fresh = [...b.entries()].filter(([k]) => !a.has(k)).map(([, row]) => row);
      if (!fresh.length) continue;
      // Skip rows already stored (a full write after a restart).
      const ids = fresh.map((r) => r[0]);
      const have = new Set((await client.query(`SELECT id FROM ${t} WHERE org_id = $1 AND id = ANY($2)`, [org, ids])).rows.map((r) => r.id));
      let prevHash = await lastAuditHash(client, org);
      for (const row of fresh) {
        if (have.has(row[0])) continue;
        const hash = auditHash(prevHash, auditRow(row));
        await client.query(
          `INSERT INTO doc_audit (org_id, ${def.cols.join(", ")}, prev_hash, hash) VALUES ($1, ${def.cols.map((_, i) => "$" + (i + 2)).join(", ")}, $${def.cols.length + 2}, $${def.cols.length + 3})`,
          [org, ...row, prevHash, hash]);
        prevHash = hash;
      }
      continue;
    }
    const changed = [];
    for (const [k, row] of b) {
      const old = a.get(k);
      if (!old || JSON.stringify(old) !== JSON.stringify(row)) changed.push(row);
    }
    if (def.mode === "sync") {
      const gone = [...a.keys()].filter((k) => !b.has(k));
      if (gone.length) await remove(client, org, t, gone);
    }
    if (changed.length) await upsert(client, org, t, changed);
  }
}

// Check the audit chain for one company. Returns { ok, rows, brokenAt }.
async function verifyAudit(client, org) {
  const r = await client.query(`SELECT ${T.doc_audit.cols.join(", ")}, prev_hash, hash FROM doc_audit WHERE org_id = $1 ORDER BY seq`, [org]);
  let prev = "";
  for (let i = 0; i < r.rows.length; i++) {
    const x = r.rows[i];
    const row = [x.id, fromTs(x.at), x.by_user, x.action, x.object_id, x.title, x.detail, x.extra];
    if (x.prev_hash !== prev || auditHash(prev, row) !== x.hash) return { ok: false, rows: r.rows.length, brokenAt: x.id };
    prev = x.hash;
  }
  return { ok: true, rows: r.rows.length, brokenAt: null };
}

module.exports = { TABLES, T, toRows, fromRows, index, load, save, verifyAudit };
