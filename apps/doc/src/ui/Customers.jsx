import React from "react";
import { ChevronLeft, ExternalLink, Plus } from "lucide-react";
import { useApp, ObjTable, fmtDate } from "./common.jsx";
import { DocList, revsUsing } from "./Versions.jsx";
import { canRead, customersOf, isPortal, currentVersion } from "../core/vault.js";
import { inboxItems, projectHealth, ProjectCard } from "./Inbox.jsx";

const today = () => new Date().toISOString().slice(0, 10);

function belongsTo(o, cid) {
  return customersOf(o).includes(cid);
}

// Customers: one card each, with what they sent and their projects.
export default function Customers({ id }) {
  const { state, user, go } = useApp();
  if (id && state.objects[id]) return <Customer id={id} />;
  const all = Object.values(state.objects).filter((o) => !o.deleted && canRead(state, user, o));
  const customers = all.filter((o) => o.type === "customer").sort((a, b) => a.title.localeCompare(b.title));
  const items = inboxItems(state, user);
  return (
    <div className="ibx-page">
      <h1 className="big">Customers</h1>
      <p className="sub">What each customer sent you, and their projects.</p>
      {customers.length === 0 && <div className="card empty">No customers yet. Add one with New document and choose Customer.</div>}
      <div className="wo-list">
        {customers.map((c) => {
          const mine = all.filter((o) => belongsTo(o, c.id));
          const ecos = mine.filter((o) => o.type === "eco").length;
          const docs = mine.filter((o) => o.type === "document").length;
          const projects = mine.filter((o) => o.type === "project").length;
          const waiting = items.filter((it) => belongsTo(it.obj, c.id)).length;
          return (
            <button key={c.id} className="soon" onClick={() => go("customers", c.id)}>
              <span className="wo-m">{c.title}</span>
              <span className="mute small">
                {[`${docs} document${docs === 1 ? "" : "s"}`, ecos ? `${ecos} change${ecos === 1 ? "" : "s"} from them` : "", projects ? `${projects} project${projects === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")}
              </span>
              {waiting > 0 && <span className="warn small">{waiting} thing{waiting === 1 ? "" : "s"} waiting on you</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Customer({ id }) {
  const { state, user, go, open, newDocument } = useApp();
  const c = state.objects[id];
  const all = Object.values(state.objects).filter((o) => !o.deleted && canRead(state, user, o) && belongsTo(o, id));
  const items = inboxItems(state, user).filter((it) => belongsTo(it.obj, id));
  const health = projectHealth(state, user, items);
  const t = today();
  const projects = all.filter((o) => o.type === "project").sort((a, b) => ((a.props.p_due || "9") < (b.props.p_due || "9") ? -1 : 1));
  const ecos = all.filter((o) => o.type === "eco").sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
  const fromThem = all.filter((o) => o.type === "document" && isPortal(state.users.find((u) => u.id === o.createdBy) || {}));
  const contracts = all.filter((o) => o.type === "document" && o.class === "c_contract");
  const rest = all.filter((o) => o.type === "document" && !contracts.includes(o) && !fromThem.includes(o) && !o.isTemplate);
  const portal = state.users.filter((u) => u.role === "portal" && u.customer === id).length;
  return (
    <div className="ibx-page">
      <button className="linkbtn" onClick={() => go("customers")}><ChevronLeft size={14} style={{ verticalAlign: -2 }} /> All customers</button>
      <div className="row between wrap" style={{ marginTop: 8 }}>
        <div>
          <h1 className="big" style={{ marginBottom: 4 }}>{c.title}</h1>
          <p className="sub" style={{ marginBottom: 0 }}>{portal ? `${portal} of their people can sign in to the customer portal.` : "Nobody from this customer uses the portal yet."}</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => open(id, "access")}><ExternalLink size={14} /> Customer record</button>
          <button className="btn p" onClick={() => newDocument({ props: { p_customer: [id] } })}><Plus size={14} /> Add a document</button>
        </div>
      </div>

      {items.length > 0 && (
        <section className="ibx-sec">
          <h2>Waiting on you</h2>
          <div className="wo-list">
            {items.map((it) => (
              <button key={it.key} className="soon" onClick={() => open(it.obj.id, it.action.kind === "release" ? "release" : it.action.tab)}>
                <span className="wo-m">{it.title}</span>
                <span className="teal small">{it.action.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {ecos.length > 0 && (
        <section className="ibx-sec">
          <h2>Changes they sent</h2>
          <div className="wo-list">
            {ecos.map((e) => (
              <button key={e.id} className="soon" onClick={() => open(e.id)}>
                <span className="wo-m">{e.props.p_econumber && !e.title.includes(e.props.p_econumber) ? `${e.props.p_econumber}: ` : ""}{e.title}</span>
                <span className="mute small">{e.props.p_ecodate ? `Dated ${fmtDate(e.props.p_ecodate)} · ` : ""}{(() => { const n = ((currentVersion(e) || {}).files || []).length; return `${n} file${n === 1 ? "" : "s"}`; })()}</span>
                <span className="row wrap" style={{ gap: 6 }}>
                  {revsUsing(state, e.id).map(({ doc, rev }) => <span key={doc.id + rev} className="chip teal" onClick={(ev) => { ev.stopPropagation(); open(doc.id, "files@" + rev); }}>In {doc.props.p_docnumber || doc.title} rev {rev}</span>)}
                  {revsUsing(state, e.id).length === 0 && <span className="chip">Not linked to a revision</span>}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {projects.length > 0 && (
        <section className="ibx-sec">
          <h2>Projects</h2>
          <div className="wo-list">
            {projects.map((p) => {
              const h = health.find((x) => x.p.id === p.id);
              if (h) return <ProjectCard key={p.id} h={h} />;
              return (
                <button key={p.id} className="soon" onClick={() => open(p.id)}>
                  <span className="wo-m">{p.title}</span>
                  <span className="mute small">{[p.props.p_status, p.props.p_due ? (p.props.p_due < t ? `Was due ${fmtDate(p.props.p_due)}` : `Due ${fmtDate(p.props.p_due)}`) : ""].filter(Boolean).join(" · ")}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {fromThem.length > 0 && (
        <section className="ibx-sec">
          <h2>Sent through the customer portal</h2>
          <div className="card tight"><ObjTable items={fromThem} onOpen={open} columns={["class", "modified"]} /></div>
        </section>
      )}

      {contracts.length > 0 && (
        <section className="ibx-sec">
          <h2>Contracts</h2>
          <div className="card tight"><ObjTable items={contracts} onOpen={open} columns={["state", "modified"]} /></div>
        </section>
      )}

      <section className="ibx-sec">
        <h2>Documents</h2>
        <DocList items={rest} empty="No other documents for this customer yet." />
      </section>
    </div>
  );
}
