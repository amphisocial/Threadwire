import React, { useEffect, useState } from "react";
import { CSS } from "./styles.js";
import { getInstall } from "../store/install.js";

const post = (url, body) => fetch(url, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export default function SignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mfa, setMfa] = useState(false);
  const [setup, setSetup] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [inst, setInst] = useState(undefined);
  const [sent, setSent] = useState(false);
  useEffect(() => { getInstall().then(setInst); }, []);
  const forgot = async () => {
    setErr("");
    if (!email.trim()) { setErr("Enter your work email first."); return; }
    await post("/api/auth/password/forgot", { email }).catch(() => {});
    setSent(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const r = mfa ? await post("/api/auth/mfa/verify", { code }) : await post("/api/auth/login", { email, password });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) { const d = body.detail; throw new Error(typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => (x && x.msg) || "").join(" ") || "Check your details and try again." : "That didn't work. Check your details and try again."); }
      if (!mfa && body.mfa_required) { setSetup(body.mfa_setup || null); setMfa(true); setBusy(false); return; }
      location.reload();
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  };

  return (
    <>
      <style>{CSS}</style>
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20, background: "radial-gradient(900px 400px at 70% -10%, rgba(43,196,176,.14), transparent 60%), var(--bg)" }}>
        <form onSubmit={submit} className="card" style={{ width: "min(400px,100%)", padding: 28 }}>
          <div className="dm-brand" style={{ padding: 0, marginBottom: 18 }}>
            <span className="dm-mark">T</span>
            <span>Threadwire Docs<small>Sign in with your Threadwire account</small></span>
          </div>
          {!mfa ? (
            <>
              <label className="small mute">Work email</label>
              <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required style={{ marginBottom: 12 }} />
              <label className="small mute">Password</label>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </>
          ) : (
            <>
              {setup && (
                <div style={{ marginBottom: 14 }}>
                  <p className="small" style={{ marginTop: 0 }}>Two-step sign-in is required. Scan this with an authenticator app, then enter the code it shows.</p>
                  <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                    <div style={{ width: 132, height: 132, background: "#fff", borderRadius: 8, padding: 6, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: String(setup.qr_svg || "").replace(/svg:/g, "") }} />
                    <div className="small mute">Can't scan? Key:<br /><code style={{ wordBreak: "break-all" }}>{setup.secret}</code></div>
                  </div>
                </div>
              )}
              <label className="small mute">The 6-digit code from your authenticator app</label>
              <input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} required autoFocus />
            </>
          )}
          {err && <div className="small" style={{ color: "var(--red)", marginTop: 10 }}>{err}</div>}
          <button className="btn p" disabled={busy} style={{ width: "100%", justifyContent: "center", marginTop: 18 }}>{busy ? "Signing in…" : mfa ? "Verify" : "Sign in"}</button>
          {inst ? (
            <p className="small mute" style={{ marginTop: 16, marginBottom: 0 }}>
              {sent ? "If that email has an account, a reset link is on its way." : <>New people join by invite from your admin. <a href="#" onClick={(e) => { e.preventDefault(); forgot(); }}>Forgot your password?</a></>}
            </p>
          ) : inst === null && (
            <p className="small mute" style={{ marginTop: 16, marginBottom: 0 }}>
              No account yet? <a href="https://threadwire.ai">Start at threadwire.ai</a>. Or <a href="?demo=1">try the demo vault</a> with example documents.
            </p>
          )}
        </form>
      </div>
    </>
  );
}
