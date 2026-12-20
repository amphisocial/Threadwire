import React, { useState } from "react";
import { resetPassword } from "../lib/api.js";

// Opened from the link in a "Reset your Threadwire password" email.
const wrap = { minHeight: "100vh", display: "grid", placeItems: "center", fontFamily: "'Inter',system-ui,sans-serif", color: "#15222D", background: "#F4F6FA", padding: 20 };
const card = { width: "100%", maxWidth: 430, background: "#FFFFFF", border: "1px solid #DCE3EC", borderRadius: 16, padding: 28 };
const input = { fontFamily: "'Inter',system-ui,sans-serif", fontSize: 13, background: "#FFFFFF", border: "1px solid #DCE3EC", borderRadius: 10, padding: "11px 13px", color: "#15222D", width: "100%", outline: "none", marginBottom: 10, boxSizing: "border-box" };
const btn = { fontFamily: "'Inter',system-ui,sans-serif", fontSize: 13, fontWeight: 600, width: "100%", border: "none", borderRadius: 10, padding: "12px", cursor: "pointer", background: "#13233A", color: "#ffffff" };
const muted = { color: "#47606F" };

export default function ResetPassword({ token }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  const submit = async () => {
    setErr("");
    if (pw.length < 10) { setErr("Use at least 10 characters."); return; }
    if (pw !== pw2) { setErr("The two passwords don't match."); return; }
    setBusy(true);
    try { await resetPassword(token, pw); setDone(true); window.history.replaceState({}, "", "/reset-password"); }
    catch (e) { setErr(typeof e.message === "string" && !e.message.startsWith("[object") ? e.message : "That didn't work. Ask for a new reset link."); }
    finally { setBusy(false); }
  };

  return (
    <div style={wrap}>
      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 18 }}>
          <div style={{ width: 30, height: 30, borderRadius: 9, background: "#13233A" }} />
          <span style={{ fontWeight: 800, fontSize: 20 }}>ThreadWire</span>
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 800, margin: "0 0 4px" }}>{done ? "Password changed" : "Choose a new password"}</h1>
        {done ? (
          <>
            <p style={{ ...muted, fontSize: 13.5, margin: "0 0 20px", lineHeight: 1.55 }}>
              You're signed out everywhere. Sign in with your new password. If you use two-factor codes, you'll still need one.
            </p>
            <button style={btn} onClick={() => { window.location.href = "/?login=1"; }}>Sign in</button>
          </>
        ) : !token ? (
          <p style={{ ...muted, fontSize: 13.5, lineHeight: 1.55 }}>This link is missing its code. Open the link from your email again, or ask for a new one from the sign-in page.</p>
        ) : (
          <>
            <p style={{ ...muted, fontSize: 13.5, margin: "0 0 20px" }}>At least 10 characters.</p>
            <input style={input} type="password" autoComplete="new-password" placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
            <input style={input} type="password" autoComplete="new-password" placeholder="Type it again" value={pw2} onChange={(e) => setPw2(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
            {err && <div style={{ color: "#f0563a", fontSize: 12.5, margin: "2px 0 12px" }}>{err}</div>}
            <button style={{ ...btn, opacity: busy ? 0.7 : 1 }} onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save new password"}</button>
          </>
        )}
      </div>
    </div>
  );
}
