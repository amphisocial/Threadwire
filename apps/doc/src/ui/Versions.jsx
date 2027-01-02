// Every version of a document, in one place. A controlled document lists its
// lettered revisions with their customer ECOs; any other document lists v1,
// v2 and so on. Picking one opens the files that go with it and its details
// as they stood then.
import React, { useState } from "react";
import { Paperclip, FileText, ShieldCheck, ExternalLink } from "lucide-react";
import { useApp, Modal, PropValue, fmtDate, size, useAsync } from "./common.jsx";
import { userName, getClass, isControlled, REV_STATES, currentVersion } from "../core/vault.js";
import { DownloadButton } from "./ObjectPanel.jsx";

const ecoLabel = (e) => (e ? e.props.p_econumber || e.title : "ECO no longer there");

// One row per version, newest first.
export function versionsOf(state, obj) {
  if (isControlled(state, obj)) {
    return [...obj.revs].reverse().map((r) => ({
      key: "rev:" + r.letter,
      rev: r.letter,
      label: "Rev " + r.letter,
      state: REV_STATES[r.state],
      at: r.releasedAt || r.createdAt,
      by: r.createdBy,
      files: r.files,
      ecos: (r.ecos || []).map((id) => state.objects[id]).filter(Boolean),
      customerRev: r.customerRev,
      note: r.note,
    }));
  }
  const last = obj.versions.length;
  return [...obj.versions].reverse().map((v) => ({
    key: "v:" + v.v,
    v: v.v,
    label: "v" + v.v,
    state: v.v === last ? { name: "Latest", color: "var(--teal)" } : null,
    at: v.at,
    by: v.by,
    files: v.files,
    ecos: [],
    note: v.comment,
  }));
}

