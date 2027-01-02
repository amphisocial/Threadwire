import React, { useEffect, useMemo, useRef, useState } from "react";
import { Download, Upload, LogOut, Sun, Moon, Box, FileText, Package, X, RotateCcw } from "lucide-react";
import { CSS } from "./styles.js";
import { getTheme, setTheme } from "./theme.js";
import { currentVersion, getClass, ecoPropOf, ecosOf } from "../core/vault.js";
import { readFile } from "../core/extract.js";

// What someone from a customer sees: only the records their supplier shares
// with their company, plus what they sent in themselves. They can download
// files and send new drawings or BOMs, and nothing else.

const fmt = (iso) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const first = (v) => (Array.isArray(v) ? v[0] : v);

export default function Portal({ vault }) {
  const [, force] = useState(0);
  useEffect(() => vault.on(() => force((x) => x + 1)), [vault]);
  const state = vault.state;
  const user = vault.user;
  const [theme, setThemeState] = useState(getTheme);
  const [send, setSend] = useState(null);
  const [toast, setToast] = useState(null);
  const tt = useRef();
  const say = (text, err) => { clearTimeout(tt.current); setToast({ text, err }); tt.current = setTimeout(() => setToast(null), err ? 6000 : 3500); };

  const customer = state.objects[user.customer];
  const all = Object.values(state.objects).filter((o) => !o.deleted && o.id !== user.customer);
  const products = all.filter((o) => o.type === "product").sort((a, b) => a.title.localeCompare(b.title));
  // ECOs show on the drawings and BOMs they belong to; only ones linked to
  // nothing here are listed on their own.
  const linkedEcos = new Set(all.flatMap((o) => ecosOf(state, o)));
  const listed = all.filter((o) => o.type !== "product" && !(o.type === "eco" && linkedEcos.has(o.id)));
  const forProduct = (pid) => listed.filter((o) => [].concat(o.props.p_product || []).includes(pid));
  const loose = listed.filter((o) => !products.some((p) => [].concat(o.props.p_product || []).includes(p.id)));
  const uploadClasses = state.classes.filter((c) => c.portalUpload && c.type === "document");
  const ecoClass = state.classes.find((c) => c.portalUpload && c.type === "eco");

  const download = async (o, file) => {
    const v = currentVersion(o);
    const f = file || (v && v.files && v.files[0]);
    if (!f) return say("There's no file on this one.", true);
    try {
      const url = await vault.blobUrl(o.id, f.sha);
      const a = document.createElement("a");
      a.href = url + (url.includes("?") ? "&" : "?") + "download=1";
      if (url.startsWith("blob:")) a.href = url;
      a.download = f.name;
      a.click();
    } catch (e) { say(e.message || "That file isn't available.", true); }
  };

  const Row = ({ o }) => {
    const cls = getClass(state, o.classId);
    const v = currentVersion(o);
    const wf = o.workflow && state.workflows.find((w) => w.id === o.workflow.id);
    const st = wf && wf.states.find((x) => x.id === o.workflow.state);
    const mine = o.createdBy === user.id;
    const rev = o.type === "shipment" ? o.props.p_revbuilt : o.props.p_revision;
    return (
      <div className="row between" style={{ padding: "11px 14px", borderTop: "1px solid var(--line)", gap: 12, alignItems: "center" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {o.type === "shipment" ? <Package size={15} /> : <FileText size={15} />}
            <b style={{ fontWeight: 500 }}>{o.title}</b>
            {rev ? <span className="chip">{o.type === "shipment" ? "Built to rev " : "Rev "}{rev}</span> : null}
            {st ? <span className="chip"><i style={{ background: st.color }} />{st.name}</span> : null}
            {mine ? <span className="chip teal">Sent by you</span> : null}
          </div>
          {ecosOf(state, o).map((id) => state.objects[id]).filter(Boolean).map((e) => (
            <div key={e.id} className="small" style={{ marginTop: 4, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <span className="chip">{e.props.p_econumber || "ECO"}</span>
              <span className="mute">{e.title.replace(e.props.p_econumber || "", "").trim() || "Your engineering change"}</span>
              {(currentVersion(e)?.files || []).map((f) => <button key={f.sha} className="btn g sm" onClick={() => download(e, f)}><Download size={12} /> {f.name}</button>)}
            </div>
          ))}
          <div className="small mute" style={{ marginTop: 3 }}>
            {cls ? cls.name : ""}
            {o.type === "shipment" && o.props.p_qty ? ` · ${o.props.p_qty} pcs` : ""}
            {o.type === "shipment" && o.props.p_shipdate ? ` · shipped ${fmt(o.props.p_shipdate)}` : ""}
            {o.type === "shipment" && o.props.p_order ? ` · order ${o.props.p_order}` : ""}
            {o.type !== "shipment" && v ? ` · updated ${fmt(v.at || o.modifiedAt)}` : ""}
          </div>
        </div>
        {v && v.files && v.files.length ? (
          <button className="btn sm" onClick={() => download(o)}><Download size={14} /> Download</button>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <style>{CSS}</style>
      <div style={{ minHeight: "100vh", background: "var(--bg)", color: "var(--ink)" }}>
        <div className="row between" style={{ padding: "14px 22px", borderBottom: "1px solid var(--line)", gap: 12 }}>
          <div className="dm-brand" style={{ padding: 0 }}>
            <span className="dm-mark">T</span>
            <span>{state.name}<small>Customer portal{customer ? ` for ${customer.title}` : ""}</small></span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button className="iconbtn" aria-label={theme === "light" ? "Switch to dark background" : "Switch to white background"}
              onClick={() => { const t = theme === "light" ? "dark" : "light"; setTheme(t); setThemeState(t); }}>
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <span className="small mute hide-sm">{user.name}</span>
            {vault.mode === "server" && <button className="btn g sm" onClick={() => vault.signOut()}><LogOut size={14} /> Sign out</button>}
            {vault.mode === "local" && (
              <button className="btn g sm" onClick={() => { const a = vault.full.users.find((u) => u.role === "admin"); if (a) vault.switchUser(a.id); }}>
                <RotateCcw size={14} /> Back to the staff view
              </button>
            )}
          </div>
        </div>

        <div style={{ maxWidth: 940, margin: "0 auto", padding: "24px 20px 60px" }}>
          <div className="row between" style={{ gap: 12, marginBottom: 18, alignItems: "end" }}>
            <div>
              <h1 style={{ margin: "0 0 4px" }}>Your drawings, BOMs and shipments</h1>
              <div className="small mute">Shared with {customer ? customer.title : "your company"} by {state.name}. Only your company can see these.</div>
            </div>
            {uploadClasses.length > 0 && (
              <button className="btn p" onClick={() => setSend({})}><Upload size={15} /> Send a new revision</button>
            )}
          </div>

          {products.length === 0 && loose.length === 0 && (
            <div className="card empty">Nothing has been shared with you yet. When {state.name} shares drawings, BOMs or shipment records, they show up here.</div>
          )}

          {products.map((p) => (
            <div key={p.id} className="card tight" style={{ marginBottom: 14, padding: 0, overflow: "hidden" }}>
              <div className="row between" style={{ padding: "12px 14px", gap: 10 }}>
                <div className="row" style={{ gap: 8 }}><Box size={16} /><b>{p.title}</b>{p.props.p_partno ? <span className="small mute">Part {p.props.p_partno}</span> : null}</div>
                {uploadClasses.length > 0 && <button className="btn g sm" onClick={() => setSend({ product: p.id })}><Upload size={13} /> Send for this part</button>}
              </div>
              {forProduct(p.id).length === 0
                ? <div className="small mute" style={{ padding: "10px 14px", borderTop: "1px solid var(--line)" }}>Nothing shared for this part yet.</div>
                : forProduct(p.id).sort((a, b) => (b.modifiedAt || "").localeCompare(a.modifiedAt || "")).map((o) => <Row key={o.id} o={o} />)}
            </div>
          ))}

          {loose.length > 0 && (
            <div className="card tight" style={{ padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "12px 14px" }}><b>Other documents</b></div>
              {loose.map((o) => <Row key={o.id} o={o} />)}
            </div>
          )}
        </div>

        {send && <SendForm vault={vault} classes={uploadClasses} ecoClass={ecoClass} products={products} initial={send} onClose={() => setSend(null)} say={say} />}
        {toast && <div className={"toast" + (toast.err ? " err" : "")} role="status">{toast.text}</div>}
      </div>
    </>
  );
}

function SendForm({ vault, classes, ecoClass, products, initial, onClose, say }) {
  const [classId, setClassId] = useState(classes[0] ? classes[0].id : "");
  const [product, setProduct] = useState(initial.product || (products[0] ? products[0].id : ""));
  const [rev, setRev] = useState("");
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState([]);
  const [eco, setEco] = useState("");
  const [ecoWhat, setEcoWhat] = useState("");
  const [ecoFiles, setEcoFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const cls = classes.find((c) => c.id === classId);
  const ecoPid = cls && ecoClass ? ecoPropOf(vault.state, { classId: cls.id }) : null;
  const needsProduct = cls && cls.props.includes("p_product");
  const needsRev = cls && cls.props.includes("p_revision");
  const prod = products.find((p) => p.id === product);

  useEffect(() => {
    if (!title && prod && cls) setTitle(`${prod.props.p_partno || prod.title} ${cls.name.toLowerCase()}`);
  }, [classId, product]); // eslint-disable-line

  const pick = async (list, set = setFiles) => {
    const out = [];
    for (const f of list) {
      if (f.size > 50 * 1024 * 1024) { say(`${f.name} is over 50 MB, so it was skipped.`, true); continue; }
      out.push(await readFile(f));
    }
    set(out.slice(0, 5));
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!files.length) return say("Add the file first.", true);
    if (needsProduct && !product) return say("Pick the part this is for.", true);
    if (needsRev && !rev.trim()) return say("Enter the revision.", true);
    setBusy(true);
    try {
      for (const f of [...files, ...ecoFiles]) await vault.putFile(f);
      const props = {};
      if (needsProduct) props.p_product = product;
      if (needsRev) props.p_revision = rev.trim();
      const num = eco.trim();
      if (ecoPid && num) {
        // Reuse the ECO if this company already sent one with that number.
        const known = Object.values(vault.state.objects).find((o) => o.type === "eco" && !o.deleted && String(o.props.p_econumber || "").toLowerCase() === num.toLowerCase());
        let ecoId = known && known.id;
        if (!ecoId) {
          const r = await vault.op("createObject", {
            type: "eco", classId: ecoClass.id, title: `${num} ${ecoWhat.trim()}`.trim(), props: { p_econumber: num },
            files: ecoFiles.map(({ name, size, mime, sha, text }) => ({ name, size, mime, sha, text })),
          });
          ecoId = r.id;
        }
        props[ecoPid] = [ecoId];
      }
      await vault.op("createObject", {
        type: "document", classId, title: title.trim() || files[0].name, props,
        files: files.map(({ name, size, mime, sha, text }) => ({ name, size, mime, sha, text })),
      });
      say("Sent. They've been told it arrived.");
      onClose();
    } catch (e2) {
      say(e2.message || "That didn't send.", true);
      setBusy(false);
    }
  };

  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={submit} style={{ maxWidth: 520 }}>
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Send a new revision</h2>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="kv">
          <label>What it is</label>
          <select value={classId} onChange={(e) => setClassId(e.target.value)}>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {needsProduct && (<>
            <label>Part</label>
            <select value={product} onChange={(e) => setProduct(e.target.value)}>
              {products.length === 0 && <option value="">No parts shared yet</option>}
              {products.map((p) => <option key={p.id} value={p.id}>{p.title}{p.props.p_partno ? ` (${p.props.p_partno})` : ""}</option>)}
            </select>
          </>)}
          {needsRev && (<><label>Revision</label><input value={rev} onChange={(e) => setRev(e.target.value)} placeholder="For example C" /></>)}
          <label>Name</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} />
          <label>File</label>
          <div>
            <input type="file" multiple onChange={(e) => pick([...e.target.files])} />
            {files.map((f) => <div key={f.sha} className="small mute">{f.name}</div>)}
          </div>
          {ecoPid && (<>
            <label>Your ECO number</label>
            <input value={eco} onChange={(e) => setEco(e.target.value)} placeholder="Optional, for example ECO-2311" />
            {eco.trim() && (<>
              <label>What changed</label>
              <input value={ecoWhat} onChange={(e) => setEcoWhat(e.target.value)} placeholder="Optional" />
              <label>ECO documents</label>
              <div>
                <input type="file" multiple onChange={(e) => pick([...e.target.files], setEcoFiles)} />
                {ecoFiles.map((f) => <div key={f.sha} className="small mute">{f.name}</div>)}
              </div>
            </>)}
          </>)}
        </div>
        <p className="small mute">It goes to {vault.state.name} for review. Only your company and theirs can see it.</p>
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn g" onClick={onClose}>Cancel</button>
          <button className="btn p" disabled={busy}>{busy ? "Sending…" : "Send"}</button>
        </div>
      </form>
    </div>
  );
}
