import React, { useMemo, useState } from "react";
import { Folder, ChevronRight, Trash2, Plus, Pencil } from "lucide-react";
import { useApp, ObjTable, Modal, askBox } from "./common.jsx";
import { browseView, groupLabel } from "../core/search.js";
import { isAdmin } from "../core/vault.js";

const GROUP_OPTIONS = (state) => [
  ["class", "Class"],
  ["workflow", "Workflow"],
  ["state", "Workflow state"],
  ["createdBy", "Created by"],
  ["modified", "Month changed"],
  ...state.props.filter((p) => ["lookup", "choice", "user", "date"].includes(p.type)).map((p) => [p.id, p.name]),
];

// Edit a view: which objects it shows, and how they're grouped into folders.
export function ViewEditor({ view, onClose }) {
  const { state, user, run, go } = useApp();
  const [name, setName] = useState(view ? view.name : "");
  const [filter, setFilter] = useState(view ? { ...view.filter, props: { ...((view.filter || {}).props || {}) } } : { type: "document", props: {} });
  const [groupBy, setGroupBy] = useState(view ? [...(view.groupBy || [])] : ["class"]);
  const [shared, setShared] = useState(view ? !!view.shared : false);
  const upd = (k, v) => setFilter((f) => { const n = { ...f }; if (v === "" || v === null || v === undefined || v === false) delete n[k]; else n[k] = v; return n; });
  const updProp = (k, v) => setFilter((f) => { const props = { ...(f.props || {}) }; if (!v) delete props[k]; else props[k] = v; return { ...f, props }; });
  const save = async () => {
    const r = await run("saveView", { id: view && view.id, name, filter, groupBy: groupBy.filter(Boolean), shared }, "View saved.");
    onClose();
    go("view", r.id);
  };
  const lookupProps = state.props.filter((p) => p.type === "lookup");
  return (
    <Modal title={view ? "Edit view" : "New view"} onClose={onClose}>
      <div className="kv">
        <label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Open quotes by customer" />
        <label>Show</label>
        <select value={filter.type || ""} onChange={(e) => upd("type", e.target.value)}>
          <option value="">Everything</option>
          {state.objectTypes.map((t) => <option key={t.id} value={t.id}>{t.plural}</option>)}
        </select>
        <label>Class</label>
        <select value={filter.classId || ""} onChange={(e) => upd("classId", e.target.value)}>
          <option value="">Any class</option>
          {state.classes.filter((c) => !filter.type || c.type === filter.type).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <label>Workflow state</label>
        <select value={filter.state || ""} onChange={(e) => upd("state", e.target.value)}>
          <option value="">Any state</option>
          {state.workflows.map((w) => <optgroup key={w.id} label={w.name}>{w.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>)}
        </select>
        {lookupProps.map((p) => (
          <React.Fragment key={p.id}>
            <label>{p.name}</label>
            <select value={(filter.props || {})[p.id] || ""} onChange={(e) => updProp(p.id, e.target.value)}>
              <option value="">Any</option>
              {Object.values(state.objects).filter((o) => o.type === p.lookup && !o.deleted).map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
            </select>
          </React.Fragment>
        ))}
        <label>Expiring within</label>
        <select value={filter.expiringDays || ""} onChange={(e) => upd("expiringDays", e.target.value ? Number(e.target.value) : "")}>
          <option value="">Any time</option>
          {[30, 60, 90, 180, 365].map((d) => <option key={d} value={d}>{d} days</option>)}
        </select>
        <label>Other</label>
        <div className="row wrap">
          <label className="check"><input type="checkbox" checked={!!filter.checkedOut} onChange={(e) => upd("checkedOut", e.target.checked)} /> Checked out</label>
          <label className="check"><input type="checkbox" checked={!!filter.reviewDue} onChange={(e) => upd("reviewDue", e.target.checked)} /> Review due</label>
          <label className="check"><input type="checkbox" checked={!!filter.includeArchived} onChange={(e) => upd("includeArchived", e.target.checked)} /> Include archived</label>
        </div>
        {[0, 1, 2].map((i) => (
          <React.Fragment key={i}>
            <label>{i === 0 ? "Group into folders by" : "Then by"}</label>
            <select value={groupBy[i] || ""} onChange={(e) => { const g = [...groupBy]; g[i] = e.target.value; setGroupBy(g.slice(0, e.target.value ? 3 : i)); }} disabled={i > 0 && !groupBy[i - 1]}>
              <option value="">{i === 0 ? "No folders, just a list" : "Nothing more"}</option>
              {GROUP_OPTIONS(state).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </React.Fragment>
        ))}
        {isAdmin(user) && (<><label>Who sees it</label><label className="check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} /> Everyone in the company</label></>)}
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={save} disabled={!name.trim()}>Save view</button>
      </div>
    </Modal>
  );
}

export default function Browse({ viewId, path }) {
  const { state, user, open, go, run, newDocument } = useApp();
  const [edit, setEdit] = useState(null);
  const view = state.views.find((v) => v.id === viewId);
  const res = useMemo(() => (view ? browseView(state, user, view, path) : null), [state, user, view, path.join("/")]); // eslint-disable-line
  if (!view) return <div className="empty">That view isn't here any more.</div>;
  const levels = view.groupBy || [];
  const mineToEdit = !view.builtin && (view.owner === user.id || isAdmin(user));
  const t = state.objectTypes.find((x) => x.id === (view.filter || {}).type);

  return (
    <div>
      <div className="row between" style={{ marginBottom: 6 }}>
        <h1>{view.name}</h1>
        <div className="row">
          {t && t.id !== "document" && <button className="btn" onClick={() => newDocument({ type: t.id })}><Plus size={14} /> New {t.name.toLowerCase()}</button>}
          {mineToEdit && <button className="btn g" onClick={() => setEdit(view)}><Pencil size={14} /> Edit</button>}
          {mineToEdit && <button className="btn g" onClick={async () => { if (await askBox({ title: "Remove this view?", message: `"${view.name}" goes away. No documents are deleted.`, ok: "Remove view", danger: true })) { await run("deleteView", { id: view.id }, "View removed."); go("home"); } }}><Trash2 size={14} /></button>}
          <button className="btn" onClick={() => setEdit("new")}><Plus size={14} /> New view</button>
        </div>
      </div>
      <p className="sub">These folders aren't places where files are kept. They're built from each document's details, so one document can show up under its customer, its project and its class at once.</p>
      <div className="crumbs">
        <button onClick={() => go("view", view.id)}>{view.name}</button>
        {path.map((k, i) => (
          <React.Fragment key={i}>
            <ChevronRight size={13} />
            <button onClick={() => go("view", view.id, ...path.slice(0, i + 1))}>{groupLabel(state, levels[i], k)}</button>
          </React.Fragment>
        ))}
      </div>
      {res.folders.length > 0 && (
        <div className="grid g3">
          {res.folders.map((f) => (
            <div key={f.key} className="folder" onClick={() => go("view", view.id, ...path, f.key)}>
              <Folder size={18} color="var(--teal)" />
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.label}</span>
              <span className="mute small">{f.count}</span>
            </div>
          ))}
        </div>
      )}
      {res.folders.length === 0 && (
        <div className="card tight">
          <ObjTable items={res.items} onOpen={open} columns={t && t.id !== "document" ? ["class", "modified"] : ["class", "customer", "state", "modified"]} empty="Nothing in this view yet." />
        </div>
      )}
      {edit && <ViewEditor view={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
