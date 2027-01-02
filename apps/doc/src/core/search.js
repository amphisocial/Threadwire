// Search and views. Finds documents by what they are (metadata) and by what
// they say (full text), ranked with BM25, plus the virtual folders that views
// build from metadata instead of real folders.

import { tokenize, normalize, snippet } from "./text.js";
import { getClass, getProp, getWorkflow, currentVersion, displayValue, stateOf, userName, retentionDue, REV_STATES } from "./vault.js";

const indexCache = new WeakMap();

function fieldsOf(s, o) {
  const cur = currentVersion(o);
  const meta = [];
  const cls = getClass(s, o.classId);
  if (cls) meta.push(cls.name);
  for (const [k, v] of Object.entries(o.props || {})) meta.push(displayValue(s, k, v));
  const st = stateOf(s, o);
  if (st) meta.push(st.name);
  const files = cur ? cur.files : [];
  return {
    title: o.title + " " + files.map((f) => f.name).join(" "),
    meta: meta.join(" "),
    body: files.map((f) => f.text || "").join("\n") + " " + (o.comments || []).map((c) => c.text).join(" "),
  };
}

export function buildIndex(s) {
  const cached = indexCache.get(s);
  if (cached && cached.rev === s.rev && cached.n === Object.keys(s.objects).length) return cached;
  const docs = [];
  const df = new Map();
  let total = 0;
  for (const o of Object.values(s.objects)) {
    const f = fieldsOf(s, o);
    const tf = new Map();
    const add = (text, w) => {
      for (const t of tokenize(text)) tf.set(t, (tf.get(t) || 0) + w);
    };
    add(f.title, 3);
    add(f.meta, 2);
    add(f.body, 1);
    let len = 0;
    for (const v of tf.values()) len += v;
    for (const t of tf.keys()) df.set(t, (df.get(t) || 0) + 1);
    total += len;
    docs.push({ id: o.id, tf, len, text: f.body, meta: f.meta });
  }
  const idx = { rev: s.rev, n: docs.length, docs, df, avg: docs.length ? total / docs.length : 1 };
  indexCache.set(s, idx);
  return idx;
}

export function bm25(idx, terms, ids) {
  const k1 = 1.4, b = 0.72;
  const N = idx.docs.length || 1;
  const out = new Map();
  for (const d of idx.docs) {
    if (ids && !ids.has(d.id)) continue;
    let score = 0;
    for (const t of terms) {
      const f = d.tf.get(t);
      if (!f) continue;
      const n = idx.df.get(t) || 0;
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (d.len / idx.avg))));
    }
    if (score > 0) out.set(d.id, score);
  }
  return out;
}

function today(now) {
  return new Date(now).toISOString().slice(0, 10);
}

export function matchesFilter(s, user, o, f = {}, now = Date.now()) {
  if (!f.includeDeleted && o.deleted) return false;
  if (f.onlyDeleted && !o.deleted) return false;
  if (!f.includeArchived && !f.onlyDeleted && o.archived) return false;
  if (f.type && o.type !== f.type) return false;
  if (f.classId && o.classId !== f.classId) return false;
  if (Array.isArray(f.classes) && f.classes.length && !f.classes.includes(o.classId)) return false;
  if (f.workflow && (!o.workflow || o.workflow.id !== f.workflow)) return false;
  if (f.state && (!o.workflow || o.workflow.state !== f.state)) return false;
  if (f.controlled && !(o.revs && o.revs.length)) return false;
  if (f.revState && !(o.revs && o.revs.length && o.revs[o.revs.length - 1].state === f.revState)) return false;
  if (f.checkedOutByMe && o.checkedOutBy !== user.id) return false;
  if (f.checkedOut && !o.checkedOutBy) return false;
  if (f.favorites && !(o.favoritesBy || []).includes(user.id)) return false;
  if (f.templates && !o.isTemplate) return false;
  if (f.modifiedFrom && o.modifiedAt.slice(0, 10) < f.modifiedFrom) return false;
  if (f.modifiedTo && o.modifiedAt.slice(0, 10) > f.modifiedTo) return false;
  if (f.expiringDays) {
    const e = o.props.p_expiry;
    if (!e) return false;
    const lim = today(now + f.expiringDays * 86400000);
    if (e > lim) return false;
  }
  if (f.reviewDue) {
    const r = o.props.p_review;
    if (!r || r > today(now)) return false;
  }
  if (f.retentionDue) {
    const d = retentionDue(s, o);
    if (!d || d > today(now)) return false;
  }
  if (f.props) {
    for (const [k, want] of Object.entries(f.props)) {
      if (want === undefined || want === "" || want === null) continue;
      const have = o.props[k];
      if (Array.isArray(have)) {
        if (!have.includes(want)) return false;
      } else if (String(have ?? "") !== String(want)) return false;
    }
  }
  return true;
}

