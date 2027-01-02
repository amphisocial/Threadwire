import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { X } from "lucide-react";
import { getProp, stateOf, displayValue, getClass, userName } from "../core/vault.js";

export const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function fmtDate(isoStr, withTime = false) {
  if (!isoStr) return "";
  const d = new Date(isoStr.length === 10 ? isoStr + "T12:00:00" : isoStr);
  if (Number.isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) });
}

export function ago(isoStr) {
  const ms = Date.now() - new Date(isoStr).getTime();
  const m = Math.round(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} days ago`;
  return fmtDate(isoStr);
}

export function size(n) {
  if (!n) return "0 KB";
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  return (n / 1024 / 1024).toFixed(1) + " MB";
}

export function FileBadge({ name, type }) {
  const ext = name ? (name.split(".").pop() || "").slice(0, 4).toUpperCase() : "";
  const colors = { PDF: "#F0646A", DOCX: "#7AA7FF", XLSX: "#2BC4B0", PPTX: "#F0A93B", MD: "#B4BECB", EML: "#C49BFF" };
  if (!name) return <span className="ftype">{type ? type.slice(0, 3).toUpperCase() : "OBJ"}</span>;
  return <span className="ftype" style={{ color: colors[ext] || "var(--ink2)" }}>{ext || "FILE"}</span>;
}

export function StateChip({ obj }) {
  const { state } = useApp();
  const st = stateOf(state, obj);
  if (!st) return null;
  return <span className="chip"><i style={{ background: st.color }} />{st.name}</span>;
}

export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={wide ? { width: "min(980px,100%)" } : null} role="dialog" aria-label={title}>
        <div className="row between" style={{ marginBottom: 14 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// In-app stand-ins for confirm() and prompt(), which some browsers and
// embedded previews block. Resolve to true/false, or the text/null.
function AskBox({ title, message, input, ok, danger, done }) {
  const [v, setV] = useState(input ?? "");
  const ref = useRef(null);
  useEffect(() => { ref.current && ref.current.focus(); }, []);
  const yes = () => done(input === undefined ? true : v);
  return (
    <Modal title={title} onClose={() => done(input === undefined ? false : null)}>
      {message && <p style={{ marginTop: 0 }}>{message}</p>}
      {input !== undefined && <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Enter" && yes()} />}
      <div className="row" style={{ justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        <button className="btn g" onClick={() => done(input === undefined ? false : null)}>Cancel</button>
        <button ref={input === undefined ? ref : null} className={danger ? "btn d" : "btn p"} onClick={yes}>{ok || "OK"}</button>
      </div>
    </Modal>
  );
}
export function askBox(opts) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    const root = createRoot(el);
    const done = (val) => { root.unmount(); el.remove(); resolve(val); };
    root.render(<AskBox {...opts} done={done} />);
  });
}

// One input for any property type.
// scope: the other details of the record being filled in, so a link to a
// customer's own records (their ECOs) only offers that customer's.
export function PropInput({ propId, value, onChange, disabled, scope }) {
  const { state } = useApp();
  const p = getProp(state, propId);
  if (!p) return null;
  if (p.type === "choice") {
    return (
      <select value={value || ""} onChange={(e) => onChange(e.target.value || null)} disabled={disabled}>
        <option value="">Not set</option>
        {(p.options || []).map((o) => <option key={o}>{o}</option>)}
      </select>
    );
  }
  if (p.type === "user") {
    return (
      <select value={value || ""} onChange={(e) => onChange(e.target.value || null)} disabled={disabled}>
        <option value="">Not set</option>
        {state.users.filter((u) => u.role !== "portal").map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>
    );
  }
  if (p.type === "lookup") {
    const lt = state.objectTypes.find((t) => t.id === p.lookup);
    const mine = [].concat((scope && scope.p_customer) || []);
    const fits = (o) => !lt || !lt.sameCustomer || (mine.length > 0 && [].concat(o.props.p_customer || []).every((c) => mine.includes(c)));
    const opts = Object.values(state.objects).filter((o) => o.type === p.lookup && !o.deleted && fits(o)).sort((a, b) => a.title.localeCompare(b.title));
    const vals = [].concat(value || []);
    if (!p.multi) {
      return (
        <select value={vals[0] || ""} onChange={(e) => onChange(e.target.value || null)} disabled={disabled}>
          <option value="">Not set</option>
          {opts.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
        </select>
      );
    }
    return (
      <div className="row wrap" style={{ gap: 6 }}>
        {vals.map((id) => (
          <span key={id} className="chip teal">
            {state.objects[id]?.title || "(removed)"}
            {!disabled && <button className="iconbtn" style={{ padding: 0 }} onClick={() => onChange(vals.filter((x) => x !== id))} aria-label="Remove"><X size={12} /></button>}
          </span>
        ))}
        {!disabled && (
          <select value="" onChange={(e) => e.target.value && onChange([...vals, e.target.value])} style={{ width: "auto", minWidth: 160 }}>
            <option value="">Add {p.name.toLowerCase()}…</option>
            {opts.filter((o) => !vals.includes(o.id)).map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        )}
      </div>
    );
  }
  if (p.type === "bool") return <label className="check"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} disabled={disabled} /> Yes</label>;
  return (
    <input
      type={p.type === "date" ? "date" : p.type === "number" ? "number" : "text"}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      step={p.type === "number" ? "any" : undefined}
    />
  );
}

export function PropValue({ propId, value }) {
  const { state, open } = useApp();
  const p = getProp(state, propId);
  if (p && p.type === "lookup") {
    return (
      <span className="row wrap" style={{ gap: 6 }}>
        {[].concat(value || []).map((id) => state.objects[id] ? <a key={id} href={"#/o/" + id} onClick={(e) => { e.preventDefault(); open(id); }}>{state.objects[id].title}</a> : <span key={id} className="mute">(not visible to you)</span>)}
      </span>
    );
  }
  return <span>{displayValue(state, propId, value) || <span className="mute">Not set</span>}</span>;
}

export function ObjTable({ items, onOpen, selected, columns = ["class", "state", "modified"], empty = "Nothing here yet." }) {
  const { state } = useApp();
  if (!items.length) return <div className="empty">{empty}</div>;
  return (
    <table className="list">
      <thead>
        <tr>
          <th>Name</th>
          {columns.includes("class") && <th className="hide-sm">Class</th>}
          {columns.includes("customer") && <th className="hide-sm">Customer</th>}
          {columns.includes("state") && <th>State</th>}
          {columns.includes("modified") && <th className="hide-sm">Changed</th>}
        </tr>
      </thead>
      <tbody>
        {items.map((o) => {
          const cur = o.versions[o.versions.length - 1];
          const f = cur && cur.files[0];
          return (
            <tr key={o.id} className={"click" + (selected === o.id ? " sel" : "")} onClick={() => onOpen(o.id)}>
              <td>
                <div className="title">
                  <FileBadge name={f && f.name} type={o.type} />
                  <div style={{ minWidth: 0 }}>
                    <b style={{ display: "block" }}>{o.title}</b>
                    <span className="mute small">
                      {o.checkedOutBy ? `Checked out by ${userName(state, o.checkedOutBy)}` : o.type !== "document" ? getClass(state, o.classId)?.name : cur && cur.files.length > 1 ? `${cur.files.length} files` : f ? f.name : ""}
                      {o.isTemplate ? " · Template" : ""}
                      {o.archived ? " · Archived" : ""}
                    </span>
                  </div>
                </div>
              </td>
              {columns.includes("class") && <td className="hide-sm mute">{getClass(state, o.classId)?.name}</td>}
              {columns.includes("customer") && <td className="hide-sm mute">{displayValue(state, "p_customer", o.props.p_customer)}</td>}
              {columns.includes("state") && <td><StateChip obj={o} /></td>}
              {columns.includes("modified") && <td className="hide-sm mute small">{ago(o.modifiedAt)} · v{cur ? cur.v : 1}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function useAsync(fn, deps) {
  const [st, set] = useState({ loading: true, value: null, error: null });
  useEffect(() => {
    let live = true;
    set((x) => ({ ...x, loading: true }));
    Promise.resolve().then(fn).then((value) => live && set({ loading: false, value, error: null }), (error) => live && set({ loading: false, value: null, error }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return st;
}
