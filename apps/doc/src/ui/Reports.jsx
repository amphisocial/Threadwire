import React, { useMemo } from "react";
import { useApp, fmtDate } from "./common.jsx";
import { getClass, stateOf, retentionDue, userName, templateAdded, ecoRevisions } from "../core/vault.js";

function Bars({ rows, onPick }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div>
      {rows.map((r) => (
        <div key={r.k} style={{ marginBottom: 8, cursor: onPick ? "pointer" : "default" }} onClick={() => onPick && onPick(r)}>
          <div className="row between small"><span>{r.label}</span><span className="mute">{r.n}</span></div>
          <div className="bar"><i style={{ width: (r.n / max) * 100 + "%", background: r.color || "var(--teal)" }} /></div>
        </div>
      ))}
      {rows.length === 0 && <div className="mute small">Nothing to show.</div>}
    </div>
  );
}

const REV_CLASSES = ["c_custdrawing", "c_custbom"];
const one = (v) => (Array.isArray(v) ? v[0] : v);

// For shops that build to customers' drawings: what each part is built to
// now, what still waits to be released, and which revision went to whom.
function CustomerRevisions() {
  const { state, open } = useApp();
  const live = (o) => !o.deleted && !o.isTemplate;
  const name = (id) => (id && state.objects[id] ? state.objects[id].title : "");
  const products = Object.values(state.objects).filter((o) => o.type === "product" && live(o)).sort((a, b) => a.title.localeCompare(b.title));
  const revDocs = Object.values(state.objects).filter((o) => live(o) && REV_CLASSES.includes(o.classId));
  const released = (pid, cls) => revDocs.filter((o) => one(o.props.p_product) === pid && o.classId === cls && o.workflow && o.workflow.state === "released").sort((a, b) => (a.modifiedAt < b.modifiedAt ? 1 : -1))[0];
  const waiting = revDocs.filter((o) => o.workflow && o.workflow.state === "received");
  const shipments = Object.values(state.objects).filter((o) => o.type === "shipment" && live(o)).sort((a, b) => ((a.props.p_shipdate || "") < (b.props.p_shipdate || "") ? 1 : -1));
  // The customer ECO numbers that came with one revision of a drawing.
  const ecoFor = (doc, rev) => {
    if (!doc || !rev) return "";
    const row = ecoRevisions(state, doc).find((r) => r.revision === rev);
    return row ? row.ecos.map((id) => state.objects[id]?.props.p_econumber || state.objects[id]?.title || "").filter(Boolean).join(", ") : "";
  };
  const hasEcos = templateAdded(state, "customer_ecos");
  const Line = ({ o, left, right }) => (
    <div className="row between small" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer", gap: 10 }} onClick={() => open(o.id)}>
      <span>{left}</span><span className="mute" style={{ textAlign: "right" }}>{right}</span>
    </div>
  );
  return (
    <>
      <h2 style={{ marginTop: 26 }}>Customer parts and revisions</h2>
      <div className="grid g2">
        <div className="card">
          <h2>Built to now</h2>
          {products.length === 0 && <div className="mute small">No products yet. Add one from New, then link its drawing and BOM to it.</div>}
          {products.map((p) => {
            const d = released(p.id, "c_custdrawing");
            const b = released(p.id, "c_custbom");
            return <Line key={p.id} o={p} left={<>{p.title}<span className="mute"> · {name(one(p.props.p_customer))}</span></>} right={d || b ? `Drawing rev ${d ? d.props.p_revision || "?" : "none"}${d && ecoFor(d, d.props.p_revision) ? ` (${ecoFor(d, d.props.p_revision)})` : ""} · BOM rev ${b ? b.props.p_revision || "?" : "none"}` : "Nothing released yet"} />;
          })}
        </div>
        <div className="card">
          <h2>Waiting to be released</h2>
          {waiting.length === 0 && <div className="mute small">Every customer revision received has been released or set aside.</div>}
          {waiting.map((o) => <Line key={o.id} o={o} left={o.title} right={`${name(one(o.props.p_product))} rev ${o.props.p_revision || "?"} · since ${fmtDate(o.modifiedAt)}`} />)}
        </div>
        <div className="card" style={{ gridColumn: "1 / -1" }}>
          <h2>Shipped, and at which revision</h2>
          {shipments.length === 0 && <div className="mute small">No shipments recorded yet.</div>}
          {shipments.length > 0 && (
            <table className="list">
              <thead><tr><th>Ship date</th><th>Customer</th><th>Product</th><th>Revision built</th>{hasEcos && <th className="hide-sm">Customer ECO</th>}<th>Qty</th><th className="hide-sm">Order</th></tr></thead>
              <tbody>
                {shipments.slice(0, 200).map((o) => {
                  const pid = one(o.props.p_product);
                  const d = released(pid, "c_custdrawing");
                  const old = d && d.props.p_revision && o.props.p_revbuilt && d.props.p_revision !== o.props.p_revbuilt;
                  return (
                    <tr key={o.id} className="click" onClick={() => open(o.id)}>
                      <td className="small">{fmtDate(o.props.p_shipdate)}</td>
                      <td className="small">{name(one(o.props.p_customer))}</td>
                      <td>{name(pid)}</td>
                      <td>{o.props.p_revbuilt || "?"}{old && <span className="chip amber" style={{ marginLeft: 6 }} title="The drawing released for build now has another revision">Now rev {d.props.p_revision}</span>}</td>
                      {hasEcos && <td className="hide-sm small">{ecoFor(d, o.props.p_revbuilt)}</td>}
                      <td className="small">{o.props.p_qty ?? ""}</td>
                      <td className="hide-sm small mute">{o.props.p_order || ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

export default function Reports() {
  const { state, open, go } = useApp();
  const today = new Date().toISOString().slice(0, 10);
  const docs = useMemo(() => Object.values(state.objects).filter((o) => o.type === "document" && !o.deleted && !o.isTemplate), [state]);

  const byClass = useMemo(() => {
    const m = new Map();
    for (const o of docs) m.set(o.classId, (m.get(o.classId) || 0) + 1);
    return [...m.entries()].map(([k, n]) => ({ k, n, label: getClass(state, k)?.name || k })).sort((a, b) => b.n - a.n);
  }, [docs, state]);
  const byState = useMemo(() => {
    const m = new Map();
    for (const o of docs) { const st = stateOf(state, o); const k = st ? st.name : "No workflow"; const e = m.get(k) || { k, n: 0, label: k, color: st ? st.color : "#556070" }; e.n++; m.set(k, e); }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [docs, state]);

  const overdue = state.assignments.filter((a) => !a.done && a.due && a.due < today);
  const openAssign = state.assignments.filter((a) => !a.done);
  const slowest = openAssign.map((a) => ({ a, days: Math.floor((Date.now() - new Date(a.createdAt).getTime()) / 864e5) })).sort((x, y) => y.days - x.days).slice(0, 6);
  const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const expiring = docs.filter((o) => o.props.p_expiry && o.props.p_expiry <= in90).sort((a, b) => (a.props.p_expiry < b.props.p_expiry ? -1 : 1));
  const reviewDue = docs.filter((o) => o.props.p_review && o.props.p_review <= today);
  const retention = docs.map((o) => ({ o, due: retentionDue(state, o) })).filter((x) => x.due && x.due <= today);
  const checkedOut = docs.filter((o) => o.checkedOutBy);
  const unsigned = docs.filter((o) => { const st = stateOf(state, o); return st && /approved|effective|active/i.test(st.name) && !o.versions.some((v) => v.signature); });

  const Row = ({ o, right }) => (
    <div className="row between small" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(o.id)}>
      <span>{o.title}</span><span className="mute">{right}</span>
    </div>
  );

  return (
    <div>
      <h1>Reports</h1>
      <p className="sub">Where documents stand across the company. Click any line to open it.</p>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card"><div className="mute small">Documents</div><div className="stat">{docs.length}</div></div>
        <div className="card"><div className="mute small">Open assignments</div><div className="stat">{openAssign.length}</div></div>
        <div className="card"><div className="mute small">Overdue assignments</div><div className="stat" style={{ color: overdue.length ? "var(--red)" : undefined }}>{overdue.length}</div></div>
        <div className="card"><div className="mute small">Checked out</div><div className="stat">{checkedOut.length}</div></div>
      </div>
      <div className="grid g2">
        <div className="card"><h2>By class</h2><Bars rows={byClass} onPick={() => go("view", "v_class")} /></div>
        <div className="card"><h2>By workflow state</h2><Bars rows={byState} onPick={() => go("view", "v_state")} /></div>
        <div className="card">
          <h2>Expiring in the next 90 days</h2>
          {expiring.length === 0 && <div className="mute small">Nothing expires soon.</div>}
          {expiring.map((o) => <Row key={o.id} o={o} right={(o.props.p_expiry < today ? "Expired " : "") + fmtDate(o.props.p_expiry)} />)}
        </div>
        <div className="card">
          <h2>Waiting longest</h2>
          {slowest.length === 0 && <div className="mute small">No open assignments.</div>}
          {slowest.map(({ a, days }) => (
            <div key={a.id} className="row between small" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(a.objectId)}>
              <span>{a.title}</span><span className="mute">{a.assignees.map((x) => userName(state, x).split(" ")[0]).join(", ")} · {days} days</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h2>Procedures due for review</h2>
          {reviewDue.length === 0 && <div className="mute small">None are due.</div>}
          {reviewDue.map((o) => <Row key={o.id} o={o} right={"Was due " + fmtDate(o.props.p_review)} />)}
        </div>
        <div className="card">
          <h2>Retention period ended</h2>
          {retention.length === 0 && <div className="mute small">No documents have reached the end of their retention period.</div>}
          {retention.map(({ o, due }) => <Row key={o.id} o={o} right={fmtDate(due)} />)}
        </div>
        {unsigned.length > 0 && (
          <div className="card">
            <h2>Approved without a signature</h2>
            {unsigned.map((o) => <Row key={o.id} o={o} right={stateOf(state, o).name} />)}
          </div>
        )}
      </div>
      {(templateAdded(state, "customer_revisions") || Object.values(state.objects).some((o) => o.type === "product" || o.type === "shipment")) && <CustomerRevisions />}
    </div>
  );
}