// Parse a query like: torque spec class:"Drawing or spec" customer:harbor state:approved
export function parseQuery(s, q) {
  const filters = { props: {} };
  const free = [];
  const re = /(\w+):("([^"]*)"|(\S+))|"([^"]+)"|(\S+)/g;
  let m;
  while ((m = re.exec(q || ""))) {
    if (m[1]) {
      const key = m[1].toLowerCase();
      const val = (m[3] ?? m[4] ?? "").toLowerCase();
      if (key === "class") {
        const c = s.classes.find((x) => normalize(x.name).includes(val));
        if (c) filters.classId = c.id;
      } else if (key === "type") {
        const t = s.objectTypes.find((x) => normalize(x.name).includes(val) || normalize(x.plural).includes(val));
        if (t) filters.type = t.id;
      } else if (key === "state") {
        for (const wf of s.workflows) {
          const st = wf.states.find((x) => normalize(x.name).includes(val));
          if (st) { filters.state = st.id; break; }
        }
      } else {
        const p = s.props.find((x) => normalize(x.name).replace(/\s+/g, "") === key || x.id === "p_" + key);
        if (p && p.type === "lookup") {
          const hit = Object.values(s.objects).find((o) => o.type === p.lookup && normalize(o.title).includes(val));
          if (hit) filters.props[p.id] = hit.id;
          else free.push(val);
        } else if (p) filters.props[p.id] = p.type === "choice" ? (p.options || []).find((x) => normalize(x) === val) || val : val;
        else free.push(m[0]);
      }
    } else free.push(m[5] || m[6]);
  }
  return { text: free.join(" "), filters };
}

// hits: optional Map of id -> score from the server's full-text search. When
// given, it ranks the free words instead of the in-browser index.
export function search(s, user, { q = "", filters = {}, limit = 200, hits = null } = {}, now = Date.now()) {
  const parsed = parseQuery(s, q);
  const f = { ...parsed.filters, ...filters, props: { ...parsed.filters.props, ...(filters.props || {}) } };
  const terms = tokenize(parsed.text);
  const cand = Object.values(s.objects).filter((o) => matchesFilter(s, user, o, f, now));
  let results;
  if (terms.length) {
    const scores = hits || bm25(buildIndex(s), terms, new Set(cand.map((o) => o.id)));
    results = cand.filter((o) => scores.has(o.id)).map((o) => ({ obj: o, score: scores.get(o.id) }));
    results.sort((a, b) => b.score - a.score);
  } else {
    results = cand.map((o) => ({ obj: o, score: 0 }));
    results.sort((a, b) => (b.obj.modifiedAt > a.obj.modifiedAt ? 1 : -1));
  }
  const rawTerms = normalize(parsed.text).split(/\s+/).filter((t) => t.length > 1);
  for (const r of results) {
    const cur = currentVersion(r.obj);
    const body = cur ? cur.files.map((x) => x.text).join(" ") : "";
    r.snippet = rawTerms.length ? snippet(body, rawTerms) : "";
  }
  return { results: results.slice(0, limit), total: results.length, terms: rawTerms, facets: facets(s, results.map((r) => r.obj)) };
}

export function facets(s, objs) {
  const byClass = new Map();
  const byState = new Map();
  const byCustomer = new Map();
  const byProject = new Map();
  const inc = (m, k) => k && m.set(k, (m.get(k) || 0) + 1);
  for (const o of objs) {
    inc(byClass, o.classId);
    if (o.workflow) inc(byState, o.workflow.id + "/" + o.workflow.state);
    for (const c of [].concat(o.props.p_customer || [])) inc(byCustomer, c);
    for (const p of [].concat(o.props.p_project || [])) inc(byProject, p);
  }
  const sort = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
  return { classes: sort(byClass), states: sort(byState), customers: sort(byCustomer), projects: sort(byProject) };
}

// ---------------------------------------------------------------------------
// Views: virtual folders grouped by metadata
// ---------------------------------------------------------------------------

function groupKeys(s, o, key) {
  if (key === "class") return [{ k: o.classId, label: getClass(s, o.classId)?.name || "No class" }];
  if (key === "workflow") {
    if (!o.workflow) return [{ k: "_none", label: "No workflow" }];
    return [{ k: o.workflow.id, label: getWorkflow(s, o.workflow.id)?.name || "Workflow" }];
  }
  if (key === "state") {
    const st = stateOf(s, o);
    return [{ k: st ? st.id : "_none", label: st ? st.name : "No state" }];
  }
  if (key === "modified") return [{ k: o.modifiedAt.slice(0, 7), label: o.modifiedAt.slice(0, 7) }];
  if (key === "createdBy") return [{ k: o.createdBy, label: userName(s, o.createdBy) }];
  const p = getProp(s, key);
  const v = o.props[key];
  if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) return [{ k: "_none", label: `No ${p ? p.name.toLowerCase() : key}` }];
  if (p && p.type === "lookup") return [].concat(v).map((id) => ({ k: id, label: s.objects[id]?.title || "(removed)" }));
  if (p && p.type === "date") return [{ k: String(v).slice(0, 7), label: String(v).slice(0, 7) }];
  return [{ k: String(v), label: displayValue(s, key, v) }];
}

