import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.jsx";
import SignIn from "./ui/SignIn.jsx";
import Portal from "./ui/Portal.jsx";

// People from a customer get the customer portal; everyone else the full app.
function Shell({ vault }) {
  const [, force] = React.useState(0);
  React.useEffect(() => vault.on(() => force((x) => x + 1)), [vault]);
  return vault.user && vault.user.role === "portal" ? <Portal vault={vault} /> : <App vault={vault} />;
}
import SharedView from "./ui/SharedView.jsx";
import { InviteAccept, ResetPassword } from "./ui/Account.jsx";
import { CSS } from "./ui/styles.js";
import { applyTheme } from "./ui/theme.js";
import { LocalVault, ServerVault, detect, store } from "./store/adapters.js";

applyTheme();

function Boot() {
  const [st, setSt] = useState({ phase: "loading" });
  useEffect(() => {
    (async () => {
      try {
        const d = await detect();
        if (d.kind === "server") {
          const v = await new ServerVault(d.session).init();
          setSt({ phase: "app", vault: v });
        } else if (d.kind === "signin") {
          setSt({ phase: "signin" });
        } else if (d.kind === "denied") {
          setSt({ phase: "denied", detail: d.detail });
        } else if (d.kind === "down") {
          setSt({ phase: "error", detail: "The document service isn't answering right now. Give it a minute and try again." });
        } else {
          { const qs = new URLSearchParams(location.search); if (qs.get("demo") === "1" || qs.get("try") === "1") store.sset("twdocs.demo", "1"); }
          const v = await new LocalVault().init();
          setSt({ phase: "app", vault: v, note: d.note });
        }
      } catch (e) {
        setSt({ phase: "error", detail: e.message });
      }
    })();
  }, []);

  if (st.phase === "app") return <Shell vault={st.vault} />;
  if (st.phase === "signin") return <SignIn />;
  return (
    <>
      <style>{CSS}</style>
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "var(--ink2)", padding: 24, textAlign: "center" }}>
        {st.phase === "loading" && <div>Opening your vault…</div>}
        {st.phase === "denied" && <div><h2>You can't open Threadwire Docs yet</h2><p>{st.detail || "Ask your Threadwire admin for access."}</p>{/(^|\.)threadwire\.ai$/.test(location.hostname) && <a href="https://threadwire.ai">Back to threadwire.ai</a>}</div>}
        {st.phase === "error" && <div><h2>The vault didn't open</h2><p>{st.detail}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>}
      </div>
    </>
  );
}

const shared = location.pathname.match(/^\/s\/([A-Za-z0-9]+)\/?$/);
const token = new URLSearchParams(location.search).get("token");
const page = shared ? <SharedView token={shared[1]} />
  : /^\/invite\/?$/.test(location.pathname) && token ? <InviteAccept token={token} />
  : /^\/reset-password\/?$/.test(location.pathname) && token ? <ResetPassword token={token} />
  : <Boot />;
createRoot(document.getElementById("root")).render(page);
