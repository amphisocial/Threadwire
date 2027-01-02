import React, { useEffect, useMemo, useState } from "react";
import {
  X, Star, Lock, Unlock, Download, Trash2, Upload, Sparkles, Link2, ShieldCheck, History, GitCompare, RotateCcw, MessageSquare,
  CheckCircle2, PenLine, UserPlus, Copy, FileText, Paperclip,
} from "lucide-react";
import { useApp, Modal, PropInput, PropValue, StateChip, FileBadge, fmtDate, ago, size, useAsync, askBox } from "./common.jsx";
import {
  getClass, getWorkflow, getType, userName, stateOf, canEdit, isAdmin, isApprover, effectiveAcl, currentVersion, retentionDue, displayValue,
  ecoPropOf, ecosOf, ecoRevisions, ecoUsedBy, canChangeLinks,
} from "../core/vault.js";
import { relationships } from "../core/search.js";
import { diffLines, diffStats } from "../core/diff.js";
import { bomDiff } from "../core/bom.js";
import { summarize, keyInfo, suggestMetadata } from "../core/ai.js";
import { readFile } from "../core/extract.js";
import { describe } from "./Home.jsx";
import Controlled from "./Controlled.jsx";

const TABS = [
  ["preview", "Preview"],
  ["details", "Details"],
  ["workflow", "Workflow"],
  ["versions", "Versions"],
  ["related", "Related"],
  ["comments", "Comments"],
  ["ai", "AI summary"],
  ["access", "Access and sharing"],
  ["history", "History"],
];

export default function ObjectPanel(props) {
  const { state } = useApp();
  const o = state.objects[props.id];
  // Numbered documents with lettered revisions have their own panel.
  if (o && o.revs && o.revs.length) return <Controlled {...props} />;
  return <PlainPanel {...props} />;
}

