// The panel for a controlled document: a system number, lettered revisions,
// and per revision its files, its customer ECOs, its release and how it all
// connects (the Ontology tab).
import React, { useEffect, useMemo, useState } from "react";
import { X, Star, Upload, Send, ShieldCheck, CheckCircle2, XCircle, Undo2, GitBranch, Paperclip, FileText, Trash2, UserPlus, Network, PenLine } from "lucide-react";
import { useApp, Modal, PropValue, FileBadge, fmtDate, ago, size, useAsync, askBox } from "./common.jsx";
import { userName, canEdit, isAdmin, effectiveAcl, currentVersion, getClass, REV_STATES, nextLetter, ontology, contractFor, customersOf, approverIds, latestRev } from "../core/vault.js";
import { readFile } from "../core/extract.js";
import { DownloadButton, Details, Comments, Access, AuditTrail, NewEco } from "./ObjectPanel.jsx";

const TABS = [
  ["files", "Files"],
  ["release", "Release"],
  ["ontology", "Ontology"],
  ["details", "Details"],
  ["comments", "Comments"],
  ["access", "Access and sharing"],
  ["history", "History"],
];

function RevChip({ rev }) {
  const st = REV_STATES[rev.state];
  return <span className="chip" style={{ borderColor: st.color, color: st.color }}>{st.name}</span>;
}

const staff = (state) => state.users.filter((u) => u.role !== "portal");
const ecoName = (e) => (e ? e.props.p_econumber || e.title : "(removed)");