export function VersionRows({ obj, onPick, limit = 4 }) {
  const { state } = useApp();
  const [all, setAll] = useState(false);
  const list = versionsOf(state, obj);
  const shown = all ? list : list.slice(0, limit);
  return (
    <div className="vr" onClick={(e) => e.stopPropagation()}>
      {shown.map((x) => (
        <button key={x.key} className="vr-row" onClick={() => onPick(x)}>
          <b>{x.label}</b>
          {x.state && <span className="chip" style={{ borderColor: x.state.color, color: x.state.color }}>{x.state.name}</span>}
          {x.customerRev && <span className="small mute hide-sm">customer rev {x.customerRev}</span>}
          <span className="small mute"><Paperclip size={11} style={{ verticalAlign: -1 }} /> {x.files.length}</span>
          {x.ecos.map((e) => <span key={e.id} className="chip amber">{ecoLabel(e)}</span>)}
          <span className="small mute vr-d">{fmtDate(x.at)}</span>
        </button>
      ))}
      {list.length > limit && (
        <button className="linkbtn small" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${list.length} versions`}</button>
      )}
    </div>
  );
}

function Preview({ obj, file }) {
  const { vault } = useApp();
  const kind = /^image\//.test(file.mime) ? "image" : file.mime === "application/pdf" ? "pdf" : "text";
  const url = useAsync(() => (kind !== "text" ? vault.blobUrl(obj.id, file.sha) : null), [file.sha]);
  return (
    <div className="preview" style={{ marginTop: 10 }}>
      {kind === "image" && url.value && <img src={url.value} alt={file.name} />}
      {kind === "pdf" && url.value && <iframe title={file.name} src={url.value} />}
      {kind === "pdf" && !url.value && !url.loading && <pre>{file.text || "This PDF has no text that could be read."}</pre>}
      {kind === "text" && <pre>{file.text || "This file type can't be shown here. Download it to open it."}</pre>}
      {url.error && <pre>{url.error.message}</pre>}
    </div>
  );
}

export function VersionView({ obj, ver, onClose }) {
  const { state, open } = useApp();
  const [shown, setShown] = useState(ver.files[0] ? ver.files[0].sha : null);
  const cls = getClass(state, obj.classId);
  // The details as they stood at this version. A revision's are kept with
  // the last version saved while it was current.
  const snap = ver.rev ? [...obj.versions].reverse().find((v) => v.rev === ver.rev) : obj.versions.find((v) => v.v === ver.v);
  const props = (snap && snap.props) || obj.props;
  const num = obj.props.p_docnumber;
  const file = ver.files.find((f) => f.sha === shown);
  const goTo = (tab) => { onClose(); open(obj.id, tab); };
  return (
    <Modal title={`${num ? num + " " : ""}${ver.label}`} onClose={onClose} wide>
      <div className="row wrap" style={{ gap: 8, marginTop: -6, marginBottom: 12 }}>
        <span>{(snap && snap.title) || obj.title}</span>
        {ver.state && <span className="chip" style={{ borderColor: ver.state.color, color: ver.state.color }}>{ver.state.name}</span>}
        <span className="small mute">{fmtDate(ver.at, true)} · {userName(state, ver.by)}</span>
      </div>

      <h3>Files in {ver.label}</h3>
      {ver.files.length === 0 && <div className="empty">No files in this version.</div>}
      {ver.files.map((f) => (
        <div key={f.sha} className={"vv-file" + (shown === f.sha ? " on" : "")}>
          <button className="vv-name" onClick={() => setShown(f.sha)}>
            <Paperclip size={13} /> <b>{f.name}</b>
            <span className="small mute">{size(f.size)}{f.from ? ` · carried from rev ${f.from}` : ""}</span>
          </button>
          <div className="row wrap" style={{ gap: 6 }}>
            {f.ecoId ? <span className="chip amber" style={{ cursor: "pointer" }} onClick={() => { onClose(); open(f.ecoId); }}>For {ecoLabel(state.objects[f.ecoId])}</span> : ver.rev ? <span className="chip">The drawing itself</span> : null}
            <DownloadButton obj={obj} file={f} label="Download" />
          </div>
        </div>
      ))}
      {file && <Preview obj={obj} file={file} />}

      {ver.rev && (
        <>
          <h3 style={{ marginTop: 18 }}>Customer ECOs</h3>
          {ver.ecos.length === 0 && <p className="small mute" style={{ marginTop: 0 }}>No ECO is linked to {ver.label}.</p>}
          {ver.ecos.map((e) => {
            const ev = currentVersion(e);
            return (
              <div key={e.id} className="vv-file">
                <button className="vv-name" onClick={() => { onClose(); open(e.id); }}>
                  <FileText size={13} /> <b>{ecoLabel(e)}</b>
                  <span className="small mute">{e.title.replace(e.props.p_econumber || "", "").trim()}{e.props.p_ecodate ? " · " + fmtDate(e.props.p_ecodate) : ""}</span>
                </button>
                <div className="row wrap" style={{ gap: 6 }}>{ev.files.map((f) => <DownloadButton key={f.sha} obj={e} file={f} />)}</div>
              </div>
            );
          })}
        </>
      )}

      <h3 style={{ marginTop: 18 }}>Details at {ver.label}</h3>
      <div className="kv">
        {ver.rev && <><label>Customer revision</label><span>{ver.customerRev || <span className="mute">Not given</span>}</span></>}
        {ver.note && <><label>{ver.rev ? "Why this revision" : "Change"}</label><span>{ver.note}</span></>}
        {snap && snap.signature && <><label>Signed</label><span style={{ color: "var(--teal)" }}><ShieldCheck size={12} /> {snap.signature.meaning}</span></>}
        <label>Class</label><span>{cls?.name}</span>
        {cls?.props.filter((pid) => pid !== "p_revision").map((pid) => (
          <React.Fragment key={pid}><label>{state.props.find((p) => p.id === pid)?.name}</label><PropValue propId={pid} value={props[pid]} /></React.Fragment>
        ))}
      </div>

      <div className="row wrap" style={{ gap: 8, marginTop: 18, justifyContent: "flex-end" }}>
        {ver.rev && <button className="btn g" onClick={() => goTo("ontology@" + ver.rev)}>See how it connects</button>}
        <button className="btn p" onClick={() => goTo(ver.rev ? "files@" + ver.rev : "versions")}><ExternalLink size={14} /> Open the document</button>
      </div>
    </Modal>
  );
}

// Which revisions implement an ECO.
export function revsUsing(state, ecoId) {
  return Object.values(state.objects)
    .filter((o) => o.revs && !o.deleted)
    .flatMap((doc) => doc.revs.filter((r) => (r.ecos || []).includes(ecoId)).map((r) => ({ doc, rev: r.letter })));
}

// A simple list of documents, each with its versions under it.
export function DocList({ items, empty = "Nothing here yet." }) {
  const { state, open } = useApp();
  const [ver, setVer] = useState(null);
  if (!items.length) return <div className="empty">{empty}</div>;
  return (
    <div>
      {items.map((obj) => {
        const cls = getClass(state, obj.classId);
        const hasFiles = state.objectTypes.find((t) => t.id === obj.type)?.hasFiles;
        return (
          <div key={obj.id} className="card dl" onClick={() => open(obj.id)}>
            <div className="row between wrap" style={{ gap: 6 }}>
              <b style={{ fontWeight: 500 }}>{obj.title}</b>
              <span className="mute small">{obj.props.p_docnumber ? obj.props.p_docnumber + " · " : ""}{cls?.name}</span>
            </div>
            {obj.type === "eco" && (
              <div className="row wrap" style={{ gap: 6, marginTop: 6 }} onClick={(e) => e.stopPropagation()}>
                {revsUsing(state, obj.id).map(({ doc, rev }) => <button key={doc.id + rev} className="chip teal" onClick={() => open(doc.id, "files@" + rev)}>In {doc.props.p_docnumber || doc.title} rev {rev}</button>)}
              </div>
            )}
            {hasFiles && <VersionRows obj={obj} onPick={(x) => setVer({ obj, ver: x })} limit={3} />}
          </div>
        );
      })}
      {ver && <VersionView obj={state.objects[ver.obj.id] || ver.obj} ver={ver.ver} onClose={() => setVer(null)} />}
    </div>
  );
}
