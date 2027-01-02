import React, { useEffect, useState } from "react";
import { CSS } from "./styles.js";

// Accepting an invite and resetting a password. On doc.threadwire.ai these
// links open on threadwire.ai; on a private install Docs is the only app, so
// it handles them itself.
const call = async (url, method = "GET", body) => {
  const r = await fetch(url, { method, credentials: "include", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const d = j.detail; throw new Error(typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => (x && x.msg) || "").join(" ") : "That didn't work."); }
  return j;
};

function Frame({ title, sub, children }) {
  return (
    <>
      <style>{CSS}</style>
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20, background: "var(--bg)" }}>
        <div className="card" style={{ width: "min(430px,100%)", padding: 28 }}>
          <div className="dm-brand" style={{ padding: 0, marginBottom: 18 }}><span className="dm-mark">T</span><span>{title}<small>{sub}</small></span></div>
          {children}
        </div>
      </div>
    </>
  );
}

function TwoStep({ setup }) {
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const verify = async () => { setErr(""); try { await call("/api/auth/mfa/verify", "POST", { code }); location.href = "/"; } catch (e) { setErr(e.message); } };
  return (
    <>
      <p className="small" style={{ marginTop: 0 }}>Two-step sign-in is required. Scan this with an authenticator app, then enter the code it shows.</p>
      <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 12 }}>
        <div style={{ width: 132, height: 132, background: "#fff", borderRadius: 8, padding: 6, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: String(setup.qr_svg || "").replace(/svg:/g, "") }} />
        <div className="small mute">Can't scan? Key:<br /><code style={{ wordBreak: "break-all" }}>{setup.secret}</code></div>
      </div>
      <label className="small mute">The 6-digit code</label>
      <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
      {err && <div className="small" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
      <button className="btn p" style={{ width: "100%", justifyContent: "center", marginTop: 14 }} disabled={code.length < 6} onClick={verify}>Verify and open Docs</button>
    </>
  );
}

export function InviteAccept({ token }) {
  const [inv, setInv] = useState(null);
  const [err, setErr] = useState("");
  const [f, setF] = useState({ first_name: "", last_name: "", password: "" });
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState(null);
  useEffect(() => { call("/api/invites/lookup?token=" + encodeURIComponent(token)).then(setInv).catch((e) => setErr(e.message)); }, [token]);
  const submit = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { const r = await call("/api/invites/accept", "POST", { token, ...f, accept_terms: terms }); setSetup(r.mfa_setup); } catch (e2) { setErr(e2.message); }
    setBusy(false);
  };
  if (setup) return <Frame title="Threadwire Docs" sub="One more step"><TwoStep setup={setup} /></Frame>;
  if (!inv) return <Frame title="Threadwire Docs" sub="Your invite">{err ? <p style={{ color: "var(--red)" }}>{err}</p> : <p className="mute">Checking your invite…</p>}</Frame>;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Frame title="Threadwire Docs" sub={`Join ${inv.org.legal_name}${inv.portal_for ? ` as ${inv.portal_for}` : ""}`}>
      <form onSubmit={submit}>
        <p className="small mute" style={{ marginTop: 0 }}>You're setting up {inv.email}.</p>
        <div className="row" style={{ gap: 8 }}>
          <input placeholder="First name" value={f.first_name} onChange={set("first_name")} required />
          <input placeholder="Last name" value={f.last_name} onChange={set("last_name")} required />
        </div>
        <input type="password" autoComplete="new-password" placeholder="Password, at least 10 characters" value={f.password} onChange={set("password")} required style={{ marginTop: 10 }} />
        <label className="check small" style={{ marginTop: 12 }}><input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} /> I agree to the <a href="https://threadwire.ai/terms" target="_blank" rel="noreferrer">Threadwire Terms of Service</a>.</label>
        {err && <div className="small" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
        <button className="btn p" style={{ width: "100%", justifyContent: "center", marginTop: 14 }} disabled={busy || !terms || f.password.length < 10}>{busy ? "Setting up…" : "Create my account"}</button>
      </form>
    </Frame>
  );
}

export function ResetPassword({ token }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const submit = async (e) => { e.preventDefault(); setErr(""); try { await call("/api/auth/password/reset", "POST", { token, password: pw }); setDone(true); } catch (e2) { setErr(e2.message); } };
  return (
    <Frame title="Threadwire Docs" sub="Choose a new password">
      {done ? <><p>Your password is changed.</p><a className="btn p" href="/">Sign in</a></> : (
        <form onSubmit={submit}>
          <input type="password" autoComplete="new-password" placeholder="New password, at least 10 characters" value={pw} onChange={(e) => setPw(e.target.value)} required />
          {err && <div className="small" style={{ color: "var(--red)", marginTop: 8 }}>{err}</div>}
          <button className="btn p" style={{ width: "100%", justifyContent: "center", marginTop: 14 }} disabled={pw.length < 10}>Change password</button>
        </form>
      )}
    </Frame>
  );
}