export default function Controlled({ id, onClose, initialTab }) {
  const { state, user, run, open } = useApp();
  const obj = state.objects[id];
  const last = latestRev(obj);
  const [letter, setLetter] = useState(last.letter);
  const rev = obj.revs.find((r) => r.letter === letter) || last;
  const waitingOnMe = (r) => r.state === "review" && (r.approvals || []).some((a) => a.user === user.id && !a.decision);
  const [tab, setTab] = useState(initialTab || (waitingOnMe(last) ? "release" : "files"));
  // A new revision, or a different document: show its newest revision.
  useEffect(() => { setLetter(latestRev(state.objects[id]).letter); }, [id, obj.revs.length]); // eslint-disable-line
  useEffect(() => { setTab(initialTab || (waitingOnMe(latestRev(state.objects[id])) ? "release" : "files")); }, [id]); // eslint-disable-line
  useEffect(() => {
    const k = (e) => e.key === "Escape" && !document.querySelector(".modal") && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const cls = getClass(state, obj.classId);
  const fav = (obj.favoritesBy || []).includes(user.id);
  const customer = customersOf(obj).map((c) => state.objects[c]).filter(Boolean)[0];
  const contract = contractFor(state, obj);
  const [revising, setRevising] = useState(false);
  const acl = effectiveAcl(state, obj);
  const mayRevise = !obj.deleted && last.state === "released" && (isAdmin(user) || obj.createdBy === user.id || (acl.edit || []).some((p) => p === "everyone" || p === "user:" + user.id || (p.startsWith("group:") && (state.groups.find((g) => "group:" + g.id === p)?.members || []).includes(user.id))));

  return (
    <>
      <div className="modal-bg" style={{ background: "var(--scrim)", zIndex: 39 }} onMouseDown={onClose} />
      <section className="panel" aria-label={obj.title}>
        <div className="panel-head">
          <FileBadge name={rev.files[0] && rev.files[0].name} type={obj.type} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="small mute" style={{ letterSpacing: ".02em" }}>{obj.props.p_docnumber}</div>
            <h2 style={{ margin: 0, wordBreak: "break-word" }}>{obj.title}</h2>
            <div className="row wrap small mute" style={{ gap: 8, marginTop: 4 }}>
              <span>{cls?.name}</span>
              {customer && <button className="chip" style={{ cursor: "pointer" }} onClick={() => open(customer.id)}>{customer.title}</button>}
              {obj.props.p_contractno && (contract
                ? <button className="chip" style={{ cursor: "pointer" }} onClick={() => open(contract.id)} title={contract.title}>Contract {obj.props.p_contractno}</button>
                : <span className="chip">Contract {obj.props.p_contractno}</span>)}
              {obj.props.p_owner && <span>Owner {userName(state, obj.props.p_owner)}</span>}
              {obj.portal && <span className="chip teal">In customer portal</span>}
              {obj.deleted && <span className="chip red">Deleted</span>}
            </div>
          </div>
          <button className="iconbtn" onClick={() => run("favorite", { id })} aria-label={fav ? "Remove from favorites" : "Add to favorites"}><Star size={18} fill={fav ? "var(--amber)" : "none"} color={fav ? "var(--amber)" : undefined} /></button>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>

        <div className="row wrap" style={{ padding: "10px 20px", borderBottom: "1px solid var(--line)", gap: 8 }}>
          <span className="small mute">Revisions</span>
          {obj.revs.map((r) => (
            <button key={r.letter} className={"btn sm" + (r.letter === rev.letter ? " p" : "")} onClick={() => setLetter(r.letter)} title={REV_STATES[r.state].name}>
              <b>{r.letter}</b>
              <span style={{ width: 8, height: 8, borderRadius: 4, background: REV_STATES[r.state].color, display: "inline-block" }} />
              <span className="small">{REV_STATES[r.state].name}</span>
            </button>
          ))}
          {mayRevise && <button className="btn sm" onClick={() => setRevising(true)}><GitBranch size={13} /> Start rev {nextLetter(last.letter)}</button>}
        </div>

        <div className="tabs">
          {TABS.map(([k, l]) => (
            <button key={k} className={"tab" + (tab === k ? " on" : "")} onClick={() => setTab(k)}>
              {l}{k === "files" ? ` (${rev.files.length})` : ""}{k === "release" && waitingOnMe(rev) ? " (you)" : ""}{k === "comments" && obj.comments.length ? ` (${obj.comments.length})` : ""}
            </button>
          ))}
        </div>
        <div className="panel-body">
          <RevBanner obj={obj} rev={rev} onTab={setTab} />
          {tab === "files" && <FilesTab obj={obj} rev={rev} />}
          {tab === "release" && <ReleaseTab obj={obj} rev={rev} />}
          {tab === "ontology" && <OntologyTab obj={obj} rev={rev} onRev={setLetter} onTab={setTab} />}
          {tab === "details" && <Details obj={obj} />}
          {tab === "comments" && <Comments obj={obj} />}
          {tab === "access" && <Access obj={obj} onClose={onClose} />}
          {tab === "history" && <AuditTrail obj={obj} />}
        </div>
      </section>
      {revising && <ReviseDialog obj={obj} onClose={() => setRevising(false)} />}
    </>
  );
}

// One line on where this revision stands and what happens next.
function RevBanner({ obj, rev, onTab }) {
  const { state, user } = useApp();
  const pending = (rev.approvals || []).filter((a) => !a.decision);
  let text = "";
  if (rev.state === "draft") text = canEdit(state, user, obj) ? `Rev ${rev.letter} is a draft. Add its files, then send it for release.` : `Rev ${rev.letter} is a draft.`;
  if (rev.state === "review") text = pending.some((a) => a.user === user.id) ? `Rev ${rev.letter} is waiting for your approval.` : `Rev ${rev.letter} is waiting on ${pending.map((a) => userName(state, a.user)).join(", ")}.`;
  if (rev.state === "released") text = `Rev ${rev.letter} was released ${fmtDate(rev.releasedAt)}. It's locked; start a new revision to change it.`;
  if (rev.state === "superseded") text = `Rev ${rev.letter} was replaced by rev ${rev.supersededBy || "a later one"} on ${fmtDate(rev.supersededAt)}.`;
  return (
    <div className={"banner" + (rev.state === "review" && pending.some((a) => a.user === user.id) ? " teal" : "")} style={{ marginBottom: 14 }}>
      <span style={{ width: 10, height: 10, borderRadius: 5, background: REV_STATES[rev.state].color, display: "inline-block", flex: "none" }} />
      <span style={{ flex: 1 }}>{text}{rev.customerRev ? ` Customer revision ${rev.customerRev}.` : ""}</span>
      {rev.state === "review" && pending.some((a) => a.user === user.id) && <button className="btn p sm" onClick={() => onTab("release")}>Review it</button>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Files: what this revision holds, which ECO each file belongs to, and the
// ECOs themselves.
function FilesTab({ obj, rev }) {
  const { state, user, run, vault, say, open } = useApp();
  const draft = rev.state === "draft" && canEdit(state, user, obj);
  const [shown, setShown] = useState(rev.files[0] ? rev.files[0].sha : null);
  const [adding, setAdding] = useState(false);
  const [newEco, setNewEco] = useState(false);
  const [info, setInfo] = useState(false);
  useEffect(() => { setShown(rev.files[0] ? rev.files[0].sha : null); }, [obj.id, rev.letter]); // eslint-disable-line
  const ecos = (rev.ecos || []).map((e) => state.objects[e]).filter(Boolean);
  const cs = customersOf(obj);
  const otherEcos = Object.values(state.objects)
    .filter((o) => o.type === "eco" && !o.deleted && !(rev.ecos || []).includes(o.id) && cs.length === 1 && customersOf(o).join() === cs[0])
    .sort((a, b) => (b.props.p_ecodate || b.createdAt).localeCompare(a.props.p_ecodate || a.createdAt));
  const file = rev.files.find((f) => f.sha === shown);
  const remove = async (f) => {
    if (await askBox({ title: "Remove this file?", message: `${f.name} comes off rev ${rev.letter}. Earlier revisions keep their copy.`, ok: "Remove" })) run("removeRevFile", { id: obj.id, rev: rev.letter, sha: f.sha }, "Removed.");
  };
  const unlink = async (e) => {
    if (await askBox({ title: "Unlink this ECO?", message: `${ecoName(e)} comes off rev ${rev.letter}, and its files here no longer point to it. The ECO stays in the vault.`, ok: "Unlink" })) run("linkRevEco", { id: obj.id, rev: rev.letter, eco: e.id, on: false }, "Unlinked.");
  };

  return (
    <div>
      <div className="kv" style={{ marginBottom: 14 }}>
        <label>Customer revision</label><span>{rev.customerRev || <span className="mute">Not given</span>}</span>
        <label>Why this revision</label><span>{rev.note || <span className="mute">{rev.basedOn ? "Not given" : "First revision"}</span>}</span>
        {rev.basedOn && <><label>Started from</label><span>Rev {rev.basedOn}</span></>}
      </div>
      {draft && <button className="btn g sm" style={{ marginTop: -8, marginBottom: 12 }} onClick={() => setInfo(true)}><PenLine size={13} /> Edit these</button>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row between">
          <h3 style={{ margin: 0 }}>Customer ECOs on rev {rev.letter}</h3>
          {draft && cs.length === 1 && <button className="btn sm" onClick={() => setNewEco(true)}><FileText size={13} /> Add the customer's ECO</button>}
        </div>
        {ecos.length === 0 && <p className="small mute" style={{ margin: "8px 0 0" }}>{rev.basedOn ? "No ECO is linked to this revision." : "None. A first revision usually has no ECO."}</p>}
        {ecos.map((e) => {
          const ev = currentVersion(e);
          const mine = rev.files.filter((f) => f.ecoId === e.id).length;
          return (
            <div key={e.id} style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
              <div className="row between wrap" style={{ gap: 8 }}>
                <span style={{ cursor: "pointer" }} onClick={() => open(e.id)}><b>{e.props.p_econumber || "ECO"}</b> {e.title.replace(e.props.p_econumber || "", "").trim()}</span>
                <span className="small mute">{e.props.p_ecodate ? fmtDate(e.props.p_ecodate) + " · " : ""}{mine} file{mine === 1 ? "" : "s"} here for it</span>
              </div>
              <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                {ev.files.map((f) => <DownloadButton key={f.sha} obj={e} file={f} />)}
                {ev.files.length === 0 && <span className="small mute">No ECO document attached.</span>}
                {draft && <button className="btn g sm" onClick={() => unlink(e)}>Unlink</button>}
              </div>
            </div>
          );
        })}
        {draft && otherEcos.length > 0 && (
          <select value="" onChange={(e) => e.target.value && run("linkRevEco", { id: obj.id, rev: rev.letter, eco: e.target.value }, "ECO linked to this revision.")} style={{ marginTop: 10, width: "auto", minWidth: 220 }}>
            <option value="">Link an ECO this customer already sent…</option>
            {otherEcos.map((o) => <option key={o.id} value={o.id}>{o.title}</option>)}
          </select>
        )}
      </div>

      <div className="row between" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Files on rev {rev.letter}</h3>
        {draft && <button className="btn p sm" onClick={() => setAdding(true)}><Upload size={13} /> Add files</button>}
      </div>
      {rev.files.length === 0 && <div className="empty">No files on this revision yet.</div>}
      {rev.files.length > 0 && (
        <table className="list">
          <thead><tr><th>File</th><th>For</th><th>Added</th><th /></tr></thead>
          <tbody>
            {rev.files.map((f) => (
              <tr key={f.sha} className={shown === f.sha ? "sel" : ""}>
                <td style={{ cursor: "pointer" }} onClick={() => setShown(f.sha)}>
                  <Paperclip size={12} style={{ verticalAlign: -1 }} /> {f.name}
                  <div className="small mute">{size(f.size)}{f.from ? ` · carried from rev ${f.from}` : ""}</div>
                </td>
                <td className="small">
                  {draft && ecos.length ? (
                    <select value={f.ecoId || ""} onChange={(e) => run("relateRevFile", { id: obj.id, rev: rev.letter, sha: f.sha, eco: e.target.value || null }, "Saved.")} style={{ width: "auto" }}>
                      <option value="">The drawing itself</option>
                      {ecos.map((e) => <option key={e.id} value={e.id}>{ecoName(e)}</option>)}
                    </select>
                  ) : f.ecoId ? <span className="chip amber">{ecoName(state.objects[f.ecoId])}</span> : <span className="mute">The drawing itself</span>}
                </td>
                <td className="small mute" style={{ whiteSpace: "nowrap" }}>{f.at ? `${ago(f.at)} by ${userName(state, f.by)}` : ""}</td>
                <td style={{ whiteSpace: "nowrap", textAlign: "right" }}>
                  <DownloadButton obj={obj} file={f} label="Download" />
                  {draft && <button className="iconbtn" onClick={() => remove(f)} aria-label={`Remove ${f.name}`}><Trash2 size={14} /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {file && <FilePreview obj={obj} file={file} />}
      {adding && <AddFiles obj={obj} rev={rev} ecos={ecos} onClose={() => setAdding(false)} />}
      {newEco && <NewEco obj={obj} onClose={() => setNewEco(false)} onCreated={(eco) => run("linkRevEco", { id: obj.id, rev: rev.letter, eco })} />}
      {info && <RevInfo obj={obj} rev={rev} onClose={() => setInfo(false)} />}
    </div>
  );
}

function FilePreview({ obj, file }) {
  const { vault } = useApp();
  const kind = /^image\//.test(file.mime) ? "image" : file.mime === "application/pdf" ? "pdf" : "text";
  const url = useAsync(() => (kind !== "text" ? vault.blobUrl(obj.id, file.sha) : null), [file.sha]);
  return (
    <div className="preview" style={{ marginTop: 14 }}>
      {kind === "image" && url.value && <img src={url.value} alt={file.name} />}
      {kind === "pdf" && url.value && <iframe title={file.name} src={url.value} />}
      {kind === "pdf" && !url.value && !url.loading && <pre>{file.text || "This PDF has no text that could be read."}</pre>}
      {kind === "text" && <pre>{file.text || "This file type can't be shown here. Download it to open it."}</pre>}
      {url.error && <pre>{url.error.message}</pre>}
    </div>
  );
}

function AddFiles({ obj, rev, ecos, onClose }) {
  const { vault, run } = useApp();
  const [files, setFiles] = useState([]);
  const [eco, setEco] = useState("");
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
      await run("addRevFiles", { id: obj.id, rev: rev.letter, eco: eco || null, files: up }, `Added to rev ${rev.letter}.`);
      onClose();
    } catch { setBusy(false); }
  };
  return (
    <Modal title={`Add files to rev ${rev.letter}`} onClose={onClose}>
      <label className={"drop" + (files.length ? " on" : "")} style={{ display: "block" }}>
        <input type="file" multiple hidden onChange={(e) => setFiles([...e.target.files])} />
        <Paperclip size={20} /><div>{files.length ? files.map((f) => f.name).join(", ") : "Pick or drop the files"}</div>
      </label>
      {ecos.length > 0 && (
        <div className="kv" style={{ marginTop: 12 }}>
          <label>These files are for</label>
          <select value={eco} onChange={(e) => setEco(e.target.value)}>
            <option value="">The drawing itself</option>
            {ecos.map((e) => <option key={e.id} value={e.id}>{ecoName(e)}</option>)}
          </select>
        </div>
      )}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go} disabled={busy || !files.length}>{busy ? "Adding…" : "Add"}</button>
      </div>
    </Modal>
  );
}

function RevInfo({ obj, rev, onClose }) {
  const { run } = useApp();
  const [cr, setCr] = useState(rev.customerRev || "");
  const [note, setNote] = useState(rev.note || "");
  const go = async () => { await run("setRevInfo", { id: obj.id, rev: rev.letter, customerRev: cr, note }, "Saved."); onClose(); };
  return (
    <Modal title={`Rev ${rev.letter} details`} onClose={onClose}>
      <div className="kv">
        <label>Customer revision</label><input value={cr} onChange={(e) => setCr(e.target.value)} placeholder="The customer's own revision, like 3 or C" autoFocus />
        <label>Why this revision</label><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed" />
      </div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go}>Save</button>
      </div>
    </Modal>
  );
}

function ReviseDialog({ obj, onClose }) {
  const { state, run } = useApp();
  const last = latestRev(obj);
  const next = nextLetter(last.letter);
  const [reason, setReason] = useState("");
  const [cr, setCr] = useState("");
  const [carry, setCarry] = useState(true);
  const [eco, setEco] = useState("");
  const cs = customersOf(obj);
  const ecos = Object.values(state.objects).filter((o) => o.type === "eco" && !o.deleted && cs.length === 1 && customersOf(o).join() === cs[0]).sort((a, b) => (b.props.p_ecodate || b.createdAt).localeCompare(a.props.p_ecodate || a.createdAt));
  const go = async () => { await run("reviseDoc", { id: obj.id, reason, customerRev: cr, carry, ecos: eco ? [eco] : [] }, `Rev ${next} started.`); onClose(); };
  return (
    <Modal title={`Start rev ${next}`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>Rev {last.letter} stays released until rev {next} is approved. Then rev {next} replaces it.</p>
      <div className="kv">
        <label>Why</label><input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What's changing" autoFocus />
        <label>Customer revision</label><input value={cr} onChange={(e) => setCr(e.target.value)} placeholder={last.customerRev ? `Was ${last.customerRev}` : "If the customer gave one"} />
        {ecos.length > 0 && <><label>Customer ECO</label>
          <select value={eco} onChange={(e) => setEco(e.target.value)}>
            <option value="">None yet (you can add it after)</option>
            {ecos.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
          </select></>}
      </div>
      <label className="check" style={{ marginTop: 12 }}><input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /> Start from rev {last.letter}'s {last.files.length} file{last.files.length === 1 ? "" : "s"}</label>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go}>Start rev {next}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Release: who it goes to, each one's decision and signature.
function ReleaseTab({ obj, rev }) {
  const { state, user, run } = useApp();
  const group = approverIds(state).filter((id) => state.users.some((u) => u.id === id && u.role !== "portal"));
  const solo = staff(state).length === 1;
  const [useGroup, setUseGroup] = useState(true);
  const [adhoc, setAdhoc] = useState([]);
  const [comment, setComment] = useState("");
  const [deciding, setDeciding] = useState(null);
  const [adding, setAdding] = useState("");
  const draft = rev.state === "draft" && canEdit(state, user, obj) && rev === latestRev(obj);
  const list = [...new Set([...(useGroup ? group : []), ...adhoc])].filter((id) => id !== user.id || solo);
  const mine = (rev.approvals || []).find((a) => a.user === user.id && !a.decision);
  const mayAdd = rev.state === "review" && (isAdmin(user) || rev.submittedBy === user.id || obj.props.p_owner === user.id);
  const send = () => run("submitRev", { id: obj.id, rev: rev.letter, group: useGroup, approvers: adhoc, comment }, `Rev ${rev.letter} sent for release.`);
  const back = async () => {
    if (await askBox({ title: `Take rev ${rev.letter} back?`, message: "It goes back to draft and the approvers' requests close. You can send it again after.", ok: "Take back" })) run("withdrawRev", { id: obj.id, rev: rev.letter }, "Back to draft.");
  };

  return (
    <div>
      {draft && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginTop: 0 }}>Send rev {rev.letter} for release</h3>
          <label className="check"><input type="checkbox" checked={useGroup} onChange={(e) => setUseGroup(e.target.checked)} /> The Approvers group{group.length ? `: ${group.map((id) => userName(state, id)).join(", ")}` : " (nobody in it yet)"}</label>
          <div className="small mute" style={{ margin: "10px 0 4px" }}>Also ask, for this revision only</div>
          <div className="row wrap" style={{ gap: 6 }}>
            {staff(state).filter((u) => u.id !== user.id && !(useGroup && group.includes(u.id))).map((u) => (
              <label key={u.id} className="check"><input type="checkbox" checked={adhoc.includes(u.id)} onChange={(e) => setAdhoc((a) => (e.target.checked ? [...a, u.id] : a.filter((x) => x !== u.id)))} /> {u.name}</label>
            ))}
          </div>
          <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="A note for the approvers (optional)" style={{ marginTop: 10 }} />
          <div className="row between wrap" style={{ marginTop: 10, gap: 8 }}>
            <span className="small mute">{list.length ? `Goes to ${list.map((id) => userName(state, id)).join(", ")}. Released once all of them approve.` : "Pick at least one approver other than yourself."}{!rev.files.length ? " Add a file first." : ""}</span>
            <button className="btn p" onClick={send} disabled={!list.length || !rev.files.length}><Send size={13} /> Send for release</button>
          </div>
        </div>
      )}
      {rev.state === "draft" && !draft && rev === latestRev(obj) && <p className="mute">Rev {rev.letter} hasn't been sent for release yet.</p>}

      {(rev.approvals || []).length > 0 && (
        <>
          <div className="row between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Approvals{rev.submittedAt ? ` · sent ${fmtDate(rev.submittedAt)} by ${userName(state, rev.submittedBy)}` : ""}</h3>
            <div className="row">
              {mine && <button className="btn p sm" onClick={() => setDeciding("approve")}><CheckCircle2 size={13} /> Approve</button>}
              {mine && <button className="btn sm" onClick={() => setDeciding("reject")}><XCircle size={13} /> Send back</button>}
              {rev.state === "review" && (isAdmin(user) || rev.submittedBy === user.id) && <button className="btn g sm" onClick={back}><Undo2 size={13} /> Take back</button>}
            </div>
          </div>
          <Approvals state={state} approvals={rev.approvals} />
          {mayAdd && (
            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <select value={adding} onChange={(e) => setAdding(e.target.value)} style={{ width: "auto", minWidth: 200 }}>
                <option value="">Add another approver…</option>
                {staff(state).filter((u) => !rev.approvals.some((a) => a.user === u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <button className="btn sm" disabled={!adding} onClick={async () => { await run("addRevApprover", { id: obj.id, rev: rev.letter, user: adding }, "Added."); setAdding(""); }}><UserPlus size={13} /> Add</button>
            </div>
          )}
        </>
      )}
      {rev.state === "released" && <p className="small" style={{ marginTop: 12 }}><ShieldCheck size={13} style={{ verticalAlign: -2, color: "var(--teal)" }} /> Released {fmtDate(rev.releasedAt, true)} after every approver signed.</p>}

      {(rev.rounds || []).length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3>Earlier rounds</h3>
          {rev.rounds.slice().reverse().map((r, i) => (
            <div key={i} className="card tight" style={{ padding: 12, marginBottom: 8 }}>
              <div className="small mute" style={{ marginBottom: 6 }}>Sent {fmtDate(r.submittedAt)} by {userName(state, r.submittedBy)}, {r.outcome === "rejected" ? "sent back" : "taken back"}</div>
              <Approvals state={state} approvals={r.approvals} />
            </div>
          ))}
        </div>
      )}
      {deciding && <DecideDialog obj={obj} rev={rev} decision={deciding} onClose={() => setDeciding(null)} />}
    </div>
  );
}

function Approvals({ state, approvals }) {
  return (
    <table className="list">
      <thead><tr><th>Approver</th><th>Decision</th><th>When</th></tr></thead>
      <tbody>
        {approvals.map((a) => (
          <tr key={a.user}>
            <td>{userName(state, a.user)}{a.adhoc ? <span className="chip" style={{ marginLeft: 6 }}>Added for this revision</span> : null}</td>
            <td className="small">
              {!a.decision && <span className="chip amber">Waiting</span>}
              {a.decision === "approved" && <span className="chip teal"><ShieldCheck size={11} /> Approved and signed</span>}
              {a.decision === "rejected" && <span className="chip red">Sent back</span>}
              {a.comment ? <div className="mute" style={{ marginTop: 4 }}>{a.comment}</div> : null}
              {a.signature ? <div className="mute" style={{ marginTop: 2 }}>Signed “{a.signature.name}”: {a.signature.meaning}</div> : null}
            </td>
            <td className="small mute" style={{ whiteSpace: "nowrap" }}>{a.at ? fmtDate(a.at, true) : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DecideDialog({ obj, rev, decision, onClose }) {
  const { state, user, run } = useApp();
  const [comment, setComment] = useState("");
  const [sig, setSig] = useState("");
  const me = state.users.find((u) => u.id === user.id);
  const last = (rev.approvals || []).filter((a) => !a.decision).length === 1;
  const go = async () => {
    await run("decideRev", { id: obj.id, rev: rev.letter, decision, comment, signatureName: sig },
      decision === "reject" ? `Rev ${rev.letter} sent back to draft.` : last ? `Rev ${rev.letter} is released.` : "Approved and signed.");
    onClose();
  };
  return (
    <Modal title={decision === "approve" ? `Approve rev ${rev.letter}` : `Send rev ${rev.letter} back`} onClose={onClose}>
      <p style={{ marginTop: 0 }}>
        {decision === "approve"
          ? <>You're approving <b>{obj.props.p_docnumber} rev {rev.letter}</b> with its {rev.files.length} file{rev.files.length === 1 ? "" : "s"}.{last ? ` You're the last approver, so it will be released${obj.revs.some((r) => r.state === "released" && r !== rev) ? " and the revision released before it will be superseded" : ""}.` : ""}</>
          : <>It goes back to draft so it can be fixed, and the other approvals for this round close.</>}
      </p>
      <label className="small mute">{decision === "reject" ? "What needs to change (needed)" : "Comment (optional)"}</label>
      <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} autoFocus />
      {decision === "approve" && (
        <div className="sigbox" style={{ marginTop: 12 }}>
          <b><ShieldCheck size={14} style={{ verticalAlign: -2 }} /> Electronic signature: Approved rev {rev.letter} for release</b>
          <p className="small" style={{ margin: "6px 0" }}>Type your full name, {me ? me.name : ""}, to sign. Your name, the time and the meaning are kept with this revision and can't be changed.</p>
          <input value={sig} onChange={(e) => setSig(e.target.value)} placeholder="Your full name" autoComplete="off" />
        </div>
      )}
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 16 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={go} disabled={decision === "reject" ? !comment.trim() : !sig.trim()}>{decision === "approve" ? "Sign and approve" : "Send back"}</button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Ontology: how this revision connects to the revisions around it, its ECOs,
// its files, the contract and the customer. Click a box to go there.
const KIND = {
  rev: { color: "var(--teal)", label: "Revision" },
  more: { color: "var(--mute)", label: "Revisions" },
  eco: { color: "var(--amber)", label: "Customer ECO" },
  file: { color: "var(--blue)", label: "File" },
  contract: { color: "var(--ink2)", label: "Contract" },
  customer: { color: "var(--ink2)", label: "Customer" },
};

function OntologyTab({ obj, rev, onRev, onTab }) {
  const { state, open } = useApp();
  const g = useMemo(() => ontology(state, obj, rev.letter), [state, obj, rev.letter]);
  const W = 800;
  const BW = 160, BH = 46;
  // Columns: other revisions | this revision and its files | ECOs | contract and customer.
  const col = (n) => n.center ? 1 : n.kind === "rev" || n.kind === "more" ? 0 : n.kind === "file" ? 1 : n.kind === "eco" ? 2 : 3;
  const cols = [[], [], [], []];
  for (const n of g.nodes) cols[col(n)].push(n);
  const x = [10, 214, 440, 630];
  const pos = {};
  let H = 0;
  cols.forEach((list, c) => {
    // The revision itself sits on top of its own files.
    const order = c === 1 ? [...list.filter((n) => n.center), ...list.filter((n) => !n.center)] : list;
    order.forEach((n, i) => {
      // ECOs start below the top row, so the line to the contract passes clear of them.
      const y = c === 1 ? (i === 0 ? 16 : 16 + BH + 30 + (i - 1) * (BH + 14)) : (c === 2 ? 16 + BH + 30 : 16) + i * (BH + 18);
      pos[n.id] = { x: x[c] + (c === 1 && !n.center ? 20 : 0), y };
      H = Math.max(H, y + BH + 16);
    });
  });
  const go = (n) => {
    if (!n.ref) return;
    if (n.ref.rev) onRev(n.ref.rev);
    else if (n.ref.file) onTab("files");
    else if (n.ref.object) open(n.ref.object);
  };
  const edge = (e, i) => {
    const a = pos[e.from], b = pos[e.to];
    if (!a || !b) return null;
    let d, lx = null, ly = null;
    if (a.x === b.x) d = `M${a.x + BW / 2},${a.y + BH} L${b.x + BW / 2},${b.y}`; // straight down
    else if (Math.abs(a.x - b.x) < 40) d = `M${Math.min(a.x, b.x) + 10},${a.y + BH} L${Math.min(a.x, b.x) + 10},${b.y + BH / 2} L${b.x},${b.y + BH / 2}`; // the revision to its files
    else {
      const [x1, y1, x2, y2] = a.x < b.x ? [a.x + BW, a.y + BH / 2, b.x, b.y + BH / 2] : [a.x, a.y + BH / 2, b.x + BW, b.y + BH / 2];
      d = `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;
      lx = (x1 + x2) / 2; ly = (y1 + y2) / 2 - 5;
    }
    return (
      <g key={i}>
        <path d={d} fill="none" stroke="var(--line2)" strokeWidth="1.5" />
        {lx !== null && <text x={lx} y={ly} textAnchor="middle" fontSize="10.5" fill="var(--mute)">{e.label}</text>}
      </g>
    );
  };
  const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  return (
    <div>
      <p className="small mute" style={{ marginTop: 0 }}><Network size={13} style={{ verticalAlign: -2 }} /> How rev {rev.letter} connects to other revisions, the customer's ECOs, its files, the contract and the customer. Click a box to open it.</p>
      <div style={{ overflowX: "auto", border: "1px solid var(--line)", borderRadius: 10, background: "var(--panel2)" }}>
        <svg viewBox={`0 0 ${W} ${Math.max(H, 120)}`} width="100%" style={{ minWidth: 620, display: "block" }} role="img" aria-label={`Connections of rev ${rev.letter}`}>
          {g.edges.map(edge)}
          {g.nodes.map((n) => {
            const p = pos[n.id];
            const k = KIND[n.kind];
            return (
              <g key={n.id} transform={`translate(${p.x},${p.y})`} style={{ cursor: n.ref ? "pointer" : "default" }} onClick={() => go(n)}>
                <title>{`${k.label}: ${n.label}${n.sub ? " · " + n.sub : ""}`}</title>
                <rect width={BW} height={BH} rx="8" fill="var(--panel)" stroke={k.color} strokeWidth={n.center ? 2.5 : 1.3} />
                <rect width="4" height={BH} rx="2" fill={k.color} />
                <text x="12" y="19" fontSize="12.5" fontWeight={n.center ? 700 : 600} fill="var(--ink)">{clip(n.label, 22)}</text>
                <text x="12" y="35" fontSize="10.5" fill="var(--mute)">{clip(n.sub || k.label, 28)}</text>
              </g>
            );
          })}
        </svg>
      </div>
      <table className="list" style={{ marginTop: 14 }}>
        <thead><tr><th>Rev {rev.letter}</th><th>Connected to</th></tr></thead>
        <tbody>
          {g.edges.map((e, i) => {
            const a = g.nodes.find((n) => n.id === e.from), b = g.nodes.find((n) => n.id === e.to);
            return (
              <tr key={i} style={{ cursor: b.ref ? "pointer" : "default" }} onClick={() => go(b)}>
                <td className="small">{a.center ? "This revision" : a.label} <span className="mute">{e.label}</span></td>
                <td className="small"><span className="chip" style={{ borderColor: KIND[b.kind].color }}>{KIND[b.kind].label}</span> {b.label}{b.sub ? <span className="mute"> · {b.sub}</span> : null}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