// Returns { folders: [{key,label,count}], items: [obj] } for the given path
// through the view's grouping levels.
export function browseView(s, user, view, path = [], now = Date.now()) {
  const objs = Object.values(s.objects).filter((o) => matchesFilter(s, user, o, view.filter || {}, now));
  let set = objs;
  const levels = view.groupBy || [];
  for (let i = 0; i < path.length && i < levels.length; i++) {
    set = set.filter((o) => groupKeys(s, o, levels[i]).some((g) => g.k === path[i]));
  }
  if (path.length < levels.length) {
    const key = levels[path.length];
    const m = new Map();
    for (const o of set) for (const g of groupKeys(s, o, key)) {
      const e = m.get(g.k) || { key: g.k, label: g.label, count: 0 };
      e.count++;
      m.set(g.k, e);
    }
    const folders = [...m.values()].sort((a, b) => (a.key === "_none") - (b.key === "_none") || a.label.localeCompare(b.label));
    return { folders, items: [] };
  }
  return { folders: [], items: set.sort((a, b) => (b.modifiedAt > a.modifiedAt ? 1 : -1)) };
}

export function groupLabel(s, key, k) {
  if (key === "class") return getClass(s, k)?.name || k;
  if (key === "workflow") return getWorkflow(s, k)?.name || "No workflow";
  if (key === "state") {
    for (const wf of s.workflows) { const st = wf.states.find((x) => x.id === k); if (st) return st.name; }
    if (REV_STATES[k]) return REV_STATES[k].name;
    return "No state";
  }
  if (k === "_none") return "None";
  if (s.objects[k]) return s.objects[k].title;
  if (key === "createdBy") return userName(s, k);
  return k;
}

// Objects that point at this one through a lookup property, and the ones it
// points at. This is how a customer shows all its contracts, quotes and emails.
export function relationships(s, obj) {
  const out = [];
  for (const [k, v] of Object.entries(obj.props || {})) {
    const p = getProp(s, k);
    if (p && p.type === "lookup") for (const id of [].concat(v)) if (s.objects[id]) out.push({ dir: "to", prop: p, obj: s.objects[id] });
  }
  const inbound = [];
  for (const o of Object.values(s.objects)) {
    if (o.id === obj.id || o.deleted) continue;
    for (const [k, v] of Object.entries(o.props || {})) {
      const p = getProp(s, k);
      if (p && p.type === "lookup" && [].concat(v).includes(obj.id)) inbound.push({ dir: "from", prop: p, obj: o });
    }
  }
  return [...out, ...inbound];
}
