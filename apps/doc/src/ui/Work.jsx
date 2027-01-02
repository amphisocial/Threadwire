import React from "react";
import { RotateCcw, Trash2, Plus } from "lucide-react";
import { useApp, ObjTable, ago, fmtDate, askBox } from "./common.jsx";
import { userName, isAdmin } from "../core/vault.js";

const TITLES = {
  assigned: ["Assigned to me", "Approvals, reviews and things to read that are waiting on you."],
  checkedout: ["Checked out to me", "Documents you're editing. Nobody else can change them until you check them in."],
  favorites: ["Favorites", "Documents you starred."],
  recent: ["Recent", "Documents you opened lately."],
  templates: ["Templates", "Start a new document from one of these, and its details fill in for you."],
  deleted: ["Deleted items", "Deleted documents stay here until an admin removes them for good."],
};

export default function Work({ tab }) {
  const { state, user, open, run, newDocument } = useApp();
  const [title, sub] = TITLES[tab] || TITLES.assigned;
  const objs = Object.values(state.objects);
  let body;
  if (tab === "assigned") {
    const mine = state.assignments.filter((a) => a.assignees.includes(user.id));
    const openOnes = mine.filter((a) => !a.done && !(a.completedBy || []).includes(user.id));
    const done = mine.filter((a) => a.done || (a.completedBy || []).includes(user.id)).slice(-10).reverse();
    const today = new Date().toISOString().slice(0, 10);
    body = (
      <>
        <div className="card tight">
          {openOnes.length === 0 && <div className="empty">Nothing is waiting on you.</div>}
          {openOnes.map((a) => (
            <div key={a.id} className="row between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)", cursor: "pointer" }} onClick={() => open(a.objectId)}>
              <div style={{ minWidth: 0 }}>
                <div>{a.title}</div>
                <div className="small mute">From {userName(state, a.createdBy)}, {ago(a.createdAt)}</div>
              </div>
              <div className="row">
                {a.due && <span className={"chip " + (a.due < today ? "red" : "")}>{a.due < today ? "Was due" : "Due"} {fmtDate(a.due)}</span>}
                <span className={"chip " + (a.kind === "approve" ? "amber" : "teal")}>{a.kind === "approve" ? "Approve" : a.kind === "ack" ? "Read" : "Task"}</span>
              </div>
            </div>
          ))}
        </div>
        {done.length > 0 && (
          <>
            <h3 style={{ marginTop: 20 }}>Done lately</h3>
            {done.map((a) => <div key={a.id} className="small" style={{ padding: "5px 0", cursor: "pointer" }} onClick={() => open(a.objectId)}>{a.title} <span className="mute">· {a.outcome || "done"} {a.completedAt ? ago(a.completedAt) : ""}</span></div>)}
          </>
        )}
      </>
    );
  } else if (tab === "deleted") {
    const del = objs.filter((o) => o.deleted).sort((a, b) => (b.deletedAt > a.deletedAt ? 1 : -1));
    body = (
      <div className="card tight">
        {del.length === 0 && <div className="empty">Nothing has been deleted.</div>}
        {del.map((o) => (
          <div key={o.id} className="row between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
            <div style={{ cursor: "pointer" }} onClick={() => open(o.id)}>
              <div>{o.title}</div>
              <div className="small mute">Deleted by {userName(state, o.deletedBy)} {ago(o.deletedAt)}</div>
            </div>
            <div className="row">
              {(isAdmin(user) || o.createdBy === user.id) && <button className="btn sm" onClick={() => run("restore", { id: o.id }, "Restored.")}><RotateCcw size={13} /> Restore</button>}
              {isAdmin(user) && <button className="btn d sm" onClick={async () => (await askBox({ title: `Delete "${o.title}" for good?`, message: `All ${o.versions.length} versions go too. This can't be undone.`, ok: "Delete for good", danger: true })) && run("destroy", { id: o.id }, "Deleted for good.")}><Trash2 size={13} /> Delete for good</button>}
            </div>
          </div>
        ))}
      </div>
    );
  } else {
    let items = [];
    if (tab === "checkedout") items = objs.filter((o) => o.checkedOutBy === user.id && !o.deleted);
    if (tab === "favorites") items = objs.filter((o) => (o.favoritesBy || []).includes(user.id) && !o.deleted);
    if (tab === "recent") items = (state.recent[user.id] || []).map((id) => state.objects[id]).filter((o) => o && !o.deleted);
    if (tab === "templates") items = objs.filter((o) => o.isTemplate && !o.deleted);
    body = (
      <>
        {tab === "templates" && items.length > 0 && <div className="row wrap" style={{ marginBottom: 12 }}>{items.map((o) => <button key={o.id} className="btn" onClick={() => newDocument({ templateId: o.id })}><Plus size={14} /> New from {o.title}</button>)}</div>}
        <div className="card tight"><ObjTable items={items} onOpen={open} empty={tab === "templates" ? "No templates yet. Open a document, go to Access and sharing, and choose Use as a template." : "Nothing here yet."} /></div>
      </>
    );
  }
  return (
    <div>
      <h1>{title}</h1>
      <p className="sub">{sub}</p>
      {body}
    </div>
  );
}
