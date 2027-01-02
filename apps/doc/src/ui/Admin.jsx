import React, { useState } from "react";
import { Plus, Download, Trash2 } from "lucide-react";
import { useApp, Modal, fmtDate, askBox } from "./common.jsx";

const askConfirm = (title, message) => askBox({ title, message, ok: "Yes", danger: true });
import { userName, retentionDue, uid, TEMPLATES, templateAdded, nextDocNumber } from "../core/vault.js";
import { describe } from "./Home.jsx";
import { useInstall } from "./Products.jsx";

const TABS = [
  ["structure", "Classes and properties"],
  ["workflows", "Workflows"],
  ["people", "People and groups"],
  ["portal", "Customer portal"],
  ["retention", "Retention"],
  ["audit", "Audit log"],
  ["settings", "Vault settings"],
];

export default function Admin({ tab }) {
  const { go } = useApp();
  const [inst] = useInstall();
  return (
    <div>
      <h1>Settings</h1>
      <p className="sub">Only admins see this. Changes apply to everyone in the vault.{inst && <> The license, database and email server are in <a href="/install/">Install settings</a>.</>}</p>
      <div className="tabs" style={{ padding: 0, marginBottom: 18 }}>
        {TABS.map(([k, l]) => <button key={k} className={"tab" + (tab === k ? " on" : "")} onClick={() => go("admin", k)}>{l}</button>)}
      </div>
      {tab === "structure" && <Structure />}
      {tab === "workflows" && <Workflows />}
      {tab === "people" && <>{inst && <StaffInvites />}<People /></>}
      {tab === "portal" && <CustomerPortal />}
      {tab === "retention" && <Retention />}
      {tab === "audit" && <Audit />}
      {tab === "settings" && <VaultSettings />}
    </div>
  );
}

