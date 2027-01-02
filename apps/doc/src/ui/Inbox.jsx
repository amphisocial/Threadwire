import React, { useState } from "react";
import { Upload, Paperclip } from "lucide-react";
import { useApp, fmtDate } from "./common.jsx";
import { userName, getWorkflow, isControlled, latestRev, revOf, isApprover, isAdmin } from "../core/vault.js";
import { DecideDialog } from "./Controlled.jsx";
import { TransitionDialog } from "./ObjectPanel.jsx";
import { versionsOf, VersionView } from "./Versions.jsx";

const DAY = 864e5;
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / DAY);
const ids = (v) => [].concat(v || []).filter(Boolean);
const shortDate = (d) => {
  const x = new Date(d + "T12:00:00");
  return x.getFullYear() === new Date().getFullYear()
    ? x.toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : fmtDate(d);
};
const DONE_STATUS = /done|closed|complete|cancel|shipped|finished/i;

// The projects a document belongs to, and the nearest due date among them.
export function projectsOf(state, obj) {
  return ids(obj && obj.props && obj.props.p_project).map((id) => state.objects[id]).filter((p) => p && !p.deleted);
}

// Everything that is waiting on this person right now, as one list. Each item
// has one action: the step it needs next.
export function inboxItems(state, user) {
  const items = [];
  for (const a of state.assignments) {
    if (a.done || !a.assignees.includes(user.id) || (a.completedBy || []).includes(user.id)) continue;
    const obj = state.objects[a.objectId];
    if (!obj || obj.deleted) continue;
    const item = { key: a.id, obj, at: a.createdAt, by: a.createdBy, due: a.due, assignment: a };
    if (a.kind === "approve" && isControlled(state, obj)) {
      const rev = a.rev ? revOf(obj, a.rev) : latestRev(obj);
      if (!rev || rev.state !== "review") continue;
      item.title = `Approve the release of ${obj.props.p_docnumber || obj.title} rev ${rev.letter}`;
      item.note = obj.title !== obj.props.p_docnumber ? obj.title : "";
      item.action = { kind: "release", label: "Approve", rev };
    } else if (a.kind === "approve") {
      const wf = obj.workflow && getWorkflow(state, obj.workflow.id);
      const t = wf && wf.transitions.find((x) => x.from === obj.workflow.state && x.approverOnly && !/draft|reject/i.test(x.to));
      const can = t && (isApprover(state, user) || isAdmin(user));
      item.title = can ? `${t.name}: ${obj.title}` : a.title;
      item.action = can ? { kind: "transition", label: t.name, t } : { kind: "open", label: "Open it" };
    } else if (a.kind === "ack") {
      // One card per document, however many times it was sent out to read.
      if (items.some((x) => x.assignment && x.assignment.kind === "ack" && x.obj.id === obj.id)) continue;
      item.title = `Read and confirm: ${obj.title}`;
      item.action = { kind: "ack", label: "Confirm I read it" };
    } else {
      item.title = a.title;
      item.action = { kind: "done", label: "Mark it done" };
    }
    items.push(item);
  }
  // Draft revisions of yours that have files and haven't been sent for approval.
  for (const obj of Object.values(state.objects)) {
    if (obj.deleted || !isControlled(state, obj)) continue;
    const rev = latestRev(obj);
    const mine = rev.createdBy === user.id || obj.props.p_owner === user.id;
    if (rev.state !== "draft" || !mine || !rev.files.length) continue;
    items.push({
      key: "draft:" + obj.id, obj, at: rev.createdAt, by: rev.createdBy, draft: true,
      title: `Send ${obj.props.p_docnumber || obj.title} rev ${rev.letter} for approval`,
      note: obj.title !== obj.props.p_docnumber ? obj.title : "",
      action: { kind: "open", label: "Send for approval", tab: "release" },
    });
  }
  // Nearest project due date first, then the oldest ask.
  const due = (it) => it.due || projectsOf(state, it.obj).map((p) => p.props.p_due).filter(Boolean).sort()[0] || "9999";
  return items.sort((x, y) => (due(x) < due(y) ? -1 : due(x) > due(y) ? 1 : x.at < y.at ? -1 : 1));
}

