/* =========================================================================
   Shared layout for private sales demos at threadwire.ai/salesdemo/<customer>.
   One page per customer: pass that customer's config (customers/*.js).
   The page is never linked from the site and asks search engines not to
   index it (see the robots meta tag in each demo's index.html).
   ========================================================================= */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search, Send, Sparkles, FileText, BadgeCheck, Wrench, X, ArrowRight, Check, TriangleAlert, Ban, Lock,
  Wind, Gauge, Thermometer, Flame, Zap, SlidersVertical, Disc3, Shield, CarFront, Waves, MapPin, Bot, Layers, Hash,
} from "lucide-react";
import { search, fitStatus, localAnswer, systemPrompt, carLabel } from "./engine.js";
import { mountEngine } from "./scene.js";

const CAT_ICON = { turbo: Gauge, intake: Wind, supercharging: Zap, cooling: Thermometer, exhaust: Flame, shifter: SlidersVertical, suspension: Waves, body: CarFront, wheels: Disc3, covers: Shield, vehicle: Sparkles };
const STATUS = {
  fits: { label: "Fits your car", tone: "ok", Icon: Check },
  check: { label: "Check fitment", tone: "warn", Icon: TriangleAlert },
  no: { label: "Doesn't fit", tone: "bad", Icon: Ban },
};
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const yearsOf = (f) => (f.y ? (f.y[0] === f.y[1] ? String(f.y[0]) : f.y[0] + "-" + f.y[1]) : "");

/* ------------------------------------------------------------------ styles */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
.sd{--bg:#05070A;--bg2:#0B0F14;--panel:#0C1117;--panel2:#10161E;--line:rgba(255,255,255,.09);--line2:rgba(255,255,255,.18);
  --ink:#EEF2F6;--muted:#A2ACB9;--faint:#6C7787;--teal:#2BC4B0;--teal-d:#1FA594;--blue:#6AA6DA;--ok:#3CC47A;--warn:#E8B04B;--bad:#F0646A;
  background:var(--bg);color:var(--ink);font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;min-height:100vh;color-scheme:dark;-webkit-font-smoothing:antialiased}
