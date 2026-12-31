import React, { useEffect, useMemo, useRef, useState } from "react";
import { Upload, Camera, Sparkles, AlertTriangle, FileText, X } from "lucide-react";
import { useApp, Modal, PropInput, size } from "./common.jsx";
import { getClass, getType, currentVersion, findDuplicates, displayValue, nextDocNumber } from "../core/vault.js";
import { suggestMetadata } from "../core/ai.js";
import { readFile, sha256Hex } from "../core/extract.js";

// Fill {{tokens}} in a template's text with the new document's details.
function fillTemplate(state, text, title, props) {
  const map = { title, date: new Date().toISOString().slice(0, 10) };
  for (const p of state.props) {
    const key = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    map[key] = displayValue(state, p.id, props[p.id]);
    map[p.id] = map[key];
  }
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (m, k) => (map[k.toLowerCase()] !== undefined && map[k.toLowerCase()] !== "" ? map[k.toLowerCase()] : m));
}

export default function NewDocument({ opts, onClose }) {
  const { state, vault, run, open, say } = useApp();
  const [type, setType] = useState(opts.type || "document");
  const [mode, setMode] = useState(opts.templateId ? "template" : "upload");
  const [files, setFiles] = useState([]);
  const [reading, setReading] = useState(false);
  const [title, setTitle] = useState("");
  const [classId, setClassId] = useState("");
  const [props, setProps] = useState(opts.props || {});
  const [sugg, setSugg] = useState(null);
  const [templateId, setTemplateId] = useState(opts.templateId || "");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [customerRev, setCustomerRev] = useState("");
  const cam = useRef();
  const t = getType(state, type);
  const classes = state.classes.filter((c) => c.type === type);
  const cls = getClass(state, classId) || classes[0];
  const templates = Object.values(state.objects).filter((o) => o.isTemplate && !o.deleted);

  useEffect(() => { if (!classId && classes[0] && type !== "document") setClassId(classes[0].id); }, [type]); // eslint-disable-line
  useEffect(() => { if (opts.files && opts.files.length) addFiles(opts.files); }, []); // eslint-disable-line

  async function addFiles(list) {
    setReading(true);
    try {
      const read = [];
      for (const f of list) {
        if (f.size > 50 * 1024 * 1024) { say(`${f.name} is over 50 MB, so it was skipped.`, true); continue; }
        read.push(await readFile(f));
      }
      const all = [...files, ...read];
      setFiles(all);
      if (read.length && type === "document") {
        const s = suggestMetadata(state, { text: all.map((f) => f.text).join("\n"), filename: all[0].name });
        setSugg(s);
        if (!title) setTitle(s.title);
        if (state.settings.aiSuggestions) {
          if (!classId) setClassId(s.classId);
          setProps((p) => ({ ...s.props, ...p }));
        }
      }
    } finally { setReading(false); }
  }

  const dups = useMemo(() => (files.length ? findDuplicates(state, files) : []), [files, state]);

  useEffect(() => {
    if (mode !== "template" || !templateId) return;
    const tpl = state.objects[templateId];
    if (!tpl) return;
    setClassId(tpl.classId);
    setProps((p) => ({ ...tpl.props, ...p }));
    if (!title) setTitle(tpl.title.replace(/template/i, "").trim());
  }, [templateId, mode]); // eslint-disable-line

  const save = async () => {
    setBusy(true);
    try {
      let list = files;
      if (t.hasFiles && mode === "template" && templateId) {
        const tpl = state.objects[templateId];
        const f0 = currentVersion(tpl).files[0];
        const raw = await vault.blobText(tpl.id, f0.sha);
        const text = fillTemplate(state, raw || f0.text, title, props);
        const buf = new TextEncoder().encode(text).buffer;
        const name = (title || "Document").replace(/[\\/:*?"<>|]+/g, "-") + "." + (f0.name.split(".").pop() || "txt");
        const nf = { name, size: buf.byteLength, mime: f0.mime, sha: await sha256Hex(buf), text, buf };
        list = [nf];
      }
      for (const f of list) await vault.putFile(f);
      const r = await run("createObject", {
        type,
        classId: cls?.id,
        title: title.trim(),
        props,
        ...(cls?.controlled ? { customerRev } : {}),
        files: list.map(({ name, size: sz, mime, sha, text }) => ({ name, size: sz, mime, sha, text })),
      });
      say(r.number ? `Saved as ${r.number} rev A. Send it for release from its Release tab.` : r.duplicates && r.duplicates.length ? "Saved. The same file was already in the vault, so check the duplicate." : "Saved to the vault.");
      onClose();
      open(r.id);
    } catch { setBusy(false); }
  };

  const ready = title.trim() && cls && (!t.hasFiles || files.length || (mode === "template" && templateId));

  return (
    <Modal title={t.hasFiles ? "Add documents" : `New ${t.name.toLowerCase()}`} onClose={onClose} wide>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <select value={type} onChange={(e) => { setType(e.target.value); setClassId(""); setFiles([]); setSugg(null); }} style={{ width: "auto" }}>
          {state.objectTypes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        {t.hasFiles && (
          <div className="row" style={{ gap: 4 }}>
            <button className={"btn sm" + (mode === "upload" ? " p" : "")} onClick={() => setMode("upload")}>Upload or scan</button>
            <button className={"btn sm" + (mode === "template" ? " p" : "")} onClick={() => setMode("template")} disabled={!templates.length}>From a template</button>
          </div>
        )}
      </div>

      <div className="grid" style={{ gridTemplateColumns: t.hasFiles ? "minmax(0,1fr) minmax(0,1.1fr)" : "1fr", alignItems: "start" }}>
        {t.hasFiles && mode === "upload" && (
          <div>
            <label
              className={"drop" + (over ? " on" : "")}
              style={{ display: "block" }}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); addFiles([...e.dataTransfer.files]); }}
            >
              <input type="file" multiple hidden onChange={(e) => addFiles([...e.target.files])} />
              <Upload size={22} />
              <div style={{ marginTop: 6 }}>{reading ? "Reading…" : "Drop files here, or pick them"}</div>
              <div className="small mute">PDF, Word, Excel, PowerPoint, email (.eml), text and pictures</div>
            </label>
            <button className="btn sm" style={{ marginTop: 8 }} onClick={() => cam.current.click()}><Camera size={13} /> Scan with your camera</button>
            <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addFiles([...e.target.files])} />
            {files.map((f, i) => (
              <div key={f.sha + i} className="row between small" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                <span><FileText size={13} style={{ verticalAlign: -2 }} /> {f.name} <span className="mute">{size(f.size)}{f.text ? "" : ", no readable text"}</span></span>
                <button className="iconbtn" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove"><X size={13} /></button>
              </div>
            ))}
            {dups.length > 0 && (
              <div className="banner" style={{ marginTop: 10, borderColor: "rgba(240,169,59,.4)" }}>
                <AlertTriangle size={16} color="var(--amber)" />
                <span>This exact file is already saved as {dups.map((id) => <a key={id} href={"#/o/" + id} onClick={(e) => { e.preventDefault(); onClose(); open(id); }}>{state.objects[id].title}</a>)}. You can still save it again.</span>
              </div>
            )}
          </div>
        )}
        {t.hasFiles && mode === "template" && (
          <div>
            <h3>Pick a template</h3>
            {templates.map((tp) => (
              <label key={tp.id} className="folder" style={{ marginBottom: 8, borderColor: templateId === tp.id ? "var(--teal)" : undefined }}>
                <input type="radio" name="tpl" checked={templateId === tp.id} onChange={() => setTemplateId(tp.id)} /> {tp.title}
              </label>
            ))}
            <p className="small mute">Words in double braces, like {"{{customer}}"} or {"{{amount}}"}, are filled in from the details you enter.</p>
          </div>
        )}

        <div>
          {sugg && type === "document" && (
            <div className="ai" style={{ marginBottom: 12 }}>
              <div className="row"><Sparkles size={14} /><b>Filled in from the file</b><span className="small mute" style={{ marginLeft: "auto" }}>{Math.round(sugg.confidence * 100)}% sure it's a {getClass(state, sugg.classId)?.name.toLowerCase()}</span></div>
              <div className="small mute" style={{ marginTop: 4 }}>Check these before you save. {sugg.alternatives.length ? `It could also be a ${sugg.alternatives.map((id) => getClass(state, id)?.name.toLowerCase()).join(" or ")}.` : ""}</div>
            </div>
          )}
          <div className="kv">
            <label>Name</label><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t.hasFiles ? "Quote Q-2300 for Harbor Marine" : `${t.name} name`} />
            <label>Class</label>
            <select value={cls?.id || ""} onChange={(e) => setClassId(e.target.value)}>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {cls?.controlled && <>
              <label>Document number</label><span><b>{nextDocNumber(state, cls.numbering) || "Set up numbering first"}</b> <span className="small mute">given by the system when you save</span></span>
              <label>Revision</label><span><b>A</b> <span className="small mute">the first revision</span></span>
              <label>Customer revision</label><input value={customerRev} onChange={(e) => setCustomerRev(e.target.value)} placeholder="The customer's own revision, if they gave one" />
            </>}
            {cls?.props.filter((pid) => !(cls.controlled && (pid === "p_docnumber" || pid === "p_revision"))).map((pid) => (
              <React.Fragment key={pid}>
                <label title={sugg && sugg.why[pid] ? "From the file: " + sugg.why[pid] : ""}>
                  {state.props.find((p) => p.id === pid)?.name}{cls.required.includes(pid) ? " *" : ""}
                  {sugg && sugg.props[pid] !== undefined && JSON.stringify(sugg.props[pid]) === JSON.stringify(props[pid]) ? <Sparkles size={11} style={{ marginLeft: 4, color: "#7AA7FF" }} /> : null}
                </label>
                <PropInput propId={pid} value={props[pid]} scope={props} onChange={(v) => setProps((p) => ({ ...p, [pid]: v }))} />
              </React.Fragment>
            ))}
          </div>
          {cls?.controlled && <p className="small mute" style={{ marginTop: 10 }}>These files become rev A. When it's ready, send it for release; once every approver signs, it's released and locked. Changes go in rev B.</p>}
          {cls?.workflow && <p className="small mute" style={{ marginTop: 10 }}>It starts in the {state.workflows.find((w) => w.id === cls.workflow)?.name} workflow.</p>}
        </div>
      </div>

      <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
        <button className="btn g" onClick={onClose}>Cancel</button>
        <button className="btn p" onClick={save} disabled={!ready || busy || reading}>{busy ? "Saving…" : "Save to vault"}</button>
      </div>
    </Modal>
  );
}
