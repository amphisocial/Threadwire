import React, { useEffect, useRef, useState } from "react";
import { Sparkles, Send } from "lucide-react";
import { useApp } from "./common.jsx";

const EXAMPLES = [
  "What torque do we use on the dock frame bolts?",
  "When does the Harbor Marine agreement expire?",
  "Which documents are waiting for approval?",
  "What are the payment terms on invoice INV-10432?",
];

// Turns "[2]" in an answer into a link to the cited document.
function WithCites({ text, citations, open }) {
  const parts = String(text).split(/(\[\d+\])/g);
  return (
    <span>
      {parts.map((p, i) => {
        const m = p.match(/^\[(\d+)\]$/);
        if (!m) return <React.Fragment key={i}>{p}</React.Fragment>;
        const c = citations.find((x) => x.n === Number(m[1]));
        return c ? <button key={i} className="cite" onClick={() => open(c.id)} title={c.title}>{m[1]}</button> : <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </span>
  );
}

export default function Ask() {
  const { vault, open, state } = useApp();
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState("");
  const end = useRef();
  useEffect(() => { end.current && end.current.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs.length, busy]);

  const scopeIds = () => {
    if (!scope) return null;
    const [k, id] = scope.split(":");
    return Object.values(state.objects).filter((o) => !o.deleted && ([].concat(o.props[k] || []).includes(id) || o.id === id)).map((o) => o.id);
  };

  const ask = async (text) => {
    const question = (text || q).trim();
    if (!question) return;
    setQ("");
    setMsgs((m) => [...m, { me: true, text: question }]);
    setBusy(true);
    try {
      const r = await vault.ask(question, scopeIds());
      setMsgs((m) => [...m, { text: r.text, citations: r.citations || [], source: r.source }]);
    } catch (e) {
      setMsgs((m) => [...m, { text: e.message || "That didn't work. Try again.", citations: [] }]);
    } finally { setBusy(false); }
  };

  const customers = Object.values(state.objects).filter((o) => o.type === "customer" && !o.deleted);
  const projects = Object.values(state.objects).filter((o) => o.type === "project" && !o.deleted);

  return (
    <div style={{ maxWidth: 860 }}>
      <h1><Sparkles size={22} style={{ verticalAlign: -3, color: "var(--teal)" }} /> Ask your documents</h1>
      <p className="sub">Answers come only from documents you're allowed to see, and every answer shows which document it came from.</p>
      <div className="row" style={{ marginBottom: 14 }}>
        <span className="small mute">Look in</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)} style={{ width: "auto" }}>
          <option value="">All my documents</option>
          <optgroup label="Customer">{customers.map((c) => <option key={c.id} value={"p_customer:" + c.id}>{c.title}</option>)}</optgroup>
          <optgroup label="Project">{projects.map((c) => <option key={c.id} value={"p_project:" + c.id}>{c.title}</option>)}</optgroup>
        </select>
      </div>
      <div className="chat">
        {msgs.length === 0 && (
          <div className="row wrap">
            {EXAMPLES.map((e) => <button key={e} className="btn" onClick={() => ask(e)}>{e}</button>)}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={"msg " + (m.me ? "me" : "bot")}>
            <div style={{ whiteSpace: "pre-wrap" }}>{m.me ? m.text : <WithCites text={m.text} citations={m.citations} open={open} />}</div>
            {!m.me && m.citations.length > 0 && (
              <div style={{ marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                {m.citations.map((c) => (
                  <div key={c.n} className="small" style={{ marginBottom: 4, cursor: "pointer" }} onClick={() => open(c.id)}>
                    <span className="cite">{c.n}</span> <b style={{ fontWeight: 500 }}>{c.title}</b>{c.text ? <span className="mute"> · {c.text.slice(0, 140)}{c.text.length > 140 ? "…" : ""}</span> : null}
                  </div>
                ))}
              </div>
            )}
            {!m.me && m.source === "local" && <div className="small mute" style={{ marginTop: 6 }}>Quoted straight from the documents.</div>}
          </div>
        ))}
        {busy && <div className="msg bot mute">Reading the documents…</div>}
        <div ref={end} />
      </div>
      <form className="row" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); ask(); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question about your documents" />
        <button className="btn p" disabled={!q.trim() || busy}><Send size={14} /> Ask</button>
      </form>
    </div>
  );
}