function whoLine(state, user, it) {
  const when = it.at ? (Date.now() - new Date(it.at) < DAY ? "today" : `on ${shortDate(it.at.slice(0, 10))}`) : "";
  const who = it.draft ? `Your draft from ${shortDate(it.at.slice(0, 10))}.` : `${it.by === user.id ? "You" : userName(state, it.by)} asked ${when}.`;
  const t = today();
  let due = "";
  if (it.due) due = it.due < t ? ` It was due ${shortDate(it.due)}.` : ` It's due ${shortDate(it.due)}.`;
  const p = projectsOf(state, it.obj).filter((x) => x.props.p_due).sort((a, b) => (a.props.p_due < b.props.p_due ? -1 : 1))[0];
  if (p && !due) due = ` ${p.title} ${p.props.p_due < t ? "was" : "is"} due ${shortDate(p.props.p_due)}.`;
  return who + due;
}

// The version the card is about, its files and its customer ECOs, so the
// relations show before anything is opened.
export function Relations({ obj, letter, onPick }) {
  const { state, open } = useApp();
  const list = versionsOf(state, obj);
  const x = (letter && list.find((v) => v.rev === letter)) || list[0];
  if (!x) return null;
  const type = state.objectTypes.find((t) => t.id === obj.type);
  if (!type || !type.hasFiles) return null;
  return (
    <div className="ibx-r">
      <button className="chip" onClick={() => onPick(x)} title="See its files and details">
        <b>{x.label}</b>{x.state ? " · " + x.state.name : ""}
      </button>
      <button className="chip" onClick={() => onPick(x)}><Paperclip size={11} /> {x.files.length} file{x.files.length === 1 ? "" : "s"}</button>
      {x.ecos.map((e) => <button key={e.id} className="chip amber" onClick={() => open(e.id)}>{e.props.p_econumber || e.title}</button>)}
      {list.length > 1 && <button className="chip" onClick={() => open(obj.id, x.rev ? "files@" + x.rev : "versions")}>{list.length} versions</button>}
    </div>
  );
}

function InboxCard({ it }) {
  const { state, user, run, open } = useApp();
  const [dlg, setDlg] = useState(null);
  const [ver, setVer] = useState(null);
  const act = () => {
    const a = it.action;
    if (a.kind === "release") setDlg("release");
    else if (a.kind === "transition") setDlg("transition");
    else if (a.kind === "ack") run("acknowledge", { id: it.obj.id }, "Thanks, that's recorded.").catch(() => {});
    else if (a.kind === "done") run("completeAssignment", { id: it.assignment.id, outcome: "done" }, "Marked done.").catch(() => {});
    else open(it.obj.id, a.tab);
  };
  return (
    <div className="ibx">
      <button className="ibx-t" onClick={() => open(it.obj.id, it.action.kind === "release" ? "release" : it.action.tab)}>{it.title}</button>
      {it.note && <div className="ibx-n">{it.note}</div>}
      <div className="ibx-s">{whoLine(state, user, it)}</div>
      <Relations obj={it.obj} letter={it.action.rev} onPick={setVer} />
      <button className="btn p" onClick={act}>{it.action.label}</button>
      {ver && <VersionView obj={it.obj} ver={ver} onClose={() => setVer(null)} />}
      {dlg === "release" && <DecideDialog obj={it.obj} rev={it.action.rev} decision="approve" onClose={() => setDlg(null)} />}
      {dlg === "transition" && <TransitionDialog obj={it.obj} t={it.action.t} onClose={() => setDlg(null)} />}
    </div>
  );
}

export function projectHealth(state, user, items) {
  const t = today();
  const soon = addDays(14);
  const waiting = new Map();
  for (const it of items) for (const p of projectsOf(state, it.obj)) waiting.set(p.id, (waiting.get(p.id) || 0) + 1);
  return Object.values(state.objects)
    .filter((p) => p.type === "project" && !p.deleted && !p.archived && p.props.p_due && p.props.p_due <= soon && !DONE_STATUS.test(p.props.p_status || ""))
    .map((p) => {
      const d = daysBetween(t, p.props.p_due);
      const level = d < 0 ? "late" : d === 0 ? "today" : "risk";
      const label = d < 0 ? `Late · ${-d} day${d === -1 ? "" : "s"} late` : d === 0 ? "Due today" : `At risk · ${d} day${d === 1 ? "" : "s"} left`;
      const n = waiting.get(p.id) || 0;
      const customer = ids(p.props.p_customer).map((id) => state.objects[id]).filter(Boolean)[0];
      return { p, d, level, label, n, customer };
    })
    .sort((a, b) => a.d - b.d);
}

export function ProjectCard({ h }) {
  const { open } = useApp();
  return (
    <button className={"wo " + h.level} onClick={() => open(h.p.id)}>
      <b>{h.label}</b>
      <span className="wo-m">{h.customer ? h.customer.title + " · " : ""}{h.p.title}</span>
      <span className="wo-s">{h.n ? `${h.n} thing${h.n === 1 ? "" : "s"} waiting on you` : "Nothing waiting on you"}</span>
    </button>
  );
}