// ---------------------------------------------------------------------------
function Structure() {
  const { state } = useApp();
  const [cls, setCls] = useState(null);
  const [prop, setProp] = useState(null);
  const [type, setType] = useState(null);
  const [scheme, setScheme] = useState(null);
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <div className="card">
        <div className="row between"><h2>Classes</h2><button className="btn sm" onClick={() => setCls({ type: "document", props: [], required: [] })}><Plus size={13} /> New class</button></div>
        <p className="small mute" style={{ marginTop: -6 }}>A class says what kind of document something is, which details it has, and which workflow it follows.</p>
        {state.objectTypes.map((t) => (
          <div key={t.id} style={{ marginBottom: 10 }}>
            <div className="small mute">{t.plural}</div>
            {state.classes.filter((c) => c.type === t.id).map((c) => (
              <div key={c.id} className="row between" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => setCls(c)}>
                <span>{c.name}</span>
                <span className="small mute">{c.controlled ? `Numbered ${(state.numbering || []).find((n) => n.id === c.numbering)?.prefix || ""} · revisions · ` : ""}{c.props.length} details{c.workflow ? " · " + state.workflows.find((w) => w.id === c.workflow)?.name : ""}{c.retention ? ` · keep ${c.retention.years} years` : ""}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row between"><h2>Document numbering</h2><button className="btn sm" onClick={() => setScheme({ digits: 5, start: 1 })}><Plus size={13} /> New numbering</button></div>
          <p className="small mute" style={{ marginTop: -6 }}>Controlled documents get the next free number from their class's numbering: the prefix, then the number padded to its digits.</p>
          {(state.numbering || []).map((n) => (
            <div key={n.id} className="row between" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => setScheme(n)}>
              <span>{n.name}</span>
              <span className="small mute">Next: <b>{nextDocNumber(state, n.id)}</b> · used by {state.classes.filter((c) => c.numbering === n.id).map((c) => c.name).join(", ") || "no class yet"}</span>
            </div>
          ))}
        </div>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="row between"><h2>Properties</h2><button className="btn sm" onClick={() => setProp({ type: "text" })}><Plus size={13} /> New property</button></div>
          {state.props.map((p) => (
            <div key={p.id} className="row between" style={{ padding: "6px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => setProp(p)}>
              <span>{p.name}</span>
              <span className="small mute">{p.type === "lookup" ? `Points to ${state.objectTypes.find((t) => t.id === p.lookup)?.plural.toLowerCase()}` : p.type === "choice" ? `Choice: ${(p.options || []).slice(0, 3).join(", ")}${(p.options || []).length > 3 ? "…" : ""}` : p.type}</span>
            </div>
          ))}
        </div>
        <div className="card">
          <div className="row between"><h2>Object types</h2><button className="btn sm" onClick={() => setType({})}><Plus size={13} /> New type</button></div>
          <p className="small mute" style={{ marginTop: -6 }}>Things documents can be linked to, like customers and projects. Each type gets its own list.</p>
          {state.objectTypes.map((t) => <div key={t.id} className="row between" style={{ padding: "6px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => setType(t)}><span>{t.name}</span><span className="small mute">{t.hasFiles ? "Has files" : "No files"}</span></div>)}
        </div>
      </div>
      {cls && <ClassEditor c={cls} onClose={() => setCls(null)} />}
      {prop && <PropEditor p={prop} onClose={() => setProp(null)} />}
      {type && <TypeEditor t={type} onClose={() => setType(null)} />}
      {scheme && <SchemeEditor n={scheme} onClose={() => setScheme(null)} />}
    </div>
  );
}

function SchemeEditor({ n, onClose }) {
  const { run } = useApp();
  const [v, setV] = useState({ name: n.name || "", prefix: n.prefix || "", digits: n.digits || 5, start: n.start || 1 });
  const set = (k, x) => setV((o) => ({ ...o, [k]: x }));
  const sample = (v.prefix || "PREFIX-") + String(Math.max(1, Number(v.start) || 1)).padStart(Math.max(1, Math.min(10, Number(v.digits) || 1)), "0");
  return (
    <Modal title={n.id ? `Numbering: ${n.name}` : "New numbering"} onClose={onClose}>
      <div className="kv">
        <label>Name</label><input value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Drawings" autoFocus />
        <label>Prefix</label><input value={v.prefix} onChange={(e) => set("prefix", e.target.value)} placeholder="DWG-" />
        <label>Digits</label><input type="number" min="1" max="10" value={v.digits} onChange={(e) => set("digits", e.target.value)} style={{ width: 90 }} />
        <label>Start at</label><input type="number" min="1" value={v.start} onChange={(e) => set("start", e.target.value)} style={{ width: 140 }} />
        <label>Looks like</label><span><b>{sample}</b> <span className="small mute">If numbers with this prefix are already in the vault, it carries on after the highest one.</span></span>
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={async () => { try { await run("saveNumbering", { id: n.id, ...v }, "Numbering saved."); onClose(); } catch { /* shown already */ } }}>Save</button>
      </div>
    </Modal>
  );
}

function ClassEditor({ c, onClose }) {
  const { state, run } = useApp();
  const [v, setV] = useState({ ...c, keywords: c.keywords || "", retention: c.retention || null, defaultAcl: c.defaultAcl || null });
  const set = (k, x) => setV((o) => ({ ...o, [k]: x }));
  const toggle = (pid) => set("props", v.props.includes(pid) ? v.props.filter((x) => x !== pid) : [...v.props, pid]);
  const toggleReq = (pid) => set("required", v.required.includes(pid) ? v.required.filter((x) => x !== pid) : [...v.required, pid]);
  const dateProps = state.props.filter((p) => p.type === "date" && v.props.includes(p.id));
  return (
    <Modal title={c.id ? `Class: ${c.name}` : "New class"} onClose={onClose} wide>
      <div className="kv">
        <label>Name</label><input value={v.name || ""} onChange={(e) => set("name", e.target.value)} />
        <label>For</label>
        <select value={v.type} onChange={(e) => set("type", e.target.value)} disabled={!!c.id}>{state.objectTypes.map((t) => <option key={t.id} value={t.id}>{t.plural}</option>)}</select>
        {v.type === "document" && <>
          <label>Numbered, with revisions</label>
          <div>
            <label className="check"><input type="checkbox" checked={!!v.controlled} disabled={!!c.id && Object.values(state.objects).some((o) => o.classId === c.id)} onChange={(e) => setV((o) => ({ ...o, controlled: e.target.checked, numbering: o.numbering || (state.numbering || [])[0]?.id, props: e.target.checked ? [...new Set(["p_docnumber", "p_revision", ...o.props])] : o.props }))} /> Controlled: the system gives each document a number, and it's released revision by revision (A, B, C…) with approvals</label>
            {v.controlled && (
              <select value={v.numbering || ""} onChange={(e) => set("numbering", e.target.value)} style={{ width: "auto", marginTop: 6 }}>
                {(state.numbering || []).map((n) => <option key={n.id} value={n.id}>{n.name} ({n.prefix}…)</option>)}
              </select>
            )}
          </div>
        </>}
        {!v.controlled && <><label>Workflow</label>
        <select value={v.workflow || ""} onChange={(e) => set("workflow", e.target.value || null)}>
          <option value="">None</option>
          {state.workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select></>}
        <label>Words that point to it</label><input value={v.keywords} onChange={(e) => set("keywords", e.target.value)} placeholder="Used to suggest this class for new files" />
        <label>Keep for</label>
        <div className="row wrap">
          <input type="number" min="0" max="100" value={v.retention ? v.retention.years : ""} onChange={(e) => set("retention", e.target.value ? { ...(v.retention || { basis: "created", action: "review" }), years: Number(e.target.value) } : null)} style={{ width: 80 }} placeholder="Years" />
          {v.retention && (
            <>
              <span className="small mute">years after</span>
              <select value={v.retention.basis} onChange={(e) => set("retention", { ...v.retention, basis: e.target.value })} style={{ width: "auto" }}>
                <option value="created">it's added</option>
                {dateProps.map((p) => <option key={p.id} value={p.id}>its {p.name.toLowerCase()}</option>)}
              </select>
              <span className="small mute">then</span>
              <select value={v.retention.action} onChange={(e) => set("retention", { ...v.retention, action: e.target.value })} style={{ width: "auto" }}>
                <option value="review">ask an admin to review it</option>
                <option value="archive">archive it</option>
              </select>
            </>
          )}
        </div>
        <label>Who can see it</label>
        <select value={v.defaultAcl ? "restricted" : "everyone"} onChange={(e) => set("defaultAcl", e.target.value === "everyone" ? null : { read: ["role:admin"], edit: ["role:admin"] })}>
          <option value="everyone">Everyone</option>
          <option value="restricted">Only admins{state.groups.length ? " and chosen groups" : ""}</option>
        </select>
        {!v.controlled && <><label>Customer portal</label>
        <label className="check"><input type="checkbox" checked={!!v.portalUpload} disabled={!v.props.includes("p_customer")} onChange={(e) => set("portalUpload", e.target.checked)} /> People in the customer portal can send this kind of document{!v.props.includes("p_customer") ? " (add the Customer detail first)" : ""}</label></>}
        {v.defaultAcl && (
          <>
            <label>Groups that can see it</label>
            <div className="row wrap">{state.groups.map((g) => <label key={g.id} className="check"><input type="checkbox" checked={v.defaultAcl.read.includes("group:" + g.id)} onChange={(e) => { const p = "group:" + g.id; const read = e.target.checked ? [...v.defaultAcl.read, p] : v.defaultAcl.read.filter((x) => x !== p); set("defaultAcl", { read, edit: read }); }} /> {g.name}</label>)}</div>
          </>
        )}
      </div>
      <h3 style={{ marginTop: 18 }}>Details on this class</h3>
      <div className="grid g3" style={{ gap: 6 }}>
        {state.props.map((p) => (
          <div key={p.id} className="row" style={{ gap: 6 }}>
            <label className="check"><input type="checkbox" checked={v.props.includes(p.id)} onChange={() => toggle(p.id)} /> {p.name}</label>
            {v.props.includes(p.id) && <label className="check small mute"><input type="checkbox" checked={v.required.includes(p.id)} onChange={() => toggleReq(p.id)} /> needed</label>}
          </div>
        ))}
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={async () => { await run("saveClass", v, "Class saved."); onClose(); }}>Save class</button>
      </div>
    </Modal>
  );
}

function PropEditor({ p, onClose }) {
  const { state, run } = useApp();
  const [v, setV] = useState({ ...p, options: (p.options || []).join("\n") });
  const set = (k, x) => setV((o) => ({ ...o, [k]: x }));
  return (
    <Modal title={p.id ? `Property: ${p.name}` : "New property"} onClose={onClose}>
      <div className="kv">
        <label>Name</label><input value={v.name || ""} onChange={(e) => set("name", e.target.value)} />
        <label>Kind</label>
        <select value={v.type} onChange={(e) => set("type", e.target.value)} disabled={!!p.id}>
          <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option>
          <option value="choice">Choice from a list</option><option value="lookup">Link to another object</option><option value="user">Person</option><option value="bool">Yes or no</option>
        </select>
        {v.type === "choice" && (<><label>Choices, one a line</label><textarea rows={5} value={v.options} onChange={(e) => set("options", e.target.value)} /></>)}
        {v.type === "lookup" && (
          <>
            <label>Points to</label>
            <select value={v.lookup || ""} onChange={(e) => set("lookup", e.target.value)}><option value="">Pick…</option>{state.objectTypes.map((t) => <option key={t.id} value={t.id}>{t.plural}</option>)}</select>
            <label>More than one</label><label className="check"><input type="checkbox" checked={!!v.multi} onChange={(e) => set("multi", e.target.checked)} /> Allow several</label>
          </>
        )}
        {v.type === "number" && (<><label>Unit</label><select value={v.unit || ""} onChange={(e) => set("unit", e.target.value)}><option value="">None</option><option value="USD">US dollars</option></select></>)}
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={async () => { await run("saveProperty", { ...v, options: String(v.options || "").split("\n") }, "Property saved."); onClose(); }}>Save property</button>
      </div>
    </Modal>
  );
}

function TypeEditor({ t, onClose }) {
  const { run } = useApp();
  const [v, setV] = useState({ ...t });
  return (
    <Modal title={t.id ? `Object type: ${t.name}` : "New object type"} onClose={onClose}>
      <div className="kv">
        <label>Name</label><input value={v.name || ""} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Equipment" />
        <label>Plural</label><input value={v.plural || ""} onChange={(e) => setV({ ...v, plural: e.target.value })} placeholder="Equipment" />
        {!t.id && (<><label>Files</label><label className="check"><input type="checkbox" checked={!!v.hasFiles} onChange={(e) => setV({ ...v, hasFiles: e.target.checked })} /> Each one holds files</label></>)}
      </div>
      <p className="small mute">A new type gets its own list under Documents. Add a property that links to it so documents can point at it.</p>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={async () => { await run("saveObjectType", v, "Saved."); onClose(); }}>Save</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
function Workflows() {
  const { state } = useApp();
  const [edit, setEdit] = useState(null);
  return (
    <div>
      <div className="row between" style={{ marginBottom: 12 }}>
        <p className="small mute" style={{ margin: 0 }}>A workflow is the states a document moves through, and who may move it. A locked state stops edits. A signature step asks for an electronic signature.</p>
        <button className="btn sm" onClick={() => setEdit({ name: "", states: [{ name: "Draft", color: "#8A96A8" }, { name: "Approved", color: "#2BC4B0", locked: true }], transitions: [] })}><Plus size={13} /> New workflow</button>
      </div>
      <div className="grid g3">
        {state.workflows.map((w) => (
          <div key={w.id} className="card" style={{ cursor: "pointer" }} onClick={() => setEdit(w)}>
            <h3>{w.name}</h3>
            <div className="row wrap" style={{ gap: 5 }}>{w.states.map((s) => <span key={s.id} className="chip"><i style={{ background: s.color }} />{s.name}</span>)}</div>
            <div className="small mute" style={{ marginTop: 8 }}>{w.transitions.length} steps · {w.transitions.filter((t) => t.signature).length} with signatures</div>
          </div>
        ))}
      </div>
      {edit && <WorkflowEditor w={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function WorkflowEditor({ w, onClose }) {
  const { run } = useApp();
  const [name, setName] = useState(w.name);
  const [states, setStates] = useState(w.states.map((s) => ({ ...s, id: s.id || uid("st") })));
  const [trs, setTrs] = useState(w.transitions.map((t) => ({ ...t })));
  const setS = (i, k, x) => setStates((a) => a.map((s, j) => (j === i ? { ...s, [k]: x } : s)));
  const setT = (i, k, x) => setTrs((a) => a.map((s, j) => (j === i ? { ...s, [k]: x } : s)));
  const save = async () => {
    await run("saveWorkflow", { id: w.id, name, states, transitions: trs }, "Workflow saved.");
    onClose();
  };
  return (
    <Modal title={w.id ? `Workflow: ${w.name}` : "New workflow"} onClose={onClose} wide>
      <div className="kv" style={{ marginBottom: 14 }}><label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} /></div>
      <h3>States</h3>
      {states.map((s, i) => (
        <div key={s.id} className="row wrap" style={{ marginBottom: 6 }}>
          <input type="color" value={s.color || "#8A96A8"} onChange={(e) => setS(i, "color", e.target.value)} style={{ width: 40, padding: 2 }} aria-label="Color" />
          <input value={s.name} onChange={(e) => setS(i, "name", e.target.value)} style={{ width: 180 }} />
          <label className="check small"><input type="checkbox" checked={!!s.locked} onChange={(e) => setS(i, "locked", e.target.checked)} /> Locked</label>
          <label className="check small"><input type="checkbox" checked={!!s.requireAck} onChange={(e) => setS(i, "requireAck", e.target.checked)} /> Everyone must read it</label>
          {states.length > 2 && <button className="iconbtn" onClick={() => { setStates(states.filter((_, j) => j !== i)); setTrs(trs.filter((t) => t.from !== s.id && t.to !== s.id)); }} aria-label="Remove state"><Trash2 size={14} /></button>}
        </div>
      ))}
      <button className="btn sm" onClick={() => setStates([...states, { id: uid("st"), name: "", color: "#7AA7FF" }])}><Plus size={13} /> Add state</button>
      <h3 style={{ marginTop: 18 }}>Steps between states</h3>
      {trs.map((t, i) => (
        <div key={i} className="card" style={{ padding: 10, marginBottom: 8 }}>
          <div className="row wrap">
            <input value={t.name} onChange={(e) => setT(i, "name", e.target.value)} placeholder="Step name, like Approve" style={{ width: 200 }} />
            <select value={t.from} onChange={(e) => setT(i, "from", e.target.value)} style={{ width: "auto" }}>{states.map((s) => <option key={s.id} value={s.id}>{s.name || "(unnamed)"}</option>)}</select>
            <span className="mute">to</span>
            <select value={t.to} onChange={(e) => setT(i, "to", e.target.value)} style={{ width: "auto" }}>{states.map((s) => <option key={s.id} value={s.id}>{s.name || "(unnamed)"}</option>)}</select>
            <button className="iconbtn" onClick={() => setTrs(trs.filter((_, j) => j !== i))} aria-label="Remove step"><Trash2 size={14} /></button>
          </div>
          <div className="row wrap small" style={{ marginTop: 6 }}>
            <label className="check"><input type="checkbox" checked={t.assign === "approvers"} onChange={(e) => setT(i, "assign", e.target.checked ? "approvers" : null)} /> Ask approvers to review</label>
            <label className="check"><input type="checkbox" checked={!!t.approverOnly} onChange={(e) => setT(i, "approverOnly", e.target.checked)} /> Only approvers</label>
            <label className="check"><input type="checkbox" checked={!!t.adminOnly} onChange={(e) => setT(i, "adminOnly", e.target.checked)} /> Only admins</label>
            <label className="check"><input type="checkbox" checked={!!t.needsComment} onChange={(e) => setT(i, "needsComment", e.target.checked)} /> Needs a comment</label>
            <label className="check"><input type="checkbox" checked={!!t.signature} onChange={(e) => setT(i, "signature", e.target.checked ? "Approved" : null)} /> Needs a signature</label>
            {t.signature && <input value={t.signature} onChange={(e) => setT(i, "signature", e.target.value)} placeholder="Meaning, like Approved" style={{ width: 170 }} />}
          </div>
        </div>
      ))}
      <button className="btn sm" onClick={() => setTrs([...trs, { name: "", from: states[0].id, to: states[1].id }])}><Plus size={13} /> Add step</button>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={save}>Save workflow</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// On a private install there's no threadwire.ai to sign up at, so admins invite
// their own staff here. The invite email links back to this site.
async function inviteApi(url, method = "GET", body) {
  const r = await fetch(url, { method, credentials: "include", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const d = j.detail; throw new Error(typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => (x && x.msg) || "").join(" ") : "That didn't work."); }
  return j;
}
function StaffInvites() {
  const { say } = useApp();
  const [list, setList] = useState(null);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState(null);
  const load = () => inviteApi("/api/invites").then(setList).catch((e) => say(e.message, true));
  React.useEffect(() => { load(); }, []);
  const invite = async () => {
    try {
      const r = await inviteApi("/api/invites", "POST", { email: email.trim() });
      setLink(r.emailed ? null : { email: email.trim(), url: r.invite_url });
      say(r.emailed ? `Invite sent to ${email.trim()}.` : "Invite made. Email isn't set up, so copy the link below and send it yourself.");
      setEmail(""); load();
    } catch (e) { say(e.message, true); }
  };
  const pending = (list || []).filter((i) => i.status === "pending");
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Invite your staff</h2>
      <p className="small mute" style={{ marginTop: -6 }}>Each person gets an email to set a password and two-step sign-in. Invites last 7 days.</p>
      <div className="row">
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@yourcompany.com" onKeyDown={(e) => e.key === "Enter" && email.trim() && invite()} />
        <button className="btn p" disabled={!email.trim()} onClick={invite}>Invite</button>
      </div>
      {link && <div className="banner teal" style={{ marginTop: 10, wordBreak: "break-all" }}>Link for {link.email}: {link.url}</div>}
      {pending.map((i) => (
        <div key={i.id} className="row between" style={{ padding: "7px 0", borderTop: "1px solid var(--line)", marginTop: 8 }}>
          <span>{i.email} <span className="small mute">invited {fmtDate(i.created_at)}</span></span>
          <button className="btn g sm" onClick={async () => { try { await inviteApi("/api/invites/" + i.id, "DELETE"); say("Invite withdrawn."); load(); } catch (e) { say(e.message, true); } }}>Withdraw</button>
        </div>
      ))}
    </div>
  );
}

function People() {
  const { state, run, vault } = useApp();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [group, setGroup] = useState(null);
  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <div className="card">
        <h2>People</h2>
        {vault.mode === "server" && <p className="small mute" style={{ marginTop: -6 }}>People in your Threadwire organization are added the first time they open Docs. You can add them ahead of time to put them in groups.</p>}
        {state.users.filter((u) => u.role !== "portal").map((u) => (
          <div key={u.id} className="row between" style={{ padding: "7px 0", borderTop: "1px solid var(--line)" }}>
            <span>{u.name} <span className="small mute">{u.id}</span></span>
            <select value={u.role} onChange={(e) => run("saveUser", { id: u.id, name: u.name, role: e.target.value }, "Saved.")} style={{ width: "auto" }}>
              <option value="member">Member</option><option value="admin">Admin</option>
            </select>
          </div>
        ))}
        <div className="row" style={{ marginTop: 12 }}>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" />
          <button className="btn" disabled={!email.trim()} onClick={async () => { await run("saveUser", { id: email, name, role: "member" }, "Added."); setEmail(""); setName(""); }}>Add</button>
        </div>
      </div>
      <div className="card">
        <div className="row between"><h2>Groups</h2><button className="btn sm" onClick={() => setGroup({ name: "", members: [] })}><Plus size={13} /> New group</button></div>
        <p className="small mute" style={{ marginTop: -6 }}>Approvers can approve and sign. Groups can also be given access to classes or single documents.</p>
        {state.groups.map((g) => (
          <div key={g.id} style={{ padding: "8px 0", borderTop: "1px solid var(--line)", cursor: "pointer" }} onClick={() => setGroup(g)}>
            <div>{g.name}</div>
            <div className="small mute">{g.members.map((m) => userName(state, m)).join(", ") || "Nobody yet"}</div>
          </div>
        ))}
      </div>
      {group && (
        <Modal title={group.id ? `Group: ${group.name}` : "New group"} onClose={() => setGroup(null)}>
          <GroupForm g={group} onClose={() => setGroup(null)} />
        </Modal>
      )}
    </div>
  );
}

function GroupForm({ g, onClose }) {
  const { state, run } = useApp();
  const [name, setName] = useState(g.name);
  const [members, setMembers] = useState(g.members);
  return (
    <div>
      <div className="kv">
        <label>Name</label><input value={name} onChange={(e) => setName(e.target.value)} />
        <label>Members</label>
        <div className="row wrap">{state.users.filter((u) => u.role !== "portal").map((u) => <label key={u.id} className="check"><input type="checkbox" checked={members.includes(u.id)} onChange={(e) => setMembers(e.target.checked ? [...members, u.id] : members.filter((x) => x !== u.id))} /> {u.name}</label>)}</div>
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={async () => { await run("saveGroup", { id: g.id, name, members }, "Group saved."); onClose(); }}>Save</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
function Retention() {
  const { state, run, open } = useApp();
  const [last, setLast] = useState(null);
  const today = new Date().toISOString().slice(0, 10);
  const rows = Object.values(state.objects).filter((o) => !o.deleted).map((o) => ({ o, due: retentionDue(state, o) })).filter((x) => x.due).sort((a, b) => (a.due < b.due ? -1 : 1));
  return (
    <div>
      <div className="row between" style={{ marginBottom: 12 }}>
        <p className="small mute" style={{ margin: 0 }}>Each class says how long its documents are kept. When that time is up, a document is archived or an admin is asked whether to keep it. Documents on legal hold are never touched.</p>
        <button className="btn p" onClick={async () => setLast(await run("runRetention", {}, "Retention checked."))}>Check retention now</button>
      </div>
      {last && <div className="banner teal" style={{ marginBottom: 12 }}>{last.results.length ? `${last.results.filter((r) => r.action === "archived").length} archived, ${last.results.filter((r) => r.action === "review").length} sent for review.` : "Nothing had reached the end of its retention period."}</div>}
      <div className="card tight">
        <table className="list">
          <thead><tr><th>Document</th><th>Class</th><th>Keep until</th><th></th></tr></thead>
          <tbody>
            {rows.slice(0, 200).map(({ o, due }) => (
              <tr key={o.id} className="click" onClick={() => open(o.id)}>
                <td>{o.title}</td>
                <td className="mute small">{state.classes.find((c) => c.id === o.classId)?.name}</td>
                <td className="small">{fmtDate(due)}</td>
                <td>{o.retention?.hold ? <span className="chip red">Legal hold</span> : o.archived ? <span className="chip amber">Archived</span> : due <= today ? <span className="chip amber">Due</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Audit() {
  const { state, open } = useApp();
  const [q, setQ] = useState("");
  const rows = [...state.audit].reverse().filter((a) => !q || `${userName(state, a.by)} ${a.action} ${a.title || ""} ${a.detail}`.toLowerCase().includes(q.toLowerCase()));
  const csv = () => {
    const esc = (x) => `"${String(x ?? "").replace(/"/g, '""')}"`;
    const lines = [["When", "Who", "Action", "Document", "Detail"].join(",")].concat(rows.map((a) => [a.at, userName(state, a.by), a.action, a.title, a.detail].map(esc).join(",")));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const el = document.createElement("a");
    el.href = url;
    el.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    el.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return (
    <div>
      <div className="row" style={{ marginBottom: 12 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by person, action or document" />
        <button className="btn" onClick={csv}><Download size={14} /> Export CSV</button>
      </div>
      <div className="card tight">
        <table className="list">
          <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
          <tbody>
            {rows.slice(0, 400).map((a) => (
              <tr key={a.id} className={a.objectId && state.objects[a.objectId] ? "click" : ""} onClick={() => a.objectId && state.objects[a.objectId] && open(a.objectId)}>
                <td className="small mute" style={{ whiteSpace: "nowrap" }}>{fmtDate(a.at, true)}</td>
                <td className="small">{userName(state, a.by)}</td>
                <td className="small">{describe(a)} {a.title ? <b style={{ fontWeight: 500 }}>{a.title}</b> : null}{a.detail ? <span className="mute"> · {a.detail}</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > 400 && <div className="small mute" style={{ padding: 12 }}>Showing the latest 400. Export to see all {rows.length}.</div>}
      </div>
    </div>
  );
}

function VaultSettings() {
  const { state, run } = useApp();
  const [name, setName] = useState(state.name);
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <div className="kv">
        <label>Vault name</label>
        <div className="row"><input value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" onClick={() => run("saveSettings", { name }, "Saved.")}>Save</button></div>
        <label>Duplicate check</label>
        <label className="check"><input type="checkbox" checked={state.settings.duplicateDetection} onChange={(e) => run("saveSettings", { duplicateDetection: e.target.checked }, "Saved.")} /> Warn when the same file is added twice</label>
        <label>AI suggestions</label>
        <label className="check"><input type="checkbox" checked={state.settings.aiSuggestions} onChange={(e) => run("saveSettings", { aiSuggestions: e.target.checked }, "Saved.")} /> Fill in class and details from a new file's text</label>
      </div>
      <h2 style={{ marginTop: 24 }}>Ready-made setups</h2>
      <p className="small mute" style={{ marginTop: -6 }}>Each one adds object types, classes, a workflow and views that you can rename or change afterwards. Nothing you already have is changed.</p>
      {Object.entries(TEMPLATES).map(([k, t]) => (
        <div key={k} className="row between" style={{ padding: "10px 0", borderTop: "1px solid var(--line)", gap: 14, alignItems: "start" }}>
          <div><div>{t.name}</div><div className="small mute">{t.summary}</div></div>
          {templateAdded(state, k) ? <span className="chip teal">Added</span> : <button className="btn sm" onClick={() => run("addTemplate", { template: k }, `${t.name} added. Find it under New and in Reports.`)}>Add</button>}
        </div>
      ))}
    </div>
  );
}


// ---- customer portal --------------------------------------------------------
// People from your own customers, each tied to one customer record. They see
// only what you share with that customer, must use two-step sign-in and don't
// count toward your Threadwire plan.
const api = async (url, method = "GET", body) => {
  const r = await fetch(url, { method, credentials: "include", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || "That didn't work.");
  return j;
};

function CustomerPortal() {
  const { state, vault, say } = useApp();
  const customers = Object.values(state.objects).filter((o) => o.type === "customer" && !o.deleted && !o.isTemplate).sort((a, b) => a.title.localeCompare(b.title));
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [email, setEmail] = useState("");
  const [cust, setCust] = useState("");
  const [busy, setBusy] = useState(false);
  const server = vault.mode === "server";
  const shared = (cid) => Object.values(state.objects).filter((o) => o.portal && !o.deleted && (o.props.p_customer || []).length === 1 && o.props.p_customer[0] === cid).length;

  const load = React.useCallback(async () => {
    if (!server) {
      setData({ people: state.users.filter((u) => u.role === "portal").map((u) => ({ id: u.id, email: u.id, full_name: u.name, active: true, two_step: true, customer_id: u.customer, customer_name: state.objects[u.customer]?.title })), invites: [] });
      return;
    }
    try { setData(await api("/api/portal/people")); setErr(""); } catch (e) { setErr(e.message); }
  }, [server, state.users]); // eslint-disable-line
  React.useEffect(() => { load(); }, [load]);

  const invite = async () => {
    if (!server) return say("Invites go out by email once you're signed in to Threadwire. In this demo, switch to Dana Whitfield from your name menu to see the portal.", true);
    setBusy(true);
    try {
      const r = await api("/api/portal/invites", "POST", { email: email.trim(), customer_id: cust });
      say(r.emailed ? "Invite sent. They'll accept the terms and set up two-step sign-in." : "Invite made, but the email didn't go out. Copy the link from the list.");
      setEmail("");
      await load();
    } catch (e) { say(e.message, true); }
    finally { setBusy(false); }
  };
  const act = async (fn, msg) => { try { await fn(); say(msg); await load(); } catch (e) { say(e.message, true); } };

  const byCustomer = customers.map((c) => ({
    c,
    people: (data?.people || []).filter((p) => p.customer_id === c.id),
    invites: (data?.invites || []).filter((p) => p.customer_id === c.id),
  }));

  return (
    <div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h2>Invite someone from a customer</h2>
        <p className="small mute" style={{ marginTop: -6 }}>
          They see only what you share with their company, and can send you drawings and BOMs. Every portal login needs two-step sign-in, and portal people are free: they don't count toward your plan.
        </p>
        <div className="row wrap" style={{ gap: 8 }}>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their work email" style={{ flex: "1 1 220px" }} />
          <select value={cust} onChange={(e) => setCust(e.target.value)} style={{ flex: "1 1 200px" }}>
            <option value="">Which customer?</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <button className="btn p" disabled={busy || !cust || !/^\S+@\S+\.\S+$/.test(email.trim())} onClick={invite}>{busy ? "Sending…" : "Send invite"}</button>
        </div>
        {!customers.length && <p className="small mute">Add your customers first, under New › Customer.</p>}
        {err && <p className="small" style={{ color: "var(--red)" }}>{err}</p>}
      </div>
      {byCustomer.filter((x) => x.people.length || x.invites.length || shared(x.c.id)).map(({ c, people, invites }) => (
        <div key={c.id} className="card tight" style={{ marginBottom: 12 }}>
          <div className="row between"><b>{c.title}</b><span className="small mute">{shared(c.id)} shared {shared(c.id) === 1 ? "record" : "records"}</span></div>
          {people.map((p) => (
            <div key={p.id} className="row between" style={{ padding: "8px 0", borderTop: "1px solid var(--line)", gap: 10 }}>
              <span>{p.full_name || p.email} <span className="small mute">{p.email}</span>
                {" "}{p.active ? <span className="chip teal">Active</span> : <span className="chip red">Turned off</span>}
                {" "}{p.two_step ? <span className="chip">Two-step on</span> : <span className="chip amber">Two-step not set up yet</span>}
              </span>
              {server && (
                <span className="row" style={{ gap: 6 }}>
                  {p.two_step && <button className="btn g sm" onClick={async () => { if (await askConfirm(`Reset two-step sign-in for ${p.full_name || p.email}?`, "They're signed out and set it up again the next time they sign in.")) act(() => api(`/api/admin/members/${encodeURIComponent(p.id)}/reset-two-step`, "POST"), "Two-step sign-in reset."); }}>Reset two-step</button>}
                  <button className={"btn sm" + (p.active ? " d" : "")} onClick={async () => {
                    if (p.active && !(await askConfirm(`Turn off ${p.full_name || p.email}?`, "They're signed out right away and can't sign in until you turn them back on."))) return;
                    act(() => api(`/api/portal/people/${encodeURIComponent(p.id)}/active`, "POST", { active: !p.active }), p.active ? "Turned off." : "Turned back on.");
                  }}>{p.active ? "Turn off" : "Turn on"}</button>
                </span>
              )}
            </div>
          ))}
          {invites.map((iv) => (
            <div key={iv.id} className="row between" style={{ padding: "8px 0", borderTop: "1px solid var(--line)" }}>
              <span>{iv.email} <span className="chip">Invited, expires {fmtDate(iv.expires_at)}</span></span>
              <button className="btn g sm" onClick={() => act(() => api(`/api/portal/invites/${encodeURIComponent(iv.id)}`, "DELETE"), "Invite cancelled.")}>Cancel invite</button>
            </div>
          ))}
          {!people.length && !invites.length && <div className="small mute" style={{ paddingTop: 8, borderTop: "1px solid var(--line)" }}>Nobody from {c.title} is in the portal yet.</div>}
        </div>
      ))}
      <p className="small mute">To share a drawing, BOM or shipment record, open it and turn on <b>Share in customer portal</b>. It must name exactly one customer, so one customer never sees another's files.</p>
    </div>
  );
}
