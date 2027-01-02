import React, { useEffect, useRef, useState } from "react";
import { SCENES } from "./shopfloor.js";

/* React wrappers around the three.js shop-floor scenes.
   three.js is loaded on demand, only in the browser, so server rendering and
   the product apps are unaffected. If WebGL is not available the hero keeps a
   plain dark backdrop and the copy reads the same. */

const prefersReduced = () =>
  typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const TONE = { red: "#F0646A", amber: "#F0A93B", teal: "#2BC4B0" };
const ADVANCE_MS = 9000;

export function ShopFloorHero({ children, className = "" }) {
  const canvasRef = useRef(null);
  const ctrl = useRef(null);
  const calloutRefs = useRef([]);
  const idxRef = useRef(0);
  const [idx, setIdx] = useState(0);
  const [fading, setFading] = useState(false);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const red = prefersReduced();
    setReduced(red);
    let dead = false;
    let c = null;
    import("./shopfloor.js")
      .then((m) => m.mountShopFloor(canvasRef.current, { scene: 0, callouts: calloutRefs.current, shiftX: 0.13, reducedMotion: red }))
      .then((x) => {
        if (dead) { x && x.dispose(); return; }
        c = x; ctrl.current = x; setReady(!!x);
      })
      .catch(() => setReady(false));
    return () => { dead = true; c && c.dispose(); ctrl.current = null; };
  }, []);

  const show = (i) => {
    if (i === idxRef.current) return;
    idxRef.current = i;
    setFading(true);
    setTimeout(() => {
      ctrl.current && ctrl.current.setScene(i);
      setIdx(i);
      setFading(false);
    }, 320);
  };

  useEffect(() => {
    if (paused || reduced || !ready) return undefined;
    const t = setTimeout(() => show((idx + 1) % SCENES.length), ADVANCE_MS);
    return () => clearTimeout(t);
  }, [idx, paused, reduced, ready]);

  useEffect(() => { ctrl.current && ctrl.current.setPaused(paused); }, [paused]);

  const scene = SCENES[idx];
  return (
    <section className={"tw-hero" + (className ? " " + className : "")}>
      <div className="tw-hero-backdrop" aria-hidden="true" />
      <canvas ref={canvasRef} className={"tw-hero-canvas" + (ready ? " is-ready" : "") + (fading ? " is-fading" : "")} aria-label={`3D view of a ${scene.label.toLowerCase()} shop floor`} role="img" />
      <div className={"tw-callouts" + (fading || !ready ? " is-hidden" : "")} aria-hidden="true">
        {[0, 1].map((j) => {
          const c = scene.callouts[j];
          return (
            <div key={j} ref={(el) => { calloutRefs.current[j] = el; }} className="tw-callout" style={{ "--tone": TONE[c?.tone] || TONE.teal }}>
              {c && (
                <div className="tw-callout-card">
                  <div className="tw-callout-kind">{c.kind}</div>
                  <div className="tw-callout-title">{c.title}</div>
                  <div className="tw-callout-line">{c.line}</div>
                </div>
              )}
              <span className="tw-callout-stem" />
              <span className="tw-callout-dot" />
            </div>
          );
        })}
      </div>
      <div className="tw-hero-scrim" aria-hidden="true" />
      <div className="tw-hero-inner">
        {children}
        <div className="tw-hero-bar">
          <div className="tw-scenes" role="tablist" aria-label="Shop floors">
            {SCENES.map((s, i) => (
              <button key={s.key} role="tab" aria-selected={i === idx} className={"tw-scene-tab" + (i === idx ? " is-on" : "")} onClick={() => show(i)}>
                <span className="tw-scene-num">/0.{i + 1}</span>
                <span className="tw-scene-label">{s.label}</span>
                <span className="tw-scene-sub">{s.sub}</span>
                <span className="tw-scene-progress">
                  {i === idx && ready && !reduced && <span key={idx + (paused ? "p" : "r")} className={"tw-scene-fill" + (paused ? " is-paused" : "")} style={{ animationDuration: ADVANCE_MS + "ms" }} />}
                </span>
              </button>
            ))}
          </div>
          {ready && !reduced && (
            <button className="tw-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the 3D view" : "Pause the 3D view"}>
              {paused
                ? <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7-4.5z" fill="currentColor" /></svg>
                : <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5h2v9H3zM7 1.5h2v9H7z" fill="currentColor" /></svg>}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/* A small, self-rotating view of one scene. It mounts only when it comes near
   the viewport, so the page doesn't start four 3D views at once. */
export function ShopFloorTile({ scene = 0 }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === "undefined") { setNear(true); return undefined; }
    const io = new IntersectionObserver(([en]) => { if (en.isIntersecting) { setNear(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return undefined;
    let dead = false;
    let c = null;
    import("./shopfloor.js")
      .then((m) => m.mountShopFloor(canvasRef.current, { scene, orbit: "full", parallax: false, shadows: false, reducedMotion: prefersReduced() }))
      .then((x) => { if (dead) { x && x.dispose(); return; } c = x; setReady(!!x); })
      .catch(() => setReady(false));
    return () => { dead = true; c && c.dispose(); };
  }, [near, scene]);

  const s = SCENES[scene];
  return (
    <div ref={wrapRef} className="tw-tile3d">
      <div className="tw-tile3d-view">
        <div className="tw-hero-backdrop" aria-hidden="true" />
        {near && <canvas ref={canvasRef} className={"tw-tile3d-canvas" + (ready ? " is-ready" : "")} role="img" aria-label={`3D view of a ${s.label.toLowerCase()} shop floor`} />}
      </div>
      <div className="tw-tile3d-cap">
        <span className="tw-scene-num">/0.{scene + 1}</span>
        <span className="tw-tile3d-label">{s.label}</span>
        <span className="tw-tile3d-sub">{s.sub}</span>
      </div>
    </div>
  );
}

export const SHOPFLOOR_CSS = `
  .tw-hero{position:relative;overflow:hidden;margin-top:-59px;min-height:clamp(640px,94vh,920px);background:#05070A;display:flex;align-items:flex-end;isolation:isolate}
  .tw-hero-backdrop{position:absolute;inset:0;z-index:0;
    background:
      radial-gradient(80% 70% at 68% 38%, rgba(43,196,176,.10), transparent 60%),
      radial-gradient(60% 60% at 80% 70%, rgba(63,127,192,.10), transparent 65%),
      linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px) 0 0/48px 48px,
      linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px) 0 0/48px 48px,
      #05070A}
  .tw-hero-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;opacity:0;transition:opacity .9s ease}
  .tw-hero-canvas.is-ready{opacity:1}
  .tw-hero-canvas.is-ready.is-fading{opacity:0;transition:opacity .3s ease}
  .tw-hero-scrim{position:absolute;inset:0;z-index:2;pointer-events:none;
    background:
      linear-gradient(to top, #05070A 0%, rgba(5,7,10,.92) 18%, rgba(5,7,10,.35) 46%, rgba(5,7,10,0) 64%),
      linear-gradient(to right, rgba(5,7,10,.78) 0%, rgba(5,7,10,.25) 42%, rgba(5,7,10,0) 62%),
      linear-gradient(to bottom, rgba(5,7,10,.7) 0, rgba(5,7,10,0) 140px)}
  .tw-callouts{position:absolute;inset:0;z-index:3;pointer-events:none;transition:opacity .35s}
  .tw-callouts.is-hidden{opacity:0}
  .tw-callout{position:absolute;left:0;top:0;opacity:0;transition:opacity .4s;will-change:transform}
  .tw-callout-card{position:absolute;left:0;bottom:22px;transform:translateX(-50%);width:max-content;max-width:270px;
    background:rgba(9,13,18,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
    border:1px solid rgba(255,255,255,.12);border-top:2px solid var(--tone);border-radius:4px;padding:9px 12px 10px}
  .tw-callout-kind{font-size:10.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--tone);margin-bottom:3px}
  .tw-callout-title{font-size:13px;font-weight:600;color:#EEF2F6;line-height:1.3}
  .tw-callout-line{font-size:12px;color:#A2ACB9;line-height:1.35;margin-top:2px}
  .tw-callout-stem{position:absolute;left:-.5px;bottom:4px;width:1px;height:18px;background:linear-gradient(var(--tone),rgba(255,255,255,0))}
  .tw-callout-dot{position:absolute;left:-4px;top:-4px;width:8px;height:8px;border-radius:50%;background:var(--tone);box-shadow:0 0 0 4px rgba(255,255,255,.08),0 0 18px var(--tone)}
  .tw-hero-inner{position:relative;z-index:4;width:100%;max-width:1240px;margin:0 auto;padding:150px 28px 28px}
  .tw-hero-bar{display:flex;align-items:stretch;gap:10px;margin-top:56px;border-top:1px solid rgba(255,255,255,.12)}
  .tw-scenes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));flex:1}
  .tw-scene-tab{all:unset;cursor:pointer;display:grid;grid-template-columns:auto 1fr;column-gap:10px;row-gap:2px;padding:16px 18px 18px 0;position:relative;color:#6C7787;transition:color .2s}
  .tw-scene-tab:hover,.tw-scene-tab.is-on{color:#EEF2F6}
  .tw-scene-tab:focus-visible{outline:2px solid #2BC4B0;outline-offset:2px}
  .tw-scene-num{font-size:11px;font-variant-numeric:tabular-nums;color:#6C7787;padding-top:2px}
  .tw-scene-label{font-size:15px;font-weight:600}
  .tw-scene-sub{grid-column:2;font-size:12.5px;color:#6C7787}
  .tw-scene-progress{position:absolute;left:0;right:18px;top:-1px;height:1px;background:transparent}
  .tw-scene-tab.is-on .tw-scene-progress{background:rgba(255,255,255,.18)}
  .tw-scene-fill{display:block;height:100%;width:100%;background:#2BC4B0;transform-origin:left;animation:twFill linear forwards}
  .tw-scene-fill.is-paused{animation-play-state:paused}
  @keyframes twFill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
  .tw-pause{all:unset;cursor:pointer;align-self:center;width:34px;height:34px;display:grid;place-items:center;border:1px solid rgba(255,255,255,.22);border-radius:50%;color:#EEF2F6}
  .tw-pause:hover{border-color:#EEF2F6}
  .tw-pause:focus-visible{outline:2px solid #2BC4B0;outline-offset:2px}

  .tw-tile3d{border:1px solid var(--line);background:var(--panel);border-radius:4px;overflow:hidden}
  .tw-tile3d-view{position:relative;aspect-ratio:4/3}
  .tw-tile3d-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .9s}
  .tw-tile3d-canvas.is-ready{opacity:1}
  .tw-tile3d-cap{display:grid;grid-template-columns:auto 1fr;column-gap:10px;padding:14px 16px 16px;border-top:1px solid var(--line)}
  .tw-tile3d-label{font-size:15px;font-weight:600;color:var(--ink)}
  .tw-tile3d-sub{grid-column:2;font-size:13px;color:var(--muted)}

  @media (max-width:820px){
    .tw-callouts{display:none}
    .tw-hero-inner{padding-top:120px}
    .tw-scenes{grid-template-columns:repeat(3,auto);overflow-x:auto}
    .tw-scene-sub{display:none}
  }
  @media (prefers-reduced-motion: reduce){.tw-hero-canvas,.tw-callout,.tw-callouts{transition:none}}
`;
