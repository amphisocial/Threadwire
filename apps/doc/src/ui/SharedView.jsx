import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { CSS } from "./styles.js";
import { LocalVault, ServerVault } from "../store/adapters.js";

// The page someone outside the company sees when they open a share link.
// It shows only the shared file's name and a download button.
export default function SharedView({ token }) {
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    (async () => {
      let vault;
      try {
        const r = await fetch("/api/doc/share/" + encodeURIComponent(token));
        const ct = r.headers.get("content-type") || "";
        if (ct.includes("application/json")) vault = new ServerVault({ user: null });
      } catch { /* no document API: this is the browser demo */ }
      if (!vault) vault = await new LocalVault().init();
      const d = await vault.shared(token);
      setSt({ loading: false, d, vault });
    })().catch(() => setSt({ loading: false, d: null }));
  }, [token]);

  const download = async (f) => {
    const url = await st.vault.sharedFileUrl(token, f);
    const a = document.createElement("a");
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <>
      <style>{CSS}</style>
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
        <div className="card" style={{ width: "min(520px,100%)", padding: 28 }}>
          <div className="dm-brand" style={{ padding: 0, marginBottom: 18 }}>
            <span className="dm-mark">T</span>
            <span>Shared with you<small>through Threadwire Docs</small></span>
          </div>
          {st.loading && <p className="mute">Opening…</p>}
          {!st.loading && !st.d && <p>This link has expired or was turned off. Ask whoever sent it for a new one.</p>}
          {!st.loading && st.d && (
            <>
              <h2 style={{ marginBottom: 4 }}>{st.d.title}</h2>
              <p className="small mute" style={{ marginTop: 0 }}>Version {st.d.v} · link works until {new Date(st.d.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>
              {st.d.files.map((f) => (
                <div key={f.i} className="row between" style={{ padding: "10px 0", borderTop: "1px solid var(--line)" }}>
                  <span>{f.name}</span>
                  <button className="btn p sm" onClick={() => download(f)}><Download size={13} /> Download</button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </>
  );
}
