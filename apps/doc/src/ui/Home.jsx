import React, { useEffect, useRef, useState } from "react";
import { Upload, Inbox, AlertTriangle, CheckCircle2, MessageSquare } from "lucide-react";
import { useApp, ObjTable, ago, fmtDate } from "./common.jsx";
import { userName, stateOf } from "../core/vault.js";

// A quiet moving picture for the top of the page: documents drifting on
// threads that tie them to customers and projects.
function ThreadCanvas() {
  const ref = useRef();
  useEffect(() => {
    const c = ref.current;
    const ctx = c.getContext("2d");
    let raf, t = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const nodes = Array.from({ length: 26 }, (_, i) => ({ x: Math.random(), y: Math.random(), r: i < 5 ? 5 : 2.5 + Math.random() * 2, hub: i < 5, ph: Math.random() * 6.28, sp: 0.2 + Math.random() * 0.5 }));
    const links = nodes.map((n, i) => (n.hub ? null : [i, Math.floor(Math.random() * 5)])).filter(Boolean);
    const draw = () => {
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w * dpr) { c.width = w * dpr; c.height = h * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      t += 0.004;
      const pos = nodes.map((n) => ({ x: (n.x + Math.sin(t * n.sp + n.ph) * 0.03) * w, y: (n.y + Math.cos(t * n.sp * 1.3 + n.ph) * 0.05) * h }));
      for (const [a, b] of links) {
        const g = ctx.createLinearGradient(pos[a].x, pos[a].y, pos[b].x, pos[b].y);
        g.addColorStop(0, "rgba(43,196,176,0.05)");
        g.addColorStop(1, "rgba(43,196,176,0.35)");
        ctx.strokeStyle = g;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pos[a].x, pos[a].y);
        ctx.quadraticCurveTo((pos[a].x + pos[b].x) / 2, Math.min(pos[a].y, pos[b].y) - 20, pos[b].x, pos[b].y);
        ctx.stroke();
      }
      nodes.forEach((n, i) => {
        const p = pos[i];
        if (n.hub) {
          ctx.fillStyle = "rgba(43,196,176,0.9)";
          ctx.beginPath(); ctx.arc(p.x, p.y, n.r, 0, 6.28); ctx.fill();
          ctx.strokeStyle = "rgba(43,196,176,0.25)";
          ctx.beginPath(); ctx.arc(p.x, p.y, n.r + 6 + Math.sin(t * 3 + i) * 2, 0, 6.28); ctx.stroke();
        } else {
          ctx.fillStyle = document.documentElement.dataset.theme === "light" ? "rgba(17,24,39,0.28)" : "rgba(232,237,242,0.55)";
          ctx.fillRect(p.x - n.r, p.y - n.r * 1.3, n.r * 2, n.r * 2.6);
        }
      });
      raf = requestAnimationFrame(draw);
    };
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { t = 1; draw(); cancelAnimationFrame(raf); } else draw();
    return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}

export default function Home() {
  const { state, user, open, go, newDocument, vault, say } = useApp();
  const [loading, setLoading] = useState(false);
  const canLoadSample = vault.mode === "server" && vault.loadSample && user.role === "admin" && Object.keys(state.objects).length === 0;
  const loadSample = async () => {
    setLoading(true);
    try {
      const n = await vault.loadSample();
      say(`Added ${n} example records.`);
    } catch (e) {
      say(e.message || "That didn't work.", true);
    } finally {
      setLoading(false);
    }
  };
  const [over, setOver] = useState(false);
  const objs = Object.values(state.objects).filter((o) => !o.deleted);
  const docs = objs.filter((o) => o.type === "document" && !o.isTemplate);
  const mine = state.assignments.filter((a) => !a.done && a.assignees.includes(user.id) && !(a.completedBy || []).includes(user.id));
  const inReview = docs.filter((o) => { const st = stateOf(state, o); return st && /review/i.test(st.name); });
  const today = new Date().toISOString().slice(0, 10);
  const in90 = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  const expiring = docs.filter((o) => o.props.p_expiry && o.props.p_expiry <= in90 && !o.archived).sort((a, b) => (a.props.p_expiry < b.props.p_expiry ? -1 : 1));
  const reviewDue = docs.filter((o) => o.props.p_review && o.props.p_review <= today);
  const recent = (state.recent[user.id] || []).map((id) => state.objects[id]).filter((o) => o && !o.deleted).slice(0, 6);
  const activity = [...state.audit].reverse().filter((a) => a.objectId && state.objects[a.objectId]).slice(0, 8);

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) newDocument({ files: [...e.dataTransfer.files] }); }}
    >
      <div className="hero">
        <ThreadCanvas />
        <div className="in">
          <h1>Good to see you, {user.name.split(" ")[0]}.</h1>
          <p className="sub" style={{ marginBottom: 16 }}>
            Every document here is found by what it is, like its customer, project or state, not by which folder someone saved it in.
          </p>
          <div className="row wrap">
            <button className="btn p" onClick={() => newDocument({})}><Upload size={15} /> Add documents</button>
            <button className="btn" onClick={() => go("ask")}><MessageSquare size={15} /> Ask your documents</button>
          </div>
          {vault.mode === "local" && <p className="small mute" style={{ marginTop: 14 }}>This is a demo vault with example documents from a made-up fabrication shop. Switch people from the top right to see approvals and permissions from their side.</p>}
        </div>
      </div>

      {over && <div className="banner teal" style={{ marginBottom: 16 }}><Upload size={16} /> Drop to add these files.</div>}

      {(() => {
        const st = vault.session && vault.session.storage;
        if (!st || !st.limit || st.used < st.limit * 0.8) return null;
        const pct = Math.min(100, Math.round((st.used / st.limit) * 100));
        const gb = Math.round(st.limit / 1024 ** 3);
        return (
          <div className="banner" style={{ marginBottom: 16 }}>
            {pct >= 100
              ? `Your company has used all ${gb} GB of storage on its plan, so new files can't be added. Ask your admin to move to a bigger plan.`
              : `Your company has used ${pct}% of the ${gb} GB of storage on its plan.`}
          </div>
        );
      })()}

      {canLoadSample && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Want something to show?</h3>
          <p className="small mute">
            This adds example documents, customers, projects and suppliers from a made-up fabrication shop, with four example people and the standard classes and workflows.
            It only works while the vault is empty, and the example people can't sign in.
          </p>
          <button className="btn" onClick={loadSample} disabled={loading}>{loading ? "Adding sample documents..." : "Load sample documents"}</button>
        </div>
      )}

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card"><div className="mute small">Documents</div><div className="stat">{docs.length}</div></div>
        <div className="card" style={{ cursor: "pointer" }} onClick={() => go("work", "assigned")}><div className="mute small">Waiting on you</div><div className="stat" style={{ color: mine.length ? "var(--teal)" : undefined }}>{mine.length}</div></div>
        <div className="card" style={{ cursor: "pointer" }} onClick={() => go("view", "v_state")}><div className="mute small">In review</div><div className="stat">{inReview.length}</div></div>
        <div className="card" style={{ cursor: "pointer" }} onClick={() => go("view", "v_expiring")}><div className="mute small">Expiring in 90 days</div><div className="stat" style={{ color: expiring.length ? "var(--amber)" : undefined }}>{expiring.length}</div></div>
      </div>

      <div className="grid g2">
        <div className="card">
          <h2><Inbox size={16} style={{ verticalAlign: -3 }} /> Waiting on you</h2>
          {mine.length === 0 && <div className="mute">Nothing is waiting on you.</div>}
          {mine.slice(0, 6).map((a) => (
            <div key={a.id} className="row between" style={{ padding: "8px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(a.objectId)}>
              <div style={{ minWidth: 0 }}>
                <div>{a.title}</div>
                <div className="mute small">From {userName(state, a.createdBy)}, {ago(a.createdAt)}{a.due ? `, due ${fmtDate(a.due)}` : ""}</div>
              </div>
              <span className={"chip " + (a.kind === "approve" ? "amber" : "teal")}>{a.kind === "approve" ? "Approve" : a.kind === "ack" ? "Read" : "Task"}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <h2><AlertTriangle size={16} style={{ verticalAlign: -3 }} /> Coming up</h2>
          {expiring.length === 0 && reviewDue.length === 0 && <div className="mute">No expiries or reviews coming up.</div>}
          {expiring.slice(0, 4).map((o) => (
            <div key={o.id} className="row between" style={{ padding: "8px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(o.id)}>
              <span>{o.title}</span>
              <span className={"chip " + (o.props.p_expiry < today ? "red" : "amber")}>{o.props.p_expiry < today ? "Expired" : "Expires"} {fmtDate(o.props.p_expiry)}</span>
            </div>
          ))}
          {reviewDue.slice(0, 3).map((o) => (
            <div key={o.id} className="row between" style={{ padding: "8px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(o.id)}>
              <span>{o.title}</span>
              <span className="chip red">Review was due {fmtDate(o.props.p_review)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card tight">
          <h2 style={{ padding: "14px 16px 0" }}>Recently opened</h2>
          <ObjTable items={recent} onOpen={open} columns={["state", "modified"]} empty="Documents you open show up here." />
        </div>
        <div className="card">
          <h2><CheckCircle2 size={16} style={{ verticalAlign: -3 }} /> Latest changes</h2>
          {activity.map((a) => (
            <div key={a.id} style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(a.objectId)}>
              <div className="small"><b style={{ fontWeight: 500 }}>{userName(state, a.by)}</b> {describe(a)} <span style={{ color: "var(--ink)" }}>{a.title}</span></div>
              <div className="mute small">{ago(a.at)}{a.detail && a.action !== "created" ? ` · ${a.detail}` : ""}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function describe(a) {
  return ({
    created: "added", "metadata-changed": "changed details of", "checked-out": "checked out", "checked-in": "saved a new version of",
    "check-out-undone": "undid check-out of", "check-out-forced-undo": "released check-out of", "state-changed": "moved", signed: "signed",
    commented: "commented on", "permissions-changed": "changed access to", deleted: "deleted", restored: "restored", destroyed: "permanently deleted",
    "share-link-created": "shared a link to", "share-link-revoked": "turned off a link to", acknowledged: "acknowledged", assigned: "assigned",
    "assignment-done": "completed a task on", "rolled-back": "restored an older version of", "files-added": "added files to", archived: "archived",
    "retention-review": "flagged for retention review", "duplicate-detected": "added a duplicate of", "workflow-set": "set the workflow of",
    "legal-hold-on": "put a legal hold on", "template-on": "made a template from", "template-off": "stopped using as a template", "legal-hold-off": "lifted the legal hold on",
    released: "released", revised: "started a new revision of", "approver-added": "added an approver to", "file-removed": "removed a file from",
    "file-related": "tied a file to an ECO on", "eco-linked": "linked an ECO to", "eco-unlinked": "unlinked an ECO from",
  })[a.action] || a.action.replace(/-/g, " ");
}