function PlainPanel({ id, onClose, initialTab }) {
  const { state, user, run, vault, open } = useApp();
  const obj = state.objects[id];
  const type = getType(state, obj.type);
  const [tab, setTab] = useState(initialTab || (type.hasFiles ? "preview" : "related"));
  const [checkIn, setCheckIn] = useState(false);
  useEffect(() => { setTab(getType(state, state.objects[id].type).hasFiles ? "preview" : "related"); }, [id]); // eslint-disable-line
  useEffect(() => {
    const k = (e) => e.key === "Escape" && !document.querySelector(".modal") && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const cls = getClass(state, obj.classId);
  const cur = currentVersion(obj);
  const editable = canEdit(state, user, obj);
  const fav = (obj.favoritesBy || []).includes(user.id);
  const mineOut = obj.checkedOutBy === user.id;
  const tabs = TABS.filter(([k]) => type.hasFiles || !["preview", "versions", "ai"].includes(k));
  const openTasks = state.assignments.filter((a) => a.objectId === obj.id && !a.done).length;

  return (
    <>
      <div className="modal-bg" style={{ background: "var(--scrim)", zIndex: 39 }} onMouseDown={onClose} />
      <section className="panel" aria-label={obj.title}>
        <div className="panel-head">
          <FileBadge name={cur.files[0] && cur.files[0].name} type={obj.type} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, wordBreak: "break-word" }}>{obj.title}</h2>
            <div className="row wrap small mute" style={{ gap: 8, marginTop: 4 }}>
              <span>{cls?.name}</span>
              <StateChip obj={obj} />
              <span>Version {cur.v}</span>
              {obj.checkedOutBy && <span className="chip amber"><Lock size={11} /> Checked out by {mineOut ? "you" : userName(state, obj.checkedOutBy)}</span>}
              {obj.retention && obj.retention.hold && <span className="chip red">Legal hold</span>}
              {obj.archived && <span className="chip amber">Archived</span>}
              {obj.deleted && <span className="chip red">Deleted</span>}
              {obj.isTemplate && <span className="chip teal">Template</span>}
              {obj.portal && <span className="chip teal">In customer portal</span>}
              {ecosOf(state, obj).map((eid) => state.objects[eid] && <button key={eid} className="chip" style={{ cursor: "pointer" }} onClick={() => open(eid)} title="Open this customer ECO">{state.objects[eid].props.p_econumber || state.objects[eid].title}</button>)}
              {obj.type === "eco" && <span className="chip">Used by {ecoUsedBy(state, obj.id).length}</span>}
              {(state.users.find((u) => u.id === obj.createdBy) || {}).role === "portal" && <span className="chip">Sent by customer</span>}
            </div>
          </div>
          <button className="iconbtn" onClick={() => run("favorite", { id })} aria-label={fav ? "Remove from favorites" : "Add to favorites"}><Star size={18} fill={fav ? "var(--amber)" : "none"} color={fav ? "var(--amber)" : undefined} /></button>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {!obj.deleted && type.hasFiles && (
          <div className="row wrap" style={{ padding: "10px 20px", borderBottom: "1px solid var(--line)", gap: 8 }}>
            {!obj.checkedOutBy && editable && <button className="btn sm" onClick={() => run("checkOut", { id }, "Checked out to you. Nobody else can change it until you check it in.")}><Lock size={13} /> Check out to edit</button>}
            {mineOut && <button className="btn p sm" onClick={() => setCheckIn(true)}><Upload size={13} /> Check in</button>}
            {obj.checkedOutBy && (mineOut || isAdmin(user)) && <button className="btn g sm" onClick={() => run("undoCheckOut", { id }, "Check-out undone.")}><Unlock size={13} /> Undo check-out</button>}
            {cur.files.map((f) => <DownloadButton key={f.sha} obj={obj} file={f} />)}
            {!editable && !obj.checkedOutBy && stateOf(state, obj)?.locked && <span className="small mute">Locked while {stateOf(state, obj).name.toLowerCase()}.</span>}
          </div>
        )}
        <div className="tabs">
          {tabs.map(([k, l]) => (
            <button key={k} className={"tab" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>
              {l}{k === "comments" && obj.comments.length ? ` (${obj.comments.length})` : ""}{k === "workflow" && openTasks ? ` (${openTasks})` : ""}
            </button>
          ))}
        </div>
        <div className="panel-body">
          {tab === "preview" && <Preview obj={obj} />}
          {tab === "details" && <Details obj={obj} />}
          {tab === "workflow" && <Workflow obj={obj} />}
          {tab === "versions" && <Versions obj={obj} />}
          {tab === "related" && <Related obj={obj} />}
          {tab === "comments" && <Comments obj={obj} />}
          {tab === "ai" && <AiTab obj={obj} />}
          {tab === "access" && <Access obj={obj} onClose={onClose} />}
          {tab === "history" && <AuditTrail obj={obj} />}
        </div>
      </section>
      {checkIn && <CheckIn obj={obj} onClose={() => setCheckIn(false)} />}
    </>
  );
}

ObjectPanel.Missing = function Missing({ onClose }) {
  return (
    <Modal title="Not available" onClose={onClose}>
      <p>That document doesn't exist, or you don't have access to it.</p>
    </Modal>
  );
};

export function DownloadButton({ obj, file, label }) {
  const { vault, say } = useApp();
  const go = async () => {
    try {
      const url = await vault.blobUrl(obj.id, file.sha);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) { say(e.message, true); }
  };
  return <button className="btn g sm" onClick={go} title={`Download ${file.name}`}><Download size={13} /> {label || file.name}</button>;
}

// ---------------------------------------------------------------------------
function Preview({ obj }) {
  const { vault, state } = useApp();
  const cur = currentVersion(obj);
  const [i, setI] = useState(0);
  const f = cur.files[i];
  const kind = !f ? "none" : /^image\//.test(f.mime) ? "image" : f.mime === "application/pdf" ? "pdf" : "text";
  const url = useAsync(() => (f && kind !== "text" ? vault.blobUrl(obj.id, f.sha) : null), [f && f.sha]);
  const st = stateOf(state, obj);
  if (!f) return <div className="empty">This document has no file yet.</div>;
  return (
    <div>
      {cur.files.length > 1 && (
        <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
          {cur.files.map((x, j) => <button key={x.sha + j} className={"btn sm" + (j === i ? " p" : "")} onClick={() => setI(j)}><Paperclip size={12} /> {x.name}</button>)}
        </div>
      )}
      {st && st.requireAck && <AckBanner obj={obj} />}
      <div className="preview">
        {kind === "image" && url.value && <img src={url.value} alt={f.name} />}
        {kind === "pdf" && url.value && <iframe title={f.name} src={url.value} />}
        {kind === "pdf" && !url.value && !url.loading && <pre>{f.text || "This PDF has no text that could be read."}</pre>}
        {kind === "text" && <pre>{f.text || "This file type can't be shown here. Download it to open it."}</pre>}
        {url.error && <pre>{url.error.message}</pre>}
      </div>
      <div className="small mute" style={{ marginTop: 8 }}>{f.name} · {size(f.size)} · saved {fmtDate(cur.at, true)} by {userName(state, cur.by)}</div>
    </div>
  );
}

function AckBanner({ obj }) {
  const { user, run } = useApp();
  const v = currentVersion(obj).v;
  const done = obj.acks.some((k) => k.by === user.id && k.v === v);
  return (
    <div className={"banner" + (done ? "" : " teal")} style={{ marginBottom: 10 }}>
      <CheckCircle2 size={16} />
      {done ? <span>You confirmed you've read version {v}.</span> : (
        <>
          <span style={{ flex: 1 }}>This procedure is in effect. Read it, then confirm.</span>
          <button className="btn p sm" onClick={() => run("acknowledge", { id: obj.id }, "Thanks, that's recorded.")}>I've read and understood it</button>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Details({ obj }) {
  const { state, user, run } = useApp();
  const cls = getClass(state, obj.classId);
  const editable = canEdit(state, user, obj) && (!obj.checkedOutBy || obj.checkedOutBy === user.id);
  const [edit, setEdit] = useState(false);
  const [title, setTitle] = useState(obj.title);
  const [classId, setClassId] = useState(obj.classId);
  const [props, setProps] = useState(obj.props);
  const [sugg, setSugg] = useState(null);
  useEffect(() => { setTitle(obj.title); setClassId(obj.classId); setProps(obj.props); setEdit(false); setSugg(null); }, [obj.id, obj.versions.length]); // eslint-disable-line
  const ecls = getClass(state, classId);
  const save = async () => {
    const clear = {};
    for (const k of Object.keys(obj.props)) if (!(k in props) || props[k] === "" || props[k] == null) clear[k] = null;
    await run("updateMetadata", { id: obj.id, title, classId, props: { ...clear, ...props } }, "Saved as a new version.");
    setEdit(false);
  };
  const suggest = () => {
    const cur = currentVersion(obj);
    const text = cur.files.map((f) => f.text).join("\n");
    setSugg(suggestMetadata(state, { text, filename: cur.files[0]?.name || obj.title }));
  };
  const applySugg = () => {
    setEdit(true);
    if (sugg.classId && getClass(state, sugg.classId)?.type === obj.type) setClassId(sugg.classId);
    setProps((p) => { const n = { ...p }; for (const [k, v] of Object.entries(sugg.props)) if (n[k] === undefined || n[k] === "" || (Array.isArray(n[k]) && !n[k].length)) n[k] = v; return n; });
  };
  const due = retentionDue(state, obj);

  return (
    <div>
      {ecoPropOf(state, obj) && !obj.revs && <EcoCard obj={obj} />}
      <div className="row between" style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0 }}>Details</h3>
        <div className="row">
          {obj.type === "document" && state.settings.aiSuggestions && editable && <button className="btn sm" onClick={suggest}><Sparkles size={13} /> Suggest details</button>}
          {editable && !edit && <button className="btn sm" onClick={() => setEdit(true)}><PenLine size={13} /> Edit</button>}
        </div>
      </div>
      {sugg && (
        <div className="ai" style={{ marginBottom: 14 }}>
          <div className="row between"><b>Suggested from the file's text</b><span className="small mute">{Math.round(sugg.confidence * 100)}% sure of the class</span></div>
          <div className="small" style={{ margin: "8px 0" }}>
            Class: <b>{getClass(state, sugg.classId)?.name}</b>
            {Object.entries(sugg.props).map(([k, v]) => <span key={k} title={sugg.why[k] || ""}> · {state.props.find((p) => p.id === k)?.name}: <b>{displayValue(state, k, v)}</b></span>)}
          </div>
          <div className="why small mute">Hover a value to see where it came from. Nothing changes until you save.</div>
          <div className="row" style={{ marginTop: 8 }}><button className="btn p sm" onClick={applySugg}>Use these</button><button className="btn g sm" onClick={() => setSugg(null)}>Dismiss</button></div>
        </div>
      )}
      {!edit ? (
        <div className="kv">
          <label>Name</label><span>{obj.title}</span>
          <label>Class</label><span>{cls?.name}</span>
          {cls?.props.map((pid) => <React.Fragment key={pid}><label>{state.props.find((p) => p.id === pid)?.name}</label><PropValue propId={pid} value={obj.props[pid]} /></React.Fragment>)}
          <label>Created</label><span>{fmtDate(obj.createdAt, true)} by {userName(state, obj.createdBy)}</span>
          <label>Last changed</label><span>{fmtDate(obj.modifiedAt, true)} by {userName(state, obj.modifiedBy)}</span>
          {cls?.retention && <><label>Keep until</label><span>{due || "Not set"} <span className="mute small">({cls.retention.years} years, then {cls.retention.action === "archive" ? "archive" : "review"})</span></span></>}
        </div>
      ) : (
        <div>
          <div className="kv">
            <label>Name</label><input value={title} onChange={(e) => setTitle(e.target.value)} />
            <label>Class</label>
            <select value={classId} onChange={(e) => setClassId(e.target.value)}>
              {state.classes.filter((c) => c.type === obj.type && !!c.controlled === !!obj.revs).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {ecls?.props.map((pid) => (
              <React.Fragment key={pid}>
                <label>{state.props.find((p) => p.id === pid)?.name}{ecls.required.includes(pid) ? " *" : ""}</label>
                {obj.revs && (pid === "p_docnumber" || pid === "p_revision")
                  ? <span className="mute">{obj.props[pid]} <span className="small">(set by the system)</span></span>
                  : <PropInput propId={pid} value={props[pid]} scope={props} onChange={(v) => setProps((p) => ({ ...p, [pid]: v }))} />}
              </React.Fragment>
            ))}
          </div>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
            <button className="btn g" onClick={() => { setEdit(false); setProps(obj.props); setTitle(obj.title); setClassId(obj.classId); }}>Cancel</button>
            <button className="btn p" onClick={save}>Save</button>
          </div>
        </div>
      )}
      {!editable && <p className="small mute" style={{ marginTop: 14 }}>{obj.checkedOutBy && obj.checkedOutBy !== user.id ? `${userName(state, obj.checkedOutBy)} has this checked out.` : stateOf(state, obj)?.locked ? (obj.revs ? `Rev ${obj.revs[obj.revs.length - 1].letter} is ${stateOf(state, obj).name.toLowerCase()}, so its details are locked. Start a new revision to change them.` : `This is locked while it's ${stateOf(state, obj).name.toLowerCase()}. Move it back in its workflow to change it.`) : "You can read this document but not change it."}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The customer's engineering changes behind this drawing or BOM: which ECOs
// apply now, which came with each revision, and the ECO paperwork itself.
function EcoCard({ obj }) {
  const { state, user, run, open } = useApp();
  const [adding, setAdding] = useState(false);
  const linked = ecosOf(state, obj).map((id) => state.objects[id]).filter(Boolean);
  const byRev = ecoRevisions(state, obj);
  const may = canChangeLinks(state, user, obj) && (!obj.checkedOutBy || obj.checkedOutBy === user.id);
  const cs = [].concat(obj.props.p_customer || []);
  const others = Object.values(state.objects)
    .filter((o) => o.type === "eco" && !o.deleted && !linked.includes(o) && cs.length === 1 && [].concat(o.props.p_customer || []).join() === cs[0])
    .sort((a, b) => (b.props.p_ecodate || b.createdAt).localeCompare(a.props.p_ecodate || a.createdAt));
  const unlink = async (e) => {
    if (await askBox({ title: "Unlink this ECO?", message: `${e.title} will no longer be listed on ${obj.title}. The ECO itself stays in the vault.`, ok: "Unlink" })) run("linkEco", { id: obj.id, eco: e.id, on: false }, "Unlinked.");
  };
  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="row between">
        <h3 style={{ margin: 0 }}>Customer ECOs</h3>
        {may && cs.length === 1 && <button className="btn sm" onClick={() => setAdding(true)}><FileText size={13} /> Record a new ECO</button>}
      </div>
      {linked.length === 0 && <p className="small mute" style={{ margin: "8px 0 0" }}>No customer ECO is linked to this {obj.props.p_revision ? `revision (${obj.props.p_revision})` : "record"} yet.</p>}
      {linked.map((e) => {
        const ev = currentVersion(e);
        return (
          <div key={e.id} style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
            <div className="row between wrap" style={{ gap: 8 }}>
              <span style={{ cursor: "pointer" }} onClick={() => open(e.id)}><b>{e.props.p_econumber || "ECO"}</b> {e.title.replace(e.props.p_econumber || "", "").trim()}</span>
              <span className="small mute">{e.props.p_ecodate ? fmtDate(e.props.p_ecodate) : ""}</span>
            </div>
            <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
              {ev.files.map((f) => <DownloadButton key={f.sha} obj={e} file={f} />)}
              {ev.files.length === 0 && <span className="small mute">No ECO document attached.</span>}
              {may && <button className="btn g sm" onClick={() => unlink(e)}>Unlink</button>}
            </div>
          </div>
        );
      })}
      {may && others.length > 0 && (
        <select value="" onChange={(e) => e.target.value && run("linkEco", { id: obj.id, eco: e.target.value }, "ECO linked.")} style={{ marginTop: 10, width: "auto", minWidth: 220 }}>
          <option value="">Link an ECO this customer already sent…</option>
          {others.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
        </select>
      )}
      {cs.length !== 1 && <p className="small mute" style={{ margin: "8px 0 0" }}>Keep exactly one customer on this record to link that customer's ECOs.</p>}
      {byRev.length > 1 && (
        <div className="small" style={{ marginTop: 12 }}>
          <div className="mute" style={{ marginBottom: 4 }}>By revision</div>
          {byRev.map((r) => <div key={r.revision || "-"}>{r.revision ? `Revision ${r.revision}` : "No revision"}: {r.ecos.map((id) => state.objects[id]?.props.p_econumber || state.objects[id]?.title || "(removed)").join(", ")}</div>)}
        </div>
      )}
      {adding && <NewEco obj={obj} onClose={() => setAdding(false)} />}
    </div>
  );
}

export function NewEco({ obj, onClose, onCreated }) {
  const { state, vault, run, say } = useApp();
  const cls = state.classes.find((c) => c.type === "eco");
  const [number, setNumber] = useState("");
  const [what, setWhat] = useState("");
  const [date, setDate] = useState("");
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const up = [];
      for (const file of files) {
        const f = await readFile(file);
        await vault.putFile(f);
        up.push({ name: f.name, size: f.size, mime: f.mime, sha: f.sha, text: f.text });
      }
      const num = number.trim();
      const r = await run("createObject", { type: "eco", classId: cls.id, title: `${num} ${what.trim()}`.trim(), files: up, props: { p_customer: [].concat(obj.props.p_customer || []), p_econumber: num, p_ecodate: date || undefined } });
      if (onCreated) await onCreated(r.id);
      else await run("linkEco", { id: obj.id, eco: r.id });
      say(`${num} recorded and linked to ${obj.title}.`);
      onClose();
    } catch (e) { setBusy(false); }
  };
  if (!cls) return null;
  return (
    <Modal title="Record a customer ECO" onClose={onClose}>
      <p style={{ marginTop: 0 }}>Keep the customer's ECO number and the ECO documents they sent, linked to {obj.title}.</p>
      <div className="kv">
        <label>ECO number *</label><input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="ECO-2311" autoFocus />
        <label>What changed</label><input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Add third gusset" />
        <label>ECO date</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <label className={"drop" + (files.length ? " on" : "")} style={{ display: "block", marginTop: 12 }}>
        <input type="file" multiple hidden onChange={(e) => setFiles([...e.target.files])} />
        <Paperclip size={20} /><div>{files.length ? files.map((f) => f.name).join(", ") : "Attach the customer's ECO documents"}</div>
      </label>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go} disabled={busy || !number.trim()}>{busy ? "Saving…" : "Save and link"}</button>
      </div>
    </Modal>
  );
}

function Workflow({ obj }) {
  const { state, user, run } = useApp();
  const wf = obj.workflow && getWorkflow(state, obj.workflow.id);
  const st = stateOf(state, obj);
  const [step, setStep] = useState(null);
  const [assign, setAssign] = useState(false);
  const tasks = state.assignments.filter((a) => a.objectId === obj.id);
  const canSet = canEdit(state, user, obj) || isAdmin(user);

  return (
    <div>
      {!wf && (
        <div className="card" style={{ marginBottom: 14 }}>
          <p style={{ marginTop: 0 }}>This document isn't in a workflow.</p>
          {canSet && (
            <select defaultValue="" onChange={(e) => e.target.value && run("setWorkflow", { id: obj.id, workflow: e.target.value }, "Workflow started.")}>
              <option value="">Start a workflow…</option>
              {state.workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
        </div>
      )}
      {wf && (
        <>
          <div className="row wrap" style={{ gap: 6, marginBottom: 14 }}>
            {wf.states.map((s) => (
              <span key={s.id} className="chip" style={s.id === st.id ? { borderColor: s.color, color: "var(--ink)", background: "var(--hover)" } : { opacity: 0.55 }}>
                <i style={{ background: s.color }} />{s.name}{s.locked ? " (locked)" : ""}
              </span>
            ))}
          </div>
          <h3>{wf.name}: what can happen next</h3>
          <div className="row wrap" style={{ marginBottom: 18 }}>
            {wf.transitions.filter((t) => t.from === st.id).map((t) => {
              const allowed = !(t.adminOnly && !isAdmin(user)) && !(t.approverOnly && !isApprover(state, user));
              return (
                <button key={t.id} className={"btn" + (t.signature ? " p" : "")} disabled={!allowed || !!obj.checkedOutBy || obj.deleted} title={!allowed ? (t.adminOnly ? "Only an admin can do this." : "Only approvers can do this.") : ""} onClick={() => setStep(t)}>
                  {t.signature ? <PenLine size={14} /> : null} {t.name}
                </button>
              );
            })}
            {wf.transitions.filter((t) => t.from === st.id).length === 0 && <span className="mute">Nothing more happens from {st.name.toLowerCase()}.</span>}
          </div>
          {obj.checkedOutBy && <p className="small mute" style={{ marginTop: -10 }}>Check it in before moving it on.</p>}
        </>
      )}

      <div className="row between" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Assignments</h3>
        <button className="btn sm" onClick={() => setAssign(true)}><UserPlus size={13} /> Assign to someone</button>
      </div>
      {tasks.length === 0 && <p className="mute small">No assignments.</p>}
      {tasks.map((a) => {
        const mine = a.assignees.includes(user.id) && !a.done && !(a.completedBy || []).includes(user.id);
        return (
          <div key={a.id} className="card" style={{ padding: 12, marginBottom: 8 }}>
            <div className="row between">
              <b style={{ fontWeight: 500 }}>{a.title}</b>
              <span className={"chip " + (a.done ? "" : "amber")}>{a.done ? (a.outcome || "Done") : "Open"}</span>
            </div>
            <div className="small mute" style={{ marginTop: 4 }}>
              For {a.assignees.map((x) => userName(state, x)).join(", ")} · from {userName(state, a.createdBy)} {ago(a.createdAt)}{a.due ? ` · due ${fmtDate(a.due)}` : ""}
              {a.kind === "ack" && ` · ${(a.completedBy || []).length} of ${a.assignees.length} confirmed`}
            </div>
            {mine && a.kind === "task" && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => run("completeAssignment", { id: a.id, outcome: "done" }, "Marked done.")}><CheckCircle2 size={13} /> Mark done</button>}
            {mine && a.kind === "approve" && <div className="small" style={{ marginTop: 8, color: "var(--teal)" }}>Use the approve or reject step above.</div>}
            {mine && a.kind === "ack" && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => run("acknowledge", { id: obj.id }, "Thanks, that's recorded.")}><CheckCircle2 size={13} /> I've read and understood it</button>}
          </div>
        );
      })}

      {wf && (
        <>
          <h3 style={{ marginTop: 18 }}>Workflow history</h3>
          <div className="timeline">
            {[...obj.workflow.history].reverse().map((h, i) => (
              <div key={i} className={h.signature ? "sig" : ""}>
                <div><b style={{ fontWeight: 500 }}>{h.name}</b> <span className="mute small">by {userName(state, h.by)}, {fmtDate(h.at, true)}</span></div>
                {h.comment && <div className="small" style={{ color: "var(--ink2)" }}>{h.comment}</div>}
                {h.signature && <div className="sigbox" style={{ marginTop: 6 }}><ShieldCheck size={13} style={{ verticalAlign: -2 }} /> Signed by {h.signature.name} on {fmtDate(h.signature.at, true)}. Meaning: {h.signature.meaning}.{h.signature.reason ? ` Reason: ${h.signature.reason}` : ""}</div>}
              </div>
            ))}
          </div>
        </>
      )}
      {obj.acks.length > 0 && (
        <>
          <h3 style={{ marginTop: 18 }}>Read and understood</h3>
          {obj.acks.map((k, i) => <div key={i} className="small">{userName(state, k.by)} confirmed version {k.v} on {fmtDate(k.at, true)}</div>)}
        </>
      )}
      {step && <TransitionDialog obj={obj} t={step} onClose={() => setStep(null)} />}
      {assign && <AssignDialog obj={obj} onClose={() => setAssign(false)} />}
    </div>
  );
}

export function TransitionDialog({ obj, t, onClose }) {
  const { state, user, run } = useApp();
  const [comment, setComment] = useState("");
  const [sig, setSig] = useState("");
  const [assignees, setAssignees] = useState([]);
  const [due, setDue] = useState("");
  const wf = getWorkflow(state, obj.workflow.id);
  const to = wf.states.find((x) => x.id === t.to);
  const me = state.users.find((u) => u.id === user.id);
  const go = async () => {
    await run("transition", { id: obj.id, transition: t.id, comment, signatureName: sig, assignees, due: due || null }, `${obj.title} is now ${to.name.toLowerCase()}.`);
    onClose();
  };
  return (
    <Modal title={t.name} onClose={onClose}>
      <p style={{ marginTop: 0 }}>This moves <b>{obj.title}</b> to <b>{to.name}</b>.{to.locked ? " It will be locked so nobody can change it." : ""}{to.requireAck ? " Everyone will be asked to read and confirm it." : ""}</p>
      {t.assign === "approvers" && (
        <div style={{ marginBottom: 12 }}>
          <h3>Who should review it</h3>
          <div className="row wrap">
            {state.users.filter((u) => u.id !== user.id && u.role !== "portal").map((u) => (
              <label key={u.id} className="check"><input type="checkbox" checked={assignees.includes(u.id)} onChange={(e) => setAssignees((a) => (e.target.checked ? [...a, u.id] : a.filter((x) => x !== u.id)))} /> {u.name}</label>
            ))}
          </div>
          <div className="small mute" style={{ marginTop: 4 }}>Leave all unticked to send it to the Approvers group.</div>
          <div className="row" style={{ marginTop: 8 }}><span className="small mute">Due</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} style={{ width: 170 }} /></div>
        </div>
      )}
      <label className="small mute">Comment{t.needsComment ? " (needed)" : ""}</label>
      <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t.needsComment ? "Say what needs to change" : "Optional"} />
      {t.signature && (
        <div className="sigbox" style={{ marginTop: 12 }}>
          <b><ShieldCheck size={14} style={{ verticalAlign: -2 }} /> Electronic signature: {t.signature}</b>
          <p className="small" style={{ margin: "6px 0" }}>Type your full name, {me ? me.name : ""}, to sign. Your name, the time and the meaning are kept with this version and can't be changed.</p>
          <input value={sig} onChange={(e) => setSig(e.target.value)} placeholder="Your full name" autoComplete="off" />
        </div>
      )}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go} disabled={(t.needsComment && !comment.trim()) || (t.signature && !sig.trim())}>{t.signature ? "Sign and " + t.name.toLowerCase() : t.name}</button>
      </div>
    </Modal>
  );
}

function AssignDialog({ obj, onClose }) {
  const { state, user, run } = useApp();
  const [title, setTitle] = useState(`Look at ${obj.title}`);
  const [who, setWho] = useState([]);
  const [due, setDue] = useState("");
  return (
    <Modal title="Assign to someone" onClose={onClose}>
      <div className="kv">
        <label>What to do</label><input value={title} onChange={(e) => setTitle(e.target.value)} />
        <label>Who</label>
        <div className="row wrap">{state.users.filter((u) => u.role !== "portal").map((u) => <label key={u.id} className="check"><input type="checkbox" checked={who.includes(u.id)} onChange={(e) => setWho((a) => (e.target.checked ? [...a, u.id] : a.filter((x) => x !== u.id)))} /> {u.id === user.id ? "Me" : u.name}</label>)}</div>
        <label>Due</label><input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" disabled={!who.length} onClick={async () => { await run("assign", { objectId: obj.id, title, assignees: who, due: due || null }, "Assigned."); onClose(); }}>Assign</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function Versions({ obj }) {
  const { state, user, run } = useApp();
  const [a, setA] = useState(null);
  const [b, setB] = useState(null);
  const vs = [...obj.versions].reverse();
  const editable = canEdit(state, user, obj) && (!obj.checkedOutBy || obj.checkedOutBy === user.id);
  return (
    <div>
      <p className="small mute" style={{ marginTop: 0 }}>Every change makes a new version, and older versions are kept. Tick two to compare them.</p>
      <table className="list">
        <thead><tr><th></th><th>Version</th><th>Change</th><th className="hide-sm">By</th><th></th></tr></thead>
        <tbody>
          {vs.map((v) => (
            <tr key={v.v} className={a === v.v || b === v.v ? "sel" : ""}>
              <td><input type="checkbox" checked={a === v.v || b === v.v} onChange={(e) => { if (e.target.checked) { if (a == null) setA(v.v); else if (b == null) setB(v.v); else { setA(b); setB(v.v); } } else { if (a === v.v) setA(null); if (b === v.v) setB(null); } }} aria-label={`Pick version ${v.v}`} /></td>
              <td>v{v.v}{v.v === obj.versions.length ? <span className="mute small"> (latest)</span> : ""}</td>
              <td><div>{v.comment || "Saved"}</div>{v.signature && <div className="small" style={{ color: "var(--teal)" }}><ShieldCheck size={11} /> Signed: {v.signature.meaning}</div>}</td>
              <td className="hide-sm small mute">{userName(state, v.by)}<br />{fmtDate(v.at, true)}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                {v.files[0] && <DownloadButton obj={obj} file={v.files[0]} label="" />}
                {editable && v.v !== obj.versions.length && <button className="btn g sm" title="Make this the latest version again" onClick={async () => (await askBox({ title: `Restore version ${v.v}?`, message: "It's saved as a new version, so nothing is lost.", ok: "Restore" })) && run("rollback", { id: obj.id, v: v.v }, `Version ${v.v} restored.`)}><RotateCcw size={13} /></button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {a != null && b != null && <Compare obj={obj} a={Math.min(a, b)} b={Math.max(a, b)} />}
    </div>
  );
}

function Compare({ obj, a, b }) {
  const { state } = useApp();
  const va = obj.versions.find((x) => x.v === a);
  const vb = obj.versions.find((x) => x.v === b);
  const ta = va.files.map((f) => f.text).join("\n");
  const tb = vb.files.map((f) => f.text).join("\n");
  const d = useMemo(() => diffLines(ta, tb), [ta, tb]);
  const st = diffStats(d);
  const bom = useMemo(() => (ta !== tb ? bomDiff(ta, tb) : null), [ta, tb]);
  const propChanges = [...new Set([...Object.keys(va.props), ...Object.keys(vb.props)])].filter((k) => JSON.stringify(va.props[k]) !== JSON.stringify(vb.props[k]));
  return (
    <div style={{ marginTop: 16 }}>
      <h3><GitCompare size={14} style={{ verticalAlign: -2 }} /> Version {a} compared with version {b}</h3>
      {va.title !== vb.title && <p className="small">Name: <s>{va.title}</s> → {vb.title}</p>}
      {propChanges.map((k) => <div key={k} className="small">{state.props.find((p) => p.id === k)?.name || k}: <s className="mute">{displayValue(state, k, va.props[k]) || "not set"}</s> → {displayValue(state, k, vb.props[k]) || "not set"}</div>)}
      {bom && <BomChanges bom={bom} />}
      {ta === tb ? <p className="mute small">The file text is the same in both.</p> : bom ? null : (
        <>
          <p className="small mute">{st.add} lines added, {st.del} removed.</p>
          <div className="preview diff" style={{ padding: "8px 0" }}>
            {d.filter((x, i) => x.t !== "same" || d.slice(Math.max(0, i - 2), i + 3).some((y) => y.t !== "same")).map((x, i) => <div key={i} className={x.t === "add" ? "add" : x.t === "del" ? "del" : ""}>{x.t === "add" ? "+ " : x.t === "del" ? "− " : "  "}{x.text}</div>)}
          </div>
        </>
      )}
    </div>
  );
}

// Part-by-part changes between two revisions of a bill of materials.
function BomChanges({ bom }) {
  const n = bom.added.length + bom.removed.length + bom.changed.length;
  return (
    <div style={{ marginTop: 8 }}>
      <p className="small">{n === 0 ? "The parts and quantities are the same in both." : `${bom.added.length} parts added, ${bom.removed.length} removed, ${bom.changed.length} changed. ${bom.same} unchanged.`}</p>
      {n > 0 && (
        <table className="list">
          <thead><tr><th>Part</th><th>Change</th><th className="hide-sm">Description</th></tr></thead>
          <tbody>
            {bom.added.map((x) => <tr key={"a" + x.pn}><td>{x.pn}</td><td><span className="chip teal">Added</span> qty {x.qty}</td><td className="hide-sm small mute">{x.desc}</td></tr>)}
            {bom.removed.map((x) => <tr key={"r" + x.pn}><td>{x.pn}</td><td><span className="chip red">Removed</span> was qty {x.qty}</td><td className="hide-sm small mute">{x.desc}</td></tr>)}
            {bom.changed.map((x) => <tr key={"c" + x.pn}><td>{x.pn}</td><td><span className="chip amber">Changed</span> {x.from === x.to ? `qty ${x.to}` : `qty ${x.from} → ${x.to}`}</td><td className="hide-sm small mute">{x.descFrom ? <><s>{x.descFrom}</s> → </> : null}{x.desc}</td></tr>)}
          </tbody>
        </table>
      )}
    </div>
  );
}

function CheckIn({ obj, onClose }) {
  const { vault, run, say } = useApp();
  const cur = currentVersion(obj);
  const [file, setFile] = useState(null);
  const [idx, setIdx] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      let replaceFile;
      if (file) {
        const f = await readFile(file);
        await vault.putFile(f);
        replaceFile = { name: f.name, size: f.size, mime: f.mime, sha: f.sha, text: f.text };
      }
      const r = await run("checkIn", { id: obj.id, replaceFile, replaceIndex: idx, comment });
      say(`Checked in as version ${r.v}.`);
      onClose();
    } catch (e) { setBusy(false); }
  };
  return (
    <Modal title="Check in" onClose={onClose}>
      <p style={{ marginTop: 0 }}>Upload the changed file to save it as a new version. You can also check in without a new file to keep the details you changed.</p>
      {cur.files.length > 1 && (
        <select value={idx} onChange={(e) => setIdx(Number(e.target.value))} style={{ marginBottom: 10 }}>
          {cur.files.map((f, i) => <option key={i} value={i}>Replace {f.name}</option>)}
        </select>
      )}
      <label className={"drop" + (file ? " on" : "")} style={{ display: "block" }}>
        <input type="file" hidden onChange={(e) => setFile(e.target.files[0] || null)} />
        <Upload size={20} /><div>{file ? file.name : "Pick the new file"}</div>
      </label>
      <label className="small mute" style={{ display: "block", marginTop: 12 }}>What changed</label>
      <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Updated the lead time to 6 weeks" />
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go} disabled={busy}>{busy ? "Saving…" : "Check in"}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function Related({ obj }) {
  const { state, open, newDocument } = useApp();
  const rel = relationships(state, obj);
  const out = rel.filter((r) => r.dir === "to");
  const inbound = rel.filter((r) => r.dir === "from");
  const groups = {};
  for (const r of inbound) (groups[getClass(state, r.obj.classId)?.name || "Other"] ||= []).push(r.obj);
  const lookupBack = state.props.find((p) => p.type === "lookup" && p.lookup === obj.type);
  return (
    <div>
      {obj.type !== "document" && (
        <div className="kv" style={{ marginBottom: 16 }}>
          {getClass(state, obj.classId)?.props.map((pid) => <React.Fragment key={pid}><label>{state.props.find((p) => p.id === pid)?.name}</label><PropValue propId={pid} value={obj.props[pid]} /></React.Fragment>)}
        </div>
      )}
      {out.length > 0 && (
        <>
          <h3>Linked to</h3>
          {out.map((r, i) => <div key={i} className="row" style={{ padding: "6px 0", cursor: "pointer" }} onClick={() => open(r.obj.id)}><span className="mute small" style={{ width: 90 }}>{r.prop.name}</span>{r.obj.title}</div>)}
        </>
      )}
      <div className="row between" style={{ marginTop: out.length ? 16 : 0 }}>
        <h3 style={{ margin: 0 }}>{obj.type === "document" ? "Documents that point here" : `Everything for ${obj.title}`}</h3>
        {lookupBack && <button className="btn sm" onClick={() => newDocument({ props: { [lookupBack.id]: lookupBack.multi ? [obj.id] : obj.id } })}><FileText size={13} /> Add a document</button>}
      </div>
      {inbound.length === 0 && <p className="mute small">Nothing points here yet.</p>}
      {Object.entries(groups).map(([g, list]) => (
        <div key={g} style={{ marginTop: 12 }}>
          <div className="small mute" style={{ marginBottom: 4 }}>{g} ({list.length})</div>
          {list.map((o) => (
            <div key={o.id} className="row between" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(o.id)}>
              <span>{o.title}</span><StateChip obj={o} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export function Comments({ obj }) {
  const { state, run } = useApp();
  const [text, setText] = useState("");
  return (
    <div>
      {obj.comments.length === 0 && <p className="mute">No comments yet. Mention someone with @ and their first name to let them know.</p>}
      {obj.comments.map((c) => (
        <div key={c.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
          <div className="small"><b style={{ fontWeight: 500 }}>{userName(state, c.by)}</b> <span className="mute">{ago(c.at)} · on version {c.v}</span></div>
          <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{c.text}</div>
        </div>
      ))}
      <textarea rows={3} style={{ marginTop: 12 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment. Use @Sam to notify someone." />
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 8 }}>
        <button className="btn p" disabled={!text.trim()} onClick={async () => { await run("comment", { id: obj.id, text }); setText(""); }}><MessageSquare size={14} /> Comment</button>
      </div>
    </div>
  );
}

function AiTab({ obj }) {
  const { vault, open } = useApp();
  const cur = currentVersion(obj);
  const text = cur.files.map((f) => f.text).join("\n");
  const sum = useMemo(() => summarize(text, 4), [text]);
  const info = useMemo(() => keyInfo(text), [text]);
  const [q, setQ] = useState("");
  const [ans, setAns] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!text.trim()) return <div className="empty">There's no readable text in this file, so there's nothing to summarize.</div>;
  const ask = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { setAns(await vault.ask(q, [obj.id])); } finally { setBusy(false); }
  };
  return (
    <div>
      <div className="ai" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 6 }}><Sparkles size={15} /><b>Summary</b></div>
        {sum.length ? <ul style={{ margin: 0, paddingLeft: 18 }}>{sum.map((s, i) => <li key={i} style={{ marginBottom: 4 }}>{s}</li>)}</ul> : <span className="mute">Too short to summarize.</span>}
      </div>
      <h3>Key information</h3>
      <div className="kv" style={{ marginBottom: 16 }}>
        {info.dates.slice(0, 6).map((d, i) => <React.Fragment key={"d" + i}><label>{d.kind || "Date"}</label><span>{fmtDate(d.date)}</span></React.Fragment>)}
        {info.total != null && <><label>Total</label><span>${info.total.toLocaleString("en-US")}</span></>}
        {info.amounts.length > 0 && info.total == null && <><label>Amounts</label><span>{info.amounts.slice(0, 4).map((x) => "$" + x.toLocaleString("en-US")).join(", ")}</span></>}
        {info.payment && <><label>Payment terms</label><span>{info.payment}</span></>}
        {info.renewal && <><label>Renewal</label><span>{info.renewal}</span></>}
        {info.termination && <><label>Termination</label><span>{info.termination}</span></>}
        {info.parties.length > 0 && <><label>Parties</label><span>{info.parties.join(", ")}</span></>}
        {info.revision && <><label>Revision</label><span>{info.revision}</span></>}
        {info.numbers.length > 0 && <><label>Reference numbers</label><span>{info.numbers.slice(0, 5).join(", ")}</span></>}
      </div>
      {info.obligations.length > 0 && (
        <>
          <h3>Obligations</h3>
          <ul style={{ marginTop: 0, paddingLeft: 18 }}>{info.obligations.slice(0, 6).map((o, i) => <li key={i} className="small" style={{ marginBottom: 4 }}>{o}</li>)}</ul>
        </>
      )}
      <h3>Ask about this document</h3>
      <form className="row" onSubmit={ask}><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="When does it renew?" /><button className="btn p" disabled={!q.trim() || busy}>{busy ? "…" : "Ask"}</button></form>
      {ans && <div className="msg bot" style={{ marginTop: 10, whiteSpace: "pre-wrap" }}>{ans.text}</div>}
      <p className="small mute" style={{ marginTop: 12 }}>Pulled from the file's text. Check anything important against the document itself.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
const PRINCIPALS = (state) => [
  ["everyone", "Everyone"],
  ["role:admin", "Admins"],
  ...state.groups.map((g) => ["group:" + g.id, g.name + " group"]),
  ...state.users.filter((u) => u.role !== "portal").map((u) => ["user:" + u.id, u.name]),
];

export function Access({ obj, onClose }) {
  const { state, user, run, vault, say } = useApp();
  const acl = effectiveAcl(state, obj);
  const [read, setRead] = useState(acl.read);
  const [edit, setEdit] = useState(acl.edit);
  const [days, setDays] = useState(14);
  const [pin, setPin] = useState(false);
  const mayAcl = isAdmin(user) || obj.createdBy === user.id || obj.props.p_owner === user.id;
  const links = state.shareLinks.filter((l) => l.objectId === obj.id);
  const now = new Date().toISOString();
  const label = (p) => PRINCIPALS(state).find(([k]) => k === p)?.[1] || p;
  const Picker = ({ list, set }) => (
    <div className="row wrap" style={{ gap: 6 }}>
      {list.map((p) => <span key={p} className="chip teal">{label(p)}{mayAcl && <button className="iconbtn" style={{ padding: 0 }} onClick={() => set(list.filter((x) => x !== p))} aria-label="Remove"><X size={12} /></button>}</span>)}
      {list.length === 0 && <span className="small mute">Only the creator and admins</span>}
      {mayAcl && (
        <select value="" onChange={(e) => e.target.value && set([...list, e.target.value])} style={{ width: "auto" }}>
          <option value="">Add…</option>
          {PRINCIPALS(state).filter(([k]) => !list.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      )}
    </div>
  );
  const makeLink = async () => {
    const r = await run("createShareLink", { id: obj.id, days, pinVersion: pin });
    const url = vault.shareUrl(r.token);
    try { await navigator.clipboard.writeText(url); say("Link copied. Anyone with it can download this file until it expires."); } catch { say("Link made. Copy it from the list below."); }
  };
  const custs = (obj.props.p_customer || []).map((c) => state.objects[c]?.title || "a customer");
  const mayShare = isAdmin(user) || obj.createdBy === user.id || edit.some((p) => p === "everyone" || p === "user:" + user.id || (p === "role:admin" && isAdmin(user)) || (p.startsWith("group:") && (state.groups.find((g) => "group:" + g.id === p)?.members || []).includes(user.id)));
  return (
    <div>
      {!obj.isTemplate && !obj.deleted && (
        <div className="card tight" style={{ marginBottom: 16 }}>
          <div className="row between" style={{ gap: 10 }}>
            <div>
              <b>Share in customer portal</b>
              <div className="small mute">
                {custs.length === 0 ? "Pick the customer in Details first."
                  : custs.length > 1 ? `This names ${custs.length} customers. Keep just one before you share it, so no customer sees another's files.`
                  : obj.portal ? `People from ${custs[0]} can see and download this in their portal.` : `Only people from ${custs[0]} would see it, nobody else.`}
              </div>
            </div>
            <label className="check">
              <input type="checkbox" checked={!!obj.portal} disabled={!mayShare || (!obj.portal && custs.length !== 1)}
                onChange={(e) => run("setPortal", { id: obj.id, on: e.target.checked }, e.target.checked ? `Shared with ${custs[0]}.` : "No longer in the customer portal.")} /> {obj.portal ? "Shared" : "Off"}
            </label>
          </div>
        </div>
      )}
      <h3>Who can see and change it</h3>
      <p className="small mute" style={{ marginTop: 0 }}>{obj.acl ? "This document has its own access list." : `This follows the ${getClass(state, obj.classId)?.name} class default.`}</p>
      <div className="kv">
        <label>Can read</label><Picker list={read} set={setRead} />
        <label>Can edit</label><Picker list={edit} set={setEdit} />
      </div>
      {mayAcl && (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn sm p" onClick={() => run("setAcl", { id: obj.id, acl: { read, edit } }, "Access saved.")}>Save access</button>
          {obj.acl && <button className="btn sm g" onClick={() => run("setAcl", { id: obj.id, acl: null }, "Back to the class default.").then(() => { const a = effectiveAcl(state, { ...obj, acl: null }); setRead(a.read); setEdit(a.edit); })}>Use class default</button>}
        </div>
      )}

      {getType(state, obj.type).hasFiles && !obj.deleted && (
        <>
          <h3 style={{ marginTop: 22 }}><Link2 size={14} style={{ verticalAlign: -2 }} /> Share a link instead of an attachment</h3>
          <p className="small mute" style={{ marginTop: 0 }}>Send a link that stops working on a date you choose. You can turn it off any time, and every download is counted.</p>
          <div className="row wrap">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ width: "auto" }}>{[1, 7, 14, 30, 90].map((d) => <option key={d} value={d}>Works for {d} day{d > 1 ? "s" : ""}</option>)}</select>
            <label className="check"><input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} /> Always this version</label>
            <button className="btn sm" onClick={makeLink}><Link2 size={13} /> Make link</button>
          </div>
          {links.map((l) => {
            const live = !l.revoked && l.expiresAt > now;
            return (
              <div key={l.token} className="row between small" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                <span>{live ? "Works" : l.revoked ? "Turned off" : "Expired"} until {fmtDate(l.expiresAt)} · {l.v ? `version ${l.v}` : "latest version"} · made by {userName(state, l.createdBy)} · {l.downloads || 0} downloads</span>
                {live && (
                  <span className="row">
                    <button className="btn g sm" onClick={async () => { try { await navigator.clipboard.writeText(vault.shareUrl(l.token)); say("Link copied."); } catch { askBox({ title: "Copy the link", input: vault.shareUrl(l.token), ok: "Done" }); } }}><Copy size={12} /></button>
                    <button className="btn d sm" onClick={() => run("revokeShareLink", { token: l.token }, "Link turned off.")}>Turn off</button>
                  </span>
                )}
              </div>
            );
          })}
        </>
      )}

      <h3 style={{ marginTop: 22 }}>Keep or remove</h3>
      <div className="row wrap">
        {isAdmin(user) && <button className="btn sm" onClick={async () => { const reason = await askBox({ title: obj.retention?.hold ? "Lift the legal hold?" : "Put this on legal hold?", message: obj.retention?.hold ? "Say why, for the audit trail." : "It can't be deleted until the hold is lifted. Say why, for the audit trail.", input: "", ok: obj.retention?.hold ? "Lift hold" : "Put on hold" }); if (reason !== null) run("setHold", { id: obj.id, hold: !obj.retention?.hold, reason }, obj.retention?.hold ? "Legal hold lifted." : "Legal hold on."); }}>{obj.retention?.hold ? "Lift legal hold" : "Put on legal hold"}</button>}
        {!obj.deleted && obj.type === "document" && (isAdmin(user) || obj.createdBy === user.id) && <button className="btn sm" onClick={() => run("setTemplate", { id: obj.id, isTemplate: !obj.isTemplate }, obj.isTemplate ? "No longer a template." : "Now a template.")}>{obj.isTemplate ? "Stop using as a template" : "Use as a template"}</button>}
        {!obj.deleted && (isAdmin(user) || obj.createdBy === user.id) && (
          <button className="btn d sm" onClick={async () => { if (await askBox({ title: `Delete "${obj.title}"?`, message: "It goes to deleted items, where it can be restored.", ok: "Delete", danger: true })) { await run("remove", { id: obj.id }, "Moved to deleted items."); onClose(); } }}><Trash2 size={13} /> Delete</button>
        )}
        {obj.deleted && (isAdmin(user) || obj.createdBy === user.id) && <button className="btn sm" onClick={() => run("restore", { id: obj.id }, "Restored.")}><RotateCcw size={13} /> Restore</button>}
      </div>
    </div>
  );
}

export function AuditTrail({ obj }) {
  const { state } = useApp();
  const rows = state.audit.filter((a) => a.objectId === obj.id).reverse();
  return (
    <div>
      <p className="small mute" style={{ marginTop: 0 }}><History size={13} style={{ verticalAlign: -2 }} /> Every action on this document is recorded and can't be edited.</p>
      <table className="list">
        <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="small mute" style={{ whiteSpace: "nowrap" }}>{fmtDate(a.at, true)}</td>
              <td className="small">{userName(state, a.by)}</td>
              <td className="small">{describe(a)}{a.detail ? <span className="mute"> · {a.detail}</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
