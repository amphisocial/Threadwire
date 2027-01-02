import React, { useEffect, useRef, useState } from "react";

/* Muted, looping background video. Plays only while on screen, honours
   reduced motion (shows the still instead), and falls back to the still if
   the browser can't play it. */

const prefersReduced = () =>
  typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function LoopVideo({ webm, mp4, poster, className, rate = 1, paused = false, label }) {
  const ref = useRef(null);
  const onScreen = useRef(true);
  const [reduced, setReduced] = useState(false);

  useEffect(() => { setReduced(prefersReduced()); }, []);

  useEffect(() => {
    const v = ref.current;
    if (!v) return undefined;
    v.muted = true; v.defaultMuted = true;
    v.playbackRate = rate;
    const sync = () => {
      if (reduced || paused || !onScreen.current) v.pause();
      else { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    };
    sync();
    let io = null;
    if (typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(([en]) => { onScreen.current = en.isIntersecting; sync(); }, { threshold: 0.01 });
      io.observe(v);
    }
    const onVis = () => { if (document.hidden) v.pause(); else sync(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { io && io.disconnect(); document.removeEventListener("visibilitychange", onVis); };
  }, [reduced, paused, rate]);

  return (
    <video ref={ref} className={className} poster={poster} muted loop playsInline preload="metadata"
      autoPlay={!reduced} aria-label={label} role={label ? "img" : undefined} aria-hidden={label ? undefined : true}
      onLoadedMetadata={(e) => { e.currentTarget.playbackRate = rate; }}>
      {webm && <source src={webm} type="video/webm" />}
      {mp4 && <source src={mp4} type="video/mp4" />}
    </video>
  );
}

/* The 30-second story: plays with sound only when the visitor presses play,
   and loads nothing until then. */
export function StoryVideo({ webm, mp4, poster, label }) {
  const ref = useRef(null);
  const [started, setStarted] = useState(false);
  const start = () => {
    const v = ref.current; if (!v) return;
    setStarted(true); v.muted = false; v.controls = true;
    const p = v.play(); if (p && p.catch) p.catch(() => {});
  };
  return (
    <figure className="tw-story">
      <div className="tw-story-frame">
        <video ref={ref} poster={poster} preload="none" playsInline aria-label={label}
          onPause={(e) => { if (e.currentTarget.ended) e.currentTarget.currentTime = 0; }}>
          {webm && <source src={webm} type="video/webm" />}
          {mp4 && <source src={mp4} type="video/mp4" />}
        </video>
        {!started && (
          <button className="tw-story-play" onClick={start} aria-label="Play the 30-second video with sound">
            <span className="tw-story-btn"><svg width="18" height="18" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.5v9l7-4.5z" fill="currentColor" /></svg></span>
            <span className="tw-story-cap">Watch · 0:30</span>
          </button>
        )}
      </div>
    </figure>
  );
}

export function VideoHero({ webm, mp4, poster, children, footer }) {
  const [paused, setPaused] = useState(false);
  const [reduced, setReduced] = useState(false);
  useEffect(() => { setReduced(prefersReduced()); }, []);
  return (
    <section className="tw-hero tw-vhero">
      <div className="tw-hero-backdrop" aria-hidden="true" />
      <LoopVideo webm={webm} mp4={mp4} poster={poster} className="tw-vhero-video" rate={0.85} paused={paused} />
      <div className="tw-vhero-grid" aria-hidden="true" />
      <div className="tw-hero-scrim" aria-hidden="true" />
      <div className="tw-hero-inner">
        {children}
        <div className="tw-hero-bar tw-vhero-bar">
          <div style={{ flex: 1 }}>{footer}</div>
          {!reduced && (
            <button className="tw-pause" onClick={() => setPaused((p) => !p)} aria-label={paused ? "Play the background video" : "Pause the background video"}>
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

export const VIDEO_CSS = `
  .tw-vhero-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:1;filter:saturate(.78) contrast(1.06) brightness(.6)}
  .tw-vhero-grid{position:absolute;inset:0;z-index:2;pointer-events:none;opacity:.5;
    background:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px) 0 0/48px 48px,linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px) 0 0/48px 48px}
  .tw-vhero-bar{align-items:center;padding-top:18px}
  .tw-stage{margin-top:120px;min-height:clamp(600px,88vh,880px);border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
  .tw-stage .tw-hero-inner{padding-top:96px}
  .tw-gap{display:grid;grid-template-columns:minmax(0,1fr) minmax(260px,360px);gap:64px;align-items:center}
  @media (max-width:980px){.tw-gap{grid-template-columns:1fr;gap:40px}}
  .tw-story{margin:0;justify-self:end;width:100%;max-width:360px}
  @media (max-width:980px){.tw-story{justify-self:center}}
  .tw-story-frame{position:relative;aspect-ratio:9/16;border-radius:22px;overflow:hidden;background:#05070A;
    border:1px solid rgba(255,255,255,.14);box-shadow:0 30px 80px -30px rgba(0,0,0,.8),0 0 0 6px rgba(255,255,255,.03)}
  .tw-story-frame video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
  .tw-story-play{all:unset;cursor:pointer;position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;
    background:linear-gradient(to top,rgba(5,7,10,.55),rgba(5,7,10,.05) 60%)}
  .tw-story-btn{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;color:#05070A;background:#EEF2F6;
    box-shadow:0 0 0 8px rgba(238,242,246,.14);transition:transform .2s ease}
  .tw-story-play:hover .tw-story-btn,.tw-story-play:focus-visible .tw-story-btn{transform:scale(1.06)}
  .tw-story-play:focus-visible{outline:2px solid var(--thread);outline-offset:-4px}
  .tw-story-cap{font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#EEF2F6;font-weight:600}
  .tw-cta-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;opacity:.32;filter:saturate(.6) contrast(1.05)}
  .tw-cta-shade{position:absolute;inset:0;z-index:0;pointer-events:none;background:linear-gradient(90deg,rgba(5,7,10,.96) 0%,rgba(5,7,10,.78) 48%,rgba(5,7,10,.45) 100%)}
  .tw-cta.has-video .tw-cta-in{position:relative;z-index:1}
`;