.sd *{box-sizing:border-box}
.sd a{color:inherit}
.sd p{color:var(--muted);line-height:1.6;margin:0}
.sd-wrap{max-width:1200px;margin:0 auto;padding:0 24px}
.sd-nav{position:sticky;top:0;z-index:30;background:rgba(5,7,10,.72);backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.sd-nav .sd-wrap{display:flex;align-items:center;gap:18px;height:60px}
.sd-logo{display:flex;align-items:center;gap:10px;font-weight:700;letter-spacing:-.01em;text-decoration:none}
.sd-mark{width:26px;height:26px;border-radius:7px;background:var(--teal-d);display:grid;place-items:center;color:#05070A;font-weight:800;font-size:14px}
.sd-x{color:var(--faint);font-weight:400}
.sd-navlinks{display:flex;gap:18px;margin-left:auto}
.sd-navlinks a{color:var(--muted);text-decoration:none;font-size:14px;font-weight:500}
.sd-navlinks a:hover{color:var(--ink)}
.sd-badge{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:4px 9px;border-radius:999px;border:1px solid var(--line2);color:var(--muted)}
.sd-eyebrow{color:var(--teal);font-size:13px;font-weight:600;margin-bottom:14px;display:flex;align-items:center;gap:8px}
.sd-h1{font-size:clamp(34px,5vw,56px);line-height:1.05;letter-spacing:-.03em;margin:0 0 18px;font-weight:700}
.sd-h2{font-size:clamp(26px,3.2vw,36px);line-height:1.12;letter-spacing:-.022em;margin:0 0 10px;font-weight:700}
.sd-sec{padding:84px 0;border-top:1px solid var(--line)}
.sd-hero{position:relative;padding:56px 0 40px;overflow:hidden}
.sd-hero:before{content:"";position:absolute;inset:0;background:radial-gradient(60% 60% at 75% 40%,rgba(43,196,176,.10),transparent 70%),linear-gradient(transparent 0 calc(100% - 1px),var(--line) 0) 0 0/100% 48px,linear-gradient(90deg,transparent 0 calc(100% - 1px),rgba(255,255,255,.03) 0) 0 0/48px 100%;mask-image:linear-gradient(#000 60%,transparent);pointer-events:none}
.sd-herogrid{position:relative;display:grid;grid-template-columns:1.05fr 1fr;gap:36px;align-items:center}
.sd-stage{position:relative;aspect-ratio:1.15/1;border:1px solid var(--line);border-radius:14px;background:radial-gradient(80% 80% at 50% 45%,#0e151d,#06080b);overflow:hidden}
.sd-stage canvas{position:absolute;inset:0;width:100%;height:100%;cursor:grab;touch-action:pan-y}
.sd-stage canvas:active{cursor:grabbing}
.sd-pin{position:absolute;transform:translate(-50%,-140%);width:26px;height:26px;border-radius:999px;border:1px solid var(--teal);background:rgba(5,7,10,.85);color:var(--teal);font-weight:700;font-size:12px;display:grid;place-items:center;cursor:pointer;transition:background .15s,color .15s;padding:0}
.sd-pin:hover,.sd-pin:focus-visible{background:var(--teal);color:#05070A;outline:none}
.sd-legend{position:absolute;left:12px;bottom:12px;right:12px;display:flex;flex-wrap:wrap;gap:6px}
.sd-legend button{font:500 12px Inter,system-ui,sans-serif;color:var(--muted);background:rgba(12,17,23,.85);border:1px solid var(--line);border-radius:6px;padding:4px 8px;cursor:pointer}
.sd-legend button:hover{color:var(--ink);border-color:var(--line2)}
.sd-legend b{color:var(--teal);margin-right:4px}
.sd-stagehint{position:absolute;top:12px;left:12px;font-size:12px;color:var(--faint)}
.sd-search{display:flex;align-items:center;gap:10px;background:var(--panel);border:1px solid var(--line2);border-radius:10px;padding:0 14px;height:52px}
.sd-search:focus-within{border-color:var(--teal)}
.sd-search input{flex:1;background:transparent;border:0;outline:0;color:var(--ink);font:500 16px Inter,system-ui,sans-serif;min-width:0}
.sd-search input::placeholder{color:var(--faint)}
.sd-kbd{font-size:11px;color:var(--faint);border:1px solid var(--line2);border-radius:4px;padding:1px 6px}
.sd-chips{display:flex;flex-wrap:wrap;gap:8px}
.sd-chip{font:500 13px Inter,system-ui,sans-serif;color:var(--muted);background:var(--panel);border:1px solid var(--line);border-radius:999px;padding:6px 12px;cursor:pointer;transition:border-color .12s,color .12s}
.sd-chip:hover{color:var(--ink);border-color:var(--line2)}
.sd-chip[aria-pressed="true"]{color:#05070A;background:var(--teal);border-color:var(--teal)}
.sd-stats{display:flex;gap:28px;margin-top:26px}
.sd-stat b{display:block;font-size:26px;letter-spacing:-.02em}
.sd-stat span{font-size:13px;color:var(--faint)}
.sd-btn{font:600 14px Inter,system-ui,sans-serif;border-radius:8px;padding:10px 16px;border:1px solid var(--line2);background:var(--panel);color:var(--ink);cursor:pointer;display:inline-flex;align-items:center;gap:8px;text-decoration:none}
.sd-btn:hover{border-color:var(--ink)}
.sd-btn-primary{background:#EEF2F6;border-color:#EEF2F6;color:#05070A}
.sd-btn-primary:hover{background:#fff}
.sd-btn-sm{padding:6px 10px;font-size:13px}
.sd-car{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px}
.sd-field label{display:block;font-size:12px;font-weight:600;color:var(--faint);margin-bottom:6px}
.sd-select,.sd-input,.sd-textarea{width:100%;background:var(--panel2);border:1px solid var(--line2);border-radius:8px;color:var(--ink);font:500 14px Inter,system-ui,sans-serif;padding:9px 10px;outline:none}
.sd-select:focus,.sd-input:focus,.sd-textarea:focus{border-color:var(--teal)}
.sd-select option{background:var(--panel)}
.sd-catgrid{display:grid;grid-template-columns:260px 1fr;gap:28px;margin-top:28px}
.sd-side{display:flex;flex-direction:column;gap:16px;position:sticky;top:76px;align-self:start}
.sd-cats{display:flex;flex-direction:column;gap:2px}
.sd-cats button{display:flex;justify-content:space-between;align-items:center;font:500 14px Inter,system-ui,sans-serif;color:var(--muted);background:transparent;border:0;border-radius:6px;padding:7px 10px;cursor:pointer;text-align:left}
.sd-cats button:hover{background:var(--panel);color:var(--ink)}
.sd-cats button[aria-pressed="true"]{background:var(--panel2);color:var(--ink)}
.sd-cats small{color:var(--faint)}
.sd-results{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.sd-card{display:flex;flex-direction:column;gap:10px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px;cursor:pointer;text-align:left;color:inherit;font:inherit;transition:border-color .12s,transform .12s}
.sd-card:hover{border-color:var(--line2);transform:translateY(-1px)}
.sd-card:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
.sd-card h3{font-size:14.5px;line-height:1.35;margin:0;font-weight:600;color:var(--ink)}
.sd-ico{width:34px;height:34px;border-radius:8px;display:grid;place-items:center;background:rgba(43,196,176,.1);color:var(--teal);flex:none}
.sd-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto}
.sd-tag{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;font-weight:600;padding:3px 7px;border-radius:5px;background:rgba(255,255,255,.06);color:var(--muted);white-space:nowrap}
.sd-tag.ok{background:rgba(60,196,122,.13);color:var(--ok)}
.sd-tag.warn{background:rgba(232,176,75,.13);color:var(--warn)}
.sd-tag.bad{background:rgba(240,100,106,.13);color:var(--bad)}
.sd-tag.teal{background:rgba(43,196,176,.12);color:var(--teal)}
.sd-pn{font-variant-numeric:tabular-nums;font-size:12.5px;color:var(--faint)}
.sd-empty{border:1px dashed var(--line2);border-radius:12px;padding:28px;text-align:center;color:var(--muted)}
.sd-understood{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px;color:var(--faint);margin:14px 0 16px;min-height:24px}
.sd-chat{display:grid;grid-template-columns:1fr 320px;gap:20px;margin-top:28px}
.sd-chatbox{background:var(--panel);border:1px solid var(--line);border-radius:14px;display:flex;flex-direction:column;height:560px}
.sd-chathead{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--line)}
.sd-msgs{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:14px}
.sd-msg{max-width:88%;padding:10px 13px;border-radius:12px;font-size:14.5px;line-height:1.55;white-space:pre-wrap}
.sd-msg.me{align-self:flex-end;background:#EEF2F6;color:#05070A;border-bottom-right-radius:4px}
.sd-msg.ai{align-self:flex-start;background:var(--panel2);border:1px solid var(--line);color:var(--ink);border-bottom-left-radius:4px}
.sd-mini{display:flex;flex-direction:column;gap:6px;margin-top:10px}
.sd-mini button{display:flex;align-items:center;gap:8px;text-align:left;background:var(--bg2);border:1px solid var(--line);border-radius:8px;padding:7px 9px;color:var(--ink);font:500 13px Inter,system-ui,sans-serif;cursor:pointer}
.sd-mini button:hover{border-color:var(--line2)}
.sd-composer{display:flex;gap:8px;padding:12px;border-top:1px solid var(--line)}
.sd-typing{display:inline-flex;gap:4px}
.sd-typing i{width:6px;height:6px;border-radius:9px;background:var(--faint);animation:sdb 1s infinite}
.sd-typing i:nth-child(2){animation-delay:.15s}.sd-typing i:nth-child(3){animation-delay:.3s}
@keyframes sdb{0%,80%,100%{opacity:.3}40%{opacity:1}}
.sd-panel{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px}
.sd-pains{display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-top:28px}
.sd-pains div{padding:16px 18px;border-top:1px solid var(--line);font-size:14.5px;line-height:1.5}
.sd-pains .h{border-top:0;font-size:12px;font-weight:700;color:var(--faint);text-transform:uppercase;letter-spacing:.06em;background:var(--bg2)}
.sd-pains .t{color:var(--muted)}
.sd-pains .n{background:rgba(43,196,176,.05);color:var(--ink);border-left:1px solid var(--line)}
.sd-svc{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:28px}
.sd-svclist{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.sd-drawer-bg{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:60;display:flex;justify-content:flex-end}
.sd-drawer{width:min(520px,100%);height:100%;background:var(--bg2);border-left:1px solid var(--line2);overflow:auto;padding:24px}
.sd-row{display:flex;justify-content:space-between;gap:16px;padding:10px 0;border-top:1px solid var(--line);font-size:14px}
.sd-row span:first-child{color:var(--faint)}
.sd-foot{border-top:1px solid var(--line);padding:32px 0 48px;font-size:13px;color:var(--faint)}
.sd-fab{position:fixed;right:20px;bottom:20px;z-index:40}
@media (max-width:960px){.sd-herogrid,.sd-catgrid,.sd-chat,.sd-svc{grid-template-columns:1fr}.sd-side{position:static}.sd-navlinks{display:none}.sd-chatbox{height:520px}}
@media (max-width:560px){.sd-car{grid-template-columns:1fr}.sd-pains{grid-template-columns:1fr}.sd-pains .n{border-left:0}.sd-svclist{grid-template-columns:1fr}.sd-stats{gap:18px}}
@media (prefers-reduced-motion:reduce){.sd *{transition:none!important;animation:none!important}}
`;

/* -------------------------------------------------------------- hero scene */
function EngineStage({ cfg, onPick }) {
  const canvasRef = useRef(null);
  const [pins, setPins] = useState([]);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let ctl = null, raf = 0, stop = false;
    mountEngine(canvasRef.current).then((c) => {
      if (stop) { c && c.dispose(); return; }
      ctl = c;
      if (!c) return;
      setReady(true);
      const loop = () => { raf = requestAnimationFrame(loop); setPins(c.project()); };
      loop();
    });
    return () => { stop = true; cancelAnimationFrame(raf); ctl && ctl.dispose(); };
  }, []);
  return (
    <div className="sd-stage">
      <canvas ref={canvasRef} aria-label="3D view of a twin-turbo engine with numbered parts groups" />
      <div className="sd-stagehint">{ready ? "Drag to turn. Tap a number to see its parts." : "Loading the 3D view"}</div>
      {ready && (cfg.schematic || []).map((s, i) =>
        pins[i] && !pins[i].behind ? (
          <button key={s.n} className="sd-pin" style={{ left: pins[i].x, top: pins[i].y }} onClick={() => onPick(s)} aria-label={s.label} title={s.label}>{s.n}</button>
        ) : null
      )}
      <div className="sd-legend">
        {(cfg.schematic || []).map((s) => (
          <button key={s.n} onClick={() => onPick(s)}><b>{s.n}</b>{s.label}</button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */
function FitTag({ fit }) {
  const s = fit && STATUS[fit.status];
  if (!s) return null;
  return <span className={"sd-tag " + s.tone}><s.Icon size={12} />{fit.status === "fits" ? s.label : cap(fit.reason) || s.label}</span>;
}

function PartCard({ r, cfg, onOpen }) {
  const p = r.part;
  const Icon = CAT_ICON[p.cat] || Layers;
  return (
    <button className="sd-card" onClick={() => onOpen(p)}>
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div className="sd-ico"><Icon size={18} /></div>
        <div style={{ minWidth: 0 }}>
          <h3>{p.name}</h3>
          <div className="sd-pn" style={{ marginTop: 4 }}>{p.pn ? "P/N " + p.pn : "P/N from " + cfg.customer.short + "'s item master"}</div>
        </div>
      </div>
      {p.note && <p style={{ fontSize: 13 }}>{p.note}</p>}
      <div className="sd-meta">
        <FitTag fit={r.fit} />
        {p.sheet && <span className="sd-tag teal"><FileText size={12} />Install sheet</span>}
        {p.video && <span className="sd-tag teal"><FileText size={12} />Install video</span>}
        {p.ownership && <span className="sd-tag"><Lock size={12} />Owners only</span>}
        {p.price ? <span className="sd-tag">${p.price.toFixed(2)}</span> : null}
        {p.stock === "out" && <span className="sd-tag bad">Out of stock</span>}
      </div>
    </button>
  );
}

function PartDrawer({ part, cfg, car, onClose, onAsk, onRequest }) {
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  if (!part) return null;
  const Icon = CAT_ICON[part.cat] || Layers;
  const cat = (cfg.categories || []).find((c) => c.key === part.cat);
  const vlabel = (k) => ((cfg.vehicles || []).find((v) => v.key === k) || { label: k }).label;
  const tlabel = (ks) => (ks || []).map((k) => ((cfg.trims || []).find((t) => t.key === k) || { label: k }).label).join(" or ");
  const r = car && car.vehicle ? { fit: fitStatus(part, car, cfg) } : null;
  return (
    <div className="sd-drawer-bg" onClick={onClose}>
      <aside className="sd-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={part.name}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div className="sd-ico"><Icon size={18} /></div>
          <button className="sd-btn sd-btn-sm" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="sd-eyebrow" style={{ marginBottom: 8 }}>{cat ? cat.label : ""}</div>
        <h2 className="sd-h2" style={{ fontSize: 24 }}>{part.name}</h2>
        {part.note && <p style={{ marginBottom: 12 }}>{part.note}</p>}
        {car && car.vehicle && r && <div style={{ margin: "8px 0 14px" }}><FitTag fit={r.fit} /> <span style={{ fontSize: 13, color: "var(--faint)", marginLeft: 6 }}>for your {carLabel(car, cfg)}</span></div>}
        <div style={{ marginTop: 12 }}>
          <div className="sd-row"><span>Part number</span><span>{part.pn || "From " + cfg.customer.short + "'s item master"}</span></div>
          <div className="sd-row"><span>Install sheet</span><span>{part.sheet || (part.video ? "Install video" : "Not listed")}</span></div>
          <div className="sd-row"><span>Price</span><span>{part.price ? "$" + part.price.toFixed(2) + " on the store" : "From " + cfg.customer.short + "'s price list"}</span></div>
          <div className="sd-row"><span>Stock</span><span>{part.stock === "out" ? "Out of stock on the store" : "Live from inventory"}</span></div>
          {part.ownership && <div className="sd-row"><span>Who can buy</span><span style={{ textAlign: "right" }}>Twin Turbo owners. Checked once against the Owner Registry.</span></div>}
        </div>
        <h3 style={{ fontSize: 14, margin: "22px 0 8px" }}>Fits</h3>
        {(part.fits || []).map((f, i) => (
          <div className="sd-row" key={i}>
            <span>{yearsOf(f)} {vlabel(f.v)}</span>
            <span style={{ color: "var(--muted)", textAlign: "right" }}>{f.only ? "Needs " + tlabel(f.only) : f.not ? "Not for " + tlabel(f.not) : "All"}</span>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 24, flexWrap: "wrap" }}>
          <button className="sd-btn sd-btn-primary" onClick={() => onAsk("Tell me about " + (part.pn || part.name))}><Bot size={16} />Ask about this part</button>
          <button className="sd-btn" onClick={() => onRequest(part)}><Wrench size={16} />Request install</button>
        </div>
      </aside>
    </div>
  );
}

/* --------------------------------------------------------------- assistant */
function Assistant({ cfg, car, chatRef, pending, setPending, onOpen }) {
  const [msgs, setMsgs] = useState(() => [
    { who: "ai", text: "Hi, I'm the " + cfg.customer.short + " parts counter. Ask me about a part, a part number or your car, and I'll answer from the catalogue." },
  ]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("unknown"); // live | local | unknown
  const listRef = useRef(null);
  const history = useRef([]);

  useEffect(() => { listRef.current && (listRef.current.scrollTop = listRef.current.scrollHeight); }, [msgs, busy]);

  const ask = async (text) => {
    const t = (text || "").trim();
    if (!t || busy) return;
    setQ("");
    setMsgs((m) => [...m, { who: "me", text: t }]);
    setBusy(true);
    const local = localAnswer(t, cfg, car);
    let answer = null;
    if (mode !== "local") {
      try {
        const res = await fetch("/api/ai/chat", {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: [...history.current.slice(-6), { role: "user", content: t }], system: systemPrompt(t, cfg, car), page: "salesdemo" }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && typeof data.text === "string" && data.text.trim() && !data.limit) { answer = data.text.trim(); setMode("live"); }
        else setMode("local");
      } catch { setMode("local"); }
    }
    // a short pause keeps the catalogue answers from feeling robotic
    if (!answer) await new Promise((r) => setTimeout(r, 450));
    const final = answer || local.text;
    history.current.push({ role: "user", content: t }, { role: "assistant", content: final });
    setMsgs((m) => [...m, { who: "ai", text: final, parts: local.results.map((r) => r.part), svc: local.services.length > 0 }]);
    setBusy(false);
  };

  useEffect(() => { if (pending) { ask(pending); setPending(null); } }, [pending]); // eslint-disable-line

  return (
    <div className="sd-chat" ref={chatRef}>
      <div className="sd-chatbox">
        <div className="sd-chathead">
          <div className="sd-ico"><Bot size={18} /></div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14.5 }}>{cfg.customer.short} parts counter</div>
            <div style={{ fontSize: 12, color: "var(--faint)" }}>
              {mode === "live" ? "Threadwire AI, answering from the catalogue" : mode === "local" ? "Answering from the catalogue" : "Answers from the catalogue only"}
              {car && car.vehicle ? " · " + carLabel(car, cfg) : ""}
            </div>
          </div>
        </div>
        <div className="sd-msgs" ref={listRef} aria-live="polite">
          {msgs.map((m, i) => (
            <div key={i} className={"sd-msg " + m.who}>
              {m.text}
              {m.parts && m.parts.length > 0 && (
                <div className="sd-mini">
                  {m.parts.map((p) => {
                    const Icon = CAT_ICON[p.cat] || Layers;
                    return (
                      <button key={p.id} onClick={() => onOpen(p)}>
                        <Icon size={15} color="var(--teal)" />
                        <span style={{ flex: 1 }}>{p.name}</span>
                        {p.pn && <span className="sd-pn">{p.pn}</span>}
                        {p.sheet && <FileText size={14} color="var(--teal)" aria-label="Install sheet" />}
                      </button>
                    );
                  })}
                </div>
              )}
              {m.svc && <a className="sd-btn sd-btn-sm" style={{ marginTop: 10 }} href="#service"><Wrench size={14} />Request this service</a>}
            </div>
          ))}
          {busy && <div className="sd-msg ai"><span className="sd-typing"><i /><i /><i /></span></div>}
        </div>
        <form className="sd-composer" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
          <input className="sd-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about a part, a P/N or your car" aria-label="Ask the parts counter" />
          <button className="sd-btn sd-btn-primary" type="submit" disabled={busy} aria-label="Send"><Send size={16} /></button>
        </form>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="sd-panel">
          <div style={{ fontWeight: 600, marginBottom: 10 }}>Try asking</div>
          <div className="sd-chips" style={{ flexDirection: "column", alignItems: "stretch" }}>
            {cfg.sampleQuestions.map((s) => (
              <button key={s} className="sd-chip" style={{ borderRadius: 8, textAlign: "left" }} onClick={() => ask(s)}>{s}</button>
            ))}
          </div>
        </div>
        <div className="sd-panel">
          <div style={{ fontWeight: 600, marginBottom: 6 }}>How it answers</div>
          <p style={{ fontSize: 13.5 }}>Every answer comes from {cfg.customer.short}'s own catalogue, fitment and install sheets. When nothing fits, it says so and hands the question to a tech with the car's details, instead of guessing.</p>
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- service */
function ServiceRequest({ cfg, car, attached, setAttached }) {
  const S = cfg.services;
  const [svc, setSvc] = useState(S.list[0].key);
  const [where, setWhere] = useState(0);
  const [notes, setNotes] = useState("");
  const [sent, setSent] = useState(false);
  const places = (S.where || "").split(/ and |, /).filter(Boolean);
  if (sent) {
    return (
      <div className="sd-panel" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span className="sd-tag ok" style={{ alignSelf: "flex-start" }}><Check size={12} />Request ready</span>
        <div style={{ fontWeight: 600, fontSize: 18 }}>{S.list.find((x) => x.key === svc).label}{places[where] ? " in " + places[where] : ""}</div>
        <p>{car && car.vehicle ? "For a " + carLabel(car, cfg) + ". " : ""}{attached.length ? attached.length + " part" + (attached.length > 1 ? "s" : "") + " attached. " : ""}In the live version this lands with {cfg.customer.short}'s service team as a job with the car, the parts and their install sheets, and the customer gets updates as it moves. Nothing was sent from this demo.</p>
        <button className="sd-btn" style={{ alignSelf: "flex-start" }} onClick={() => { setSent(false); setNotes(""); setAttached([]); }}>Start another</button>
      </div>
    );
  }
  return (
    <form className="sd-panel" style={{ display: "flex", flexDirection: "column", gap: 14 }} onSubmit={(e) => { e.preventDefault(); setSent(true); }}>
      <div className="sd-field">
        <label htmlFor="sd-svc">Work needed</label>
        <select id="sd-svc" className="sd-select" value={svc} onChange={(e) => setSvc(e.target.value)}>
          {S.list.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
      </div>
      {places.length > 1 && (
        <div className="sd-field">
          <label>Where</label>
          <div className="sd-chips">
            {places.map((p, i) => <button type="button" key={p} className="sd-chip" aria-pressed={where === i} onClick={() => setWhere(i)}><MapPin size={12} style={{ marginRight: 4, verticalAlign: -1 }} />{p}</button>)}
          </div>
        </div>
      )}
      <div className="sd-field">
        <label>Car</label>
        <div style={{ fontSize: 14 }}>{car && car.vehicle ? carLabel(car, cfg) : <span style={{ color: "var(--faint)" }}>Pick your car in the catalogue above</span>}</div>
      </div>
      <div className="sd-field">
        <label>Parts</label>
        {attached.length ? (
          <div className="sd-chips">
            {attached.map((p) => (
              <span key={p.id} className="sd-tag teal">{p.name}<button type="button" onClick={() => setAttached(attached.filter((x) => x.id !== p.id))} aria-label={"Remove " + p.name} style={{ background: "none", border: 0, color: "inherit", cursor: "pointer", padding: 0, display: "inline-flex" }}><X size={12} /></button></span>
            ))}
          </div>
        ) : <div style={{ fontSize: 14, color: "var(--faint)" }}>Use "Request install" on any part to add it here</div>}
      </div>
      <div className="sd-field">
        <label htmlFor="sd-notes">Notes for the tech</label>
        <textarea id="sd-notes" className="sd-textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything the shop should know" />
      </div>
      <button className="sd-btn sd-btn-primary" type="submit" style={{ alignSelf: "flex-start" }}><Wrench size={16} />Request the work</button>
      <p style={{ fontSize: 12.5 }}>Demo only: this doesn't send anything.</p>
    </form>
  );
}

/* -------------------------------------------------------------------- page */
export default function SalesDemo({ cfg }) {
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("all");
  const [car, setCar] = useState({ vehicle: "", year: "", trims: [] });
  const [open, setOpen] = useState(null);
  const [pending, setPending] = useState(null);
  const [attached, setAttached] = useState([]);
  const catRef = useRef(null);
  const chatRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    document.title = cfg.customer.name + " · Threadwire demo";
    const k = (e) => { if (e.key === "/" && document.activeElement.tagName !== "INPUT" && document.activeElement.tagName !== "TEXTAREA") { e.preventDefault(); inputRef.current && inputRef.current.focus(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [cfg]);

  const myCar = car.vehicle ? { vehicle: car.vehicle, year: car.year ? +car.year : null, trims: car.trims } : null;
  const vdef = (cfg.vehicles || []).find((v) => v.key === car.vehicle);
  const years = vdef ? Array.from({ length: vdef.years[1] - vdef.years[0] + 1 }, (_, i) => vdef.years[0] + i) : [];
  // offer only the trims that matter for that car's parts
  const carTrims = useMemo(() => {
    if (!car.vehicle) return [];
    const used = new Set();
    for (const p of cfg.catalogue) for (const f of p.fits || []) if (f.v === car.vehicle) [...(f.only || []), ...(f.not || [])].forEach((t) => used.add(t));
    return (cfg.trims || []).filter((t) => used.has(t.key));
  }, [car.vehicle, cfg]);

  const res = useMemo(() => {
    if (query.trim()) return search(query, cfg, myCar);
    // no words typed: list the catalogue, filtered by the chosen car
    const all = search(car.vehicle ? "" : "", cfg, myCar);
    if (car.vehicle) return all;
    return { parsed: null, car: myCar, results: cfg.catalogue.map((p) => ({ part: p, fit: { status: "none" }, score: 0 })), ruledOut: [], hidden: 0 };
  }, [query, cfg, car.vehicle, car.year, car.trims.join(",")]); // eslint-disable-line

  const counts = useMemo(() => {
    const c = {};
    for (const r of res.results) c[r.part.cat] = (c[r.part.cat] || 0) + 1;
    return c;
  }, [res]);
  const shown = res.results.filter((r) => cat === "all" || r.part.cat === cat);
  const parsed = res.parsed;
  const nSheets = new Set(cfg.catalogue.map((p) => p.sheet).filter(Boolean)).size;
  const nPn = cfg.catalogue.filter((p) => p.pn).length;

  const runSearch = (q) => { setQuery(q); setCat("all"); setTimeout(() => catRef.current && catRef.current.scrollIntoView({ behavior: "smooth", block: "start" }), 30); };
  const askChat = (q) => { setOpen(null); setPending(q); setTimeout(() => chatRef.current && chatRef.current.scrollIntoView({ behavior: "smooth", block: "center" }), 30); };
  const requestInstall = (p) => { setAttached((a) => (a.some((x) => x.id === p.id) ? a : [...a, p])); setOpen(null); setTimeout(() => { const el = document.getElementById("service"); el && el.scrollIntoView({ behavior: "smooth" }); }, 30); };

  const understood = [];
  if (parsed) {
    if (parsed.pn) understood.push(["Part number", parsed.pn]);
    if (res.car && res.car.vehicle && (parsed.vehicle || parsed.year)) understood.push(["Car", carLabel(res.car, cfg)]);
    for (const t of parsed.terms) understood.push(["Looking for", t.t + (t.alts.length ? " (also " + t.alts.slice(0, 2).join(", ") + ")" : "")]);
  }

  return (
    <div className="sd">
      <style>{CSS}</style>
      <nav className="sd-nav">
        <div className="sd-wrap">
          <a className="sd-logo" href="/"><span className="sd-mark">T</span>Threadwire <span className="sd-x">×</span> {cfg.customer.name}</a>
          <span className="sd-badge"><Lock size={12} />Private demo</span>
          <div className="sd-navlinks">
            <a href="#catalogue">Catalogue</a><a href="#assistant">Assistant</a><a href="#service">Service</a><a href="#why">What changes</a>
          </div>
        </div>
      </nav>

      <header className="sd-hero">
        <div className="sd-wrap sd-herogrid">
          <div>
            <div className="sd-eyebrow"><Sparkles size={14} />Prepared for {cfg.customer.name}</div>
            <h1 className="sd-h1">{cfg.title}</h1>
            <p style={{ fontSize: 17, marginBottom: 26, maxWidth: 560 }}>{cfg.lede}</p>
            <form onSubmit={(e) => { e.preventDefault(); runSearch(inputRef.current.value); }}>
              <label className="sd-search">
                <Search size={18} color="var(--faint)" />
                <input ref={inputRef} defaultValue="" placeholder="Try: wastegate 1989 twin turbo, or 203.67.2501" aria-label="Search parts" />
                <span className="sd-kbd">/</span>
              </label>
            </form>
            <div className="sd-chips" style={{ marginTop: 12 }}>
              {["Serpentine belt 1990 CTTC", "Double-D 2010 C6 Z06", "S4 shifter 2002", "912.60.9902"].map((s) => (
                <button key={s} className="sd-chip" onClick={() => { inputRef.current.value = s; runSearch(s); }}>{s}</button>
              ))}
            </div>
            <div className="sd-stats">
              <div className="sd-stat"><b>{cfg.catalogue.length}</b><span>parts loaded</span></div>
              <div className="sd-stat"><b>{nPn}</b><span>with part numbers</span></div>
              <div className="sd-stat"><b>{nSheets}</b><span>install sheets</span></div>
              <div className="sd-stat"><b>{(cfg.vehicles || []).length}</b><span>vehicle lines</span></div>
            </div>
          </div>
          <EngineStage cfg={cfg} onPick={(s) => { inputRef.current.value = s.query; runSearch(s.query); }} />
        </div>
      </header>

      <section className="sd-sec" id="catalogue" ref={catRef}>
        <div className="sd-wrap">
          <div className="sd-eyebrow"><Layers size={14} />Catalogue</div>
          <h2 className="sd-h2">Search the way customers talk</h2>
          <p style={{ maxWidth: 680 }}>Type a part, a nickname, a part number or a whole sentence. Pick a car and every part says whether it fits, needs a check, or doesn't.</p>

          <div className="sd-catgrid">
            <aside className="sd-side">
              <div className="sd-car" style={{ gridTemplateColumns: "1fr" }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>My car</div>
                <div className="sd-field">
                  <label htmlFor="sd-v">Model</label>
                  <select id="sd-v" className="sd-select" value={car.vehicle} onChange={(e) => setCar({ vehicle: e.target.value, year: "", trims: [] })}>
                    <option value="">Any car</option>
                    {(cfg.vehicles || []).map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
                  </select>
                </div>
                {vdef && years.length > 1 && (
                  <div className="sd-field">
                    <label htmlFor="sd-y">Year</label>
                    <select id="sd-y" className="sd-select" value={car.year} onChange={(e) => setCar({ ...car, year: e.target.value })}>
                      <option value="">Any year</option>
                      {years.map((y) => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>
                )}
                {carTrims.length > 0 && (
                  <div className="sd-field">
                    <label>Trim and options</label>
                    <div className="sd-chips">
                      {carTrims.map((t) => {
                        const on = car.trims.includes(t.key);
                        return <button key={t.key} className="sd-chip" aria-pressed={on} onClick={() => setCar({ ...car, trims: on ? car.trims.filter((x) => x !== t.key) : [...car.trims, t.key] })}>{t.label}</button>;
                      })}
                    </div>
                  </div>
                )}
              </div>
              <div className="sd-cats" role="group" aria-label="Categories">
                <button aria-pressed={cat === "all"} onClick={() => setCat("all")}>All parts <small>{res.results.length}</small></button>
                {(cfg.categories || []).filter((c) => counts[c.key]).map((c) => (
                  <button key={c.key} aria-pressed={cat === c.key} onClick={() => setCat(c.key)}>{c.label} <small>{counts[c.key]}</small></button>
                ))}
              </div>
            </aside>

            <div>
              <form onSubmit={(e) => e.preventDefault()}>
                <label className="sd-search" style={{ height: 46 }}>
                  <Search size={17} color="var(--faint)" />
                  <input value={query} onChange={(e) => { setQuery(e.target.value); setCat("all"); }} placeholder="Search parts, part numbers or install sheets" aria-label="Search the catalogue" />
                  {query && <button type="button" className="sd-btn sd-btn-sm" onClick={() => setQuery("")} aria-label="Clear search"><X size={14} /></button>}
                </label>
              </form>
              <div className="sd-understood">
                {understood.length ? <>Understood:{understood.map(([k, v], i) => <span key={i} className="sd-tag"><b style={{ color: "var(--faint)", fontWeight: 600 }}>{k}</b>&nbsp;{v}</span>)}</> : <span>{shown.length} parts{car.vehicle ? " for your " + carLabel(myCar, cfg) : ""}</span>}
                {res.ruledOut && res.ruledOut.length > 0 && <span className="sd-tag bad"><Ban size={12} />{res.ruledOut.length} ruled out for your car</span>}
              </div>
              {shown.length ? (
                <div className="sd-results">
                  {shown.map((r) => <PartCard key={r.part.id} r={r} cfg={cfg} onOpen={setOpen} />)}
                </div>
              ) : (
                <div className="sd-empty">
                  <p style={{ marginBottom: 12 }}>{res.ruledOut && res.ruledOut.length ? "Nothing here fits that car. " + cap(res.ruledOut[0].part.name) + " is " + res.ruledOut[0].fit.reason + "." : "No parts match that yet."}</p>
                  <button className="sd-btn" onClick={() => askChat(query || "I need help finding a part")}><Bot size={16} />Ask the parts counter</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="sd-sec" id="assistant">
        <div className="sd-wrap">
          <div className="sd-eyebrow"><Bot size={14} />Assistant</div>
          <h2 className="sd-h2">A parts counter that never closes</h2>
          <p style={{ maxWidth: 680 }}>It knows the catalogue, the fitment rules and the install sheets, and it knows when to hand a question to a person.</p>
          <Assistant cfg={cfg} car={myCar} chatRef={chatRef} pending={pending} setPending={setPending} onOpen={setOpen} />
        </div>
      </section>

      <section className="sd-sec" id="service">
        <div className="sd-wrap">
          <div className="sd-eyebrow"><Wrench size={14} />Service</div>
          <h2 className="sd-h2">{cfg.services.title}, booked online</h2>
          <p style={{ maxWidth: 680 }}>{cfg.services.where}. Covers {cfg.services.covers}.</p>
          <div className="sd-svc">
            <div className="sd-svclist">
              {cfg.services.list.map((s) => (
                <div key={s.key} className="sd-panel" style={{ padding: 14, fontSize: 14, display: "flex", gap: 10, alignItems: "center" }}>
                  <Wrench size={15} color="var(--teal)" style={{ flex: "none" }} />{s.label}
                </div>
              ))}
            </div>
            <ServiceRequest cfg={cfg} car={myCar} attached={attached} setAttached={setAttached} />
          </div>
        </div>
      </section>

      <section className="sd-sec" id="why">
        <div className="sd-wrap">
          <div className="sd-eyebrow"><BadgeCheck size={14} />What changes for {cfg.customer.short}</div>
          <h2 className="sd-h2">From today's store to one thread</h2>
          <div className="sd-pains">
            <div className="h">Today</div><div className="h n">With Threadwire</div>
            {cfg.pains.map((p, i) => (
              <React.Fragment key={i}><div className="t">{p.today}</div><div className="n">{p.here}</div></React.Fragment>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 28, flexWrap: "wrap" }}>
            <a className="sd-btn sd-btn-primary" href="#catalogue"><Search size={16} />Try the search</a>
            <a className="sd-btn" href="#assistant"><Bot size={16} />Ask the parts counter<ArrowRight size={16} /></a>
          </div>
        </div>
      </section>

      <footer className="sd-foot">
        <div className="sd-wrap" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div>A Threadwire demo prepared for {cfg.customer.name}. It isn't the {cfg.customer.name} website, and {cfg.customer.short} hasn't endorsed it.</div>
          <div>{cfg.sourceNote}</div>
          <div><a href="/" style={{ color: "var(--muted)" }}>threadwire.ai</a></div>
        </div>
      </footer>

      <a className="sd-btn sd-btn-primary sd-fab" href="#assistant"><Bot size={16} />Ask</a>
      {open && <PartDrawer part={open} cfg={cfg} car={myCar} onClose={() => setOpen(null)} onAsk={askChat} onRequest={requestInstall} />}
    </div>
  );
}