export function dueSoon(state) {
  const t = today();
  const review = addDays(30);
  const expiry = addDays(90);
  const out = [];
  for (const o of Object.values(state.objects)) {
    if (o.deleted || o.archived || o.isTemplate || o.type !== "document") continue;
    if (o.props.p_review && o.props.p_review <= review) out.push({ o, date: o.props.p_review, text: o.props.p_review < t ? `Review was due ${shortDate(o.props.p_review)}` : `Review due ${shortDate(o.props.p_review)}`, late: o.props.p_review < t });
    if (o.props.p_expiry && o.props.p_expiry <= expiry) out.push({ o, date: o.props.p_expiry, text: o.props.p_expiry < t ? `Expired ${shortDate(o.props.p_expiry)}` : `Expires ${shortDate(o.props.p_expiry)}`, late: o.props.p_expiry < t });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export default function Inbox() {
  const { state, user, vault, say, newDocument, open, go } = useApp();
  const [loading, setLoading] = useState(false);
  const [over, setOver] = useState(false);
  const items = inboxItems(state, user);
  const projects = projectHealth(state, user, items);
  const soon = dueSoon(state).slice(0, 6);
  const canLoadSample = vault.mode === "server" && vault.loadSample && user.role === "admin" && Object.keys(state.objects).length === 0;
  const loadSample = async () => {
    setLoading(true);
    try { say(`Added ${await vault.loadSample()} example records.`); } catch (e) { say(e.message || "That didn't work.", true); } finally { setLoading(false); }
  };
  const st = vault.session && vault.session.storage;
  const full = st && st.limit && st.used >= st.limit * 0.8 ? Math.min(100, Math.round((st.used / st.limit) * 100)) : 0;

  return (
    <div className="ibx-page"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) newDocument({ files: [...e.dataTransfer.files] }); }}
    >
      {over && <div className="banner teal" style={{ marginBottom: 16 }}><Upload size={16} /> Drop to add these files.</div>}
      {full > 0 && (
        <div className="banner" style={{ marginBottom: 16 }}>
          {full >= 100 ? `Your company has used all ${Math.round(st.limit / 1024 ** 3)} GB of storage on its plan, so new files can't be added. Ask your admin to move to a bigger plan.` : `Your company has used ${full}% of the ${Math.round(st.limit / 1024 ** 3)} GB of storage on its plan.`}
        </div>
      )}
      {canLoadSample && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 style={{ marginTop: 0 }}>Want something to show?</h3>
          <p className="small mute">This adds example documents, customers, projects and suppliers from a made-up fabrication shop, with four example people. It only works while the vault is empty, and the example people can't sign in.</p>
          <button className="btn" onClick={loadSample} disabled={loading}>{loading ? "Adding sample documents..." : "Load sample documents"}</button>
        </div>
      )}

      <div className="eyebrow">Start here</div>
      <h1 className="big">{items.length === 0 ? "Nothing needs you" : `${items.length} thing${items.length === 1 ? "" : "s"} need${items.length === 1 ? "s" : ""} you`}</h1>
      <p className="sub">{items.length === 0 ? "You're all caught up. New approvals, reviews and things to read show up here." : "Each item has the one button it needs. Open it to read first, or act right from this list."}</p>
      {items.length > 0 && <div className="ibx-list">{items.map((it) => <InboxCard key={it.key} it={it} />)}</div>}

      {projects.length > 0 && (
        <section className="ibx-sec">
          <div className="row between"><h2>Projects that need attention</h2><button className="linkbtn" onClick={() => go("customers")}>See all customers</button></div>
          <div className="wo-list">{projects.map((h) => <ProjectCard key={h.p.id} h={h} />)}</div>
        </section>
      )}

      {soon.length > 0 && (
        <section className="ibx-sec">
          <div className="row between"><h2>Due soon</h2><button className="linkbtn" onClick={() => go("view", "v_expiring")}>See all</button></div>
          <div className="wo-list">
            {soon.map((x) => (
              <button key={x.o.id + x.date} className="soon" onClick={() => open(x.o.id)}>
                <span className="wo-m">{x.o.title}</span>
                <span className={x.late ? "late" : "warn"}>{x.text}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {items.length === 0 && projects.length === 0 && soon.length === 0 && (
        <p className="small mute" style={{ marginTop: 20 }}>Add your first documents with New document, or drop files here.</p>
      )}
    </div>
  );
}

