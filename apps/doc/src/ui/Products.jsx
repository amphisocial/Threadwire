import React, { useEffect, useState } from "react";
import { Lock, BarChart3, Users, ExternalLink, KeyRound } from "lucide-react";
import { Modal } from "./common.jsx";
import { getInstall, saveLicenseKey } from "../store/install.js";

// The other Threadwire products, shown in the Docs sidebar on a private
// install. One the license includes opens in its own tab; one it doesn't opens
// a short description and, for admins, a place to enter a key that adds it.
const PRODUCTS = {
  delivery: {
    name: "Delivery Intelligence", icon: BarChart3,
    line: "See which projects and orders will land late, weeks before they do.",
    points: ["Reads your ERP, project and supplier data and flags what's at risk.", "Tells you why each order is slipping and what would pull it back.", "Plans and tracks recovery work with the people who own it."],
  },
  workforce: {
    name: "Workforce Management", icon: Users,
    line: "Match the engineering work coming up to the people who can do it.",
    points: ["Shows each discipline's load for the weeks ahead.", "Finds the gaps and the people free to close them.", "Keeps staffing plans in step with project changes."],
  },
};

export function useInstall() {
  const [inst, setInst] = useState(null);
  useEffect(() => { let on = true; getInstall().then((i) => on && setInst(i)); return () => { on = false; }; }, []);
  return [inst, async () => setInst(await getInstall(true))];
}

export function ProductLinks({ inst, admin, onChanged }) {
  const [open, setOpen] = useState(null);
  if (!inst) return null;
  return (
    <>
      <div className="dm-sec">Threadwire products</div>
      {Object.entries(PRODUCTS).map(([k, p]) => {
        const on = inst.products && inst.products[k];
        const Icon = p.icon;
        return on && inst.urls && inst.urls[k]
          ? <a key={k} className="dm-nav" href={inst.urls[k]} target="_blank" rel="noreferrer"><Icon size={16} /> {p.name} <ExternalLink size={12} style={{ marginLeft: "auto", opacity: 0.6 }} /></a>
          : <button key={k} className="dm-nav" onClick={() => setOpen(k)} title="Not turned on yet"><Icon size={16} /> {p.name} <Lock size={12} style={{ marginLeft: "auto", opacity: 0.6 }} /></button>;
      })}
      {open && <LockedProduct product={open} admin={admin} onClose={() => setOpen(null)} onChanged={onChanged} />}
    </>
  );
}

function LockedProduct({ product, admin, onClose, onChanged }) {
  const p = PRODUCTS[product];
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await saveLicenseKey(key.trim());
      const has = r.license && r.license.products.includes(product);
      setMsg({ ok: has, text: has ? `${p.name} is on. It opens in a minute, once Threadwire restarts.` : `The new key is saved, but it doesn't include ${p.name}.` });
      if (has) setKey("");
      onChanged && onChanged();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  };
  return (
    <Modal title={p.name} onClose={onClose}>
      <p style={{ marginTop: 0 }}>{p.line}</p>
      <ul className="small" style={{ paddingLeft: 18, color: "var(--ink2)" }}>{p.points.map((x) => <li key={x}>{x}</li>)}</ul>
      <div className="banner" style={{ margin: "14px 0" }}><Lock size={14} /> {p.name} is installed here, but your license doesn't include it yet.</div>
      {admin ? (
        <>
          <label className="small mute">License key that includes {p.name}</label>
          <textarea rows={3} value={key} onChange={(e) => setKey(e.target.value)} placeholder="TWL1…" style={{ width: "100%", fontFamily: "monospace", fontSize: 12 }} />
          {msg && <div className="small" style={{ color: msg.ok ? "var(--teal)" : "var(--red)", marginTop: 8 }}>{msg.text}</div>}
          <div className="row" style={{ justifyContent: "space-between", marginTop: 14, gap: 8 }}>
            <a className="small" href={`mailto:sales@threadwire.ai?subject=${encodeURIComponent("License for " + p.name)}`}>Ask Threadwire for a key</a>
            <button className="btn p" disabled={busy || !key.trim()} onClick={save}><KeyRound size={14} /> {busy ? "Checking…" : "Turn it on"}</button>
          </div>
        </>
      ) : (
        <p className="small mute" style={{ marginBottom: 0 }}>Ask your Threadwire admin about turning it on.</p>
      )}
    </Modal>
  );
}

// Shown to admins in the last 30 days of the license, and once it's invalid.
export function LicenseBanner({ inst, admin }) {
  if (!inst || !admin) return null;
  if (inst.licensed && (inst.days_left == null || inst.days_left > 30)) return null;
  const text = inst.licensed
    ? `Your Threadwire license ends on ${inst.expires}, in ${inst.days_left} day${inst.days_left === 1 ? "" : "s"}. After that Threadwire stops working until a renewed key is entered.`
    : inst.reason || "The Threadwire license isn't active.";
  return <div className="banner" style={{ margin: "0 0 14px" }}><KeyRound size={14} /> <span>{text} <a href="/install/">Install settings</a></span></div>;
}
