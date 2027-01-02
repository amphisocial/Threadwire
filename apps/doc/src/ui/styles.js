// One stylesheet for the app, in the same dark look as threadwire.ai:
// near-black ground, one teal accent, Inter, flat panels, quiet hover.
export const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
:root{
  --bg:#05070A; --panel:#0B0F15; --panel2:#10151D; --line:rgba(255,255,255,.08); --line2:rgba(255,255,255,.14);
  --ink:#E8EDF2; --ink2:#B4BECB; --mute:#7F8B9C; --teal:#2BC4B0; --teal2:#1E9C8C; --amber:#F0A93B; --red:#F0646A; --blue:#7AA7FF;
  --r:10px;
  --field:#070A0F; --side:#06090D; --topbar:rgba(5,7,10,.92); --sheet:#0A0D12; --hover:rgba(255,255,255,.045); --soft:rgba(255,255,255,.06);
  --hero1:#0A0F14; --hero2:#070A0E; --on-teal:#05070A; --shadow:rgba(0,0,0,.45); --scrim:rgba(0,0,0,.6); --teal-hi:#3BD6C1; --add-ink:#9BEADF; --del-ink:#F7A9AC;
  color-scheme:dark;
}
/* White background, picked with the sun/moon button in the top bar. */
:root[data-theme="light"]{
  --bg:#FFFFFF; --panel:#FFFFFF; --panel2:#F4F6F8; --line:rgba(15,23,42,.09); --line2:rgba(15,23,42,.16);
  --ink:#111827; --ink2:#374151; --mute:#6B7280; --teal:#0F9C8A; --teal2:#0B7E70; --amber:#B86E00; --red:#C9363E; --blue:#2F62D6;
  --field:#FFFFFF; --side:#F7F8FA; --topbar:rgba(255,255,255,.92); --sheet:#FFFFFF; --hover:rgba(15,23,42,.045); --soft:rgba(15,23,42,.06);
  --hero1:#F3FBFA; --hero2:#FFFFFF; --on-teal:#FFFFFF; --shadow:rgba(15,23,42,.14); --scrim:rgba(15,23,42,.35); --teal-hi:#0B8A79; --add-ink:#0B6B5F; --del-ink:#B4232B;
  color-scheme:light;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 Inter,system-ui,-apple-system,Segoe UI,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--teal);text-decoration:none} a:hover{text-decoration:underline}
button{font:inherit;color:inherit}
input,select,textarea{font:inherit;color:var(--ink);background:var(--field);border:1px solid var(--line2);border-radius:8px;padding:8px 10px;outline:none;width:100%}
input:focus,select:focus,textarea:focus{border-color:var(--teal)}
textarea{resize:vertical;min-height:70px}
::selection{background:rgba(43,196,176,.35)}

.dm{display:grid;grid-template-columns:272px 1fr;min-height:100vh}
.dm-side{border-right:1px solid var(--line);background:var(--side);padding:16px 12px;display:flex;flex-direction:column;gap:4px;position:sticky;top:0;height:100vh;overflow:auto}
.dm-brand{display:flex;align-items:center;gap:10px;padding:4px 8px 14px;font-weight:600;letter-spacing:-.01em}
.dm-mark{width:26px;height:26px;border-radius:7px;background:var(--teal);display:grid;place-items:center;color:var(--on-teal);font-weight:700;font-size:13px}
.dm-brand small{display:block;color:var(--mute);font-weight:400;font-size:12px}
.dm-nav{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;color:var(--ink2);cursor:pointer;border:0;background:none;width:100%;text-align:left;font-size:13.5px}
.dm-nav:hover{background:var(--hover);color:var(--ink)}
.dm-nav.on{background:rgba(43,196,176,.12);color:var(--ink)}
.dm-nav .n{margin-left:auto;font-size:11.5px;color:var(--mute);background:var(--soft);border-radius:10px;padding:0 7px}
.dm-nav.on .n{color:var(--teal)}
.dm-sec{color:var(--mute);font-size:11.5px;padding:14px 10px 4px;text-transform:none;letter-spacing:.02em}
.dm-main{min-width:0;display:flex;flex-direction:column}
.dm-top{display:flex;align-items:center;gap:12px;padding:12px 24px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--topbar);backdrop-filter:blur(8px);z-index:20}
.dm-top .grow{flex:1}
.dm-search{position:relative;max-width:560px;flex:1}
.dm-search input{padding-left:34px;background:var(--panel)}
.dm-search svg{position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--mute)}
.dm-body{padding:24px;max-width:1360px;width:100%}

.btn{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--line2);background:var(--panel2);border-radius:8px;padding:7px 12px;cursor:pointer;font-size:13.5px;white-space:nowrap}
.btn:hover{border-color:var(--ink2)}
.btn.p{background:var(--teal);border-color:var(--teal);color:var(--on-teal);font-weight:600}
.btn.p:hover{background:var(--teal-hi)}
.btn.d{color:var(--red)} .btn.d:hover{border-color:var(--red)}
.btn.g{background:transparent;border-color:transparent;color:var(--ink2)} .btn.g:hover{color:var(--ink);background:var(--hover)}
.btn:disabled{opacity:.45;cursor:not-allowed}
.btn.sm{padding:4px 9px;font-size:12.5px}
.iconbtn{border:0;background:none;color:var(--ink2);cursor:pointer;padding:6px;border-radius:7px;display:inline-grid;place-items:center;position:relative}
.iconbtn:hover{background:var(--soft);color:var(--ink)}
.dot{position:absolute;top:3px;right:3px;width:8px;height:8px;border-radius:50%;background:var(--teal)}

h1{font-size:26px;letter-spacing:-.02em;margin:0 0 4px;font-weight:600}
h2{font-size:17px;margin:0 0 12px;font-weight:600;letter-spacing:-.01em}
h3{font-size:14px;margin:0 0 8px;font-weight:600}
.sub{color:var(--mute);margin:0 0 20px}
.mute{color:var(--mute)} .small{font-size:12.5px}
.row{display:flex;align-items:center;gap:10px} .wrap{flex-wrap:wrap} .between{justify-content:space-between}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(2,minmax(0,1fr))} .g3{grid-template-columns:repeat(3,minmax(0,1fr))} .g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);padding:16px}
.card.tight{padding:0}
.stat{font-size:28px;font-weight:600;letter-spacing:-.02em}
.hero{position:relative;overflow:hidden;border:1px solid var(--line);border-radius:14px;padding:28px;margin-bottom:20px;background:
  radial-gradient(800px 260px at 85% -20%, rgba(43,196,176,.16), transparent 60%), linear-gradient(180deg,var(--hero1),var(--hero2))}
.hero canvas{position:absolute;right:0;top:0;height:100%;width:52%;opacity:.9;pointer-events:none}
.hero .in{position:relative;max-width:560px}

.list{width:100%;border-collapse:collapse}
.list th{font-weight:500;color:var(--mute);font-size:12px;text-align:left;padding:8px 12px;border-bottom:1px solid var(--line)}
.list td{padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:middle}
.list tr.click{cursor:pointer} .list tr.click:hover td{background:var(--hover)}
.list tr.sel td{background:rgba(43,196,176,.07)}
.title{display:flex;align-items:center;gap:9px;min-width:0}
.title b{font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ftype{width:30px;height:30px;border-radius:7px;display:grid;place-items:center;background:var(--soft);color:var(--ink2);flex:none;font-size:9.5px;font-weight:700;letter-spacing:.02em}
.chip{display:inline-flex;align-items:center;gap:5px;font-size:12px;padding:2px 8px;border-radius:20px;border:1px solid var(--line2);color:var(--ink2);white-space:nowrap}
.chip i{width:7px;height:7px;border-radius:50%;display:inline-block}
.chip.teal{border-color:rgba(43,196,176,.4);color:var(--teal)} .chip.amber{border-color:rgba(240,169,59,.4);color:var(--amber)} .chip.red{border-color:rgba(240,100,106,.4);color:var(--red)}
.folder{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--line);border-radius:9px;cursor:pointer;background:var(--panel)}
.folder:hover{border-color:var(--line2)}
.crumbs{display:flex;align-items:center;gap:6px;color:var(--mute);font-size:13px;margin-bottom:14px;flex-wrap:wrap}
.crumbs button{border:0;background:none;color:var(--ink2);cursor:pointer;padding:0}
.crumbs button:hover{color:var(--teal)}

.panel{position:fixed;top:0;right:0;bottom:0;width:min(760px,100vw);background:var(--sheet);border-left:1px solid var(--line2);z-index:40;display:flex;flex-direction:column;box-shadow:-30px 0 60px var(--shadow)}
.panel-head{padding:16px 20px;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:flex-start}
.panel-body{overflow:auto;flex:1;padding:18px 20px}
.tabs{display:flex;gap:2px;border-bottom:1px solid var(--line);padding:0 20px;overflow-x:auto}
.tab{border:0;background:none;color:var(--mute);padding:10px 10px;cursor:pointer;border-bottom:2px solid transparent;white-space:nowrap;font-size:13px}
.tab.on{color:var(--ink);border-bottom-color:var(--teal)}
.kv{display:grid;grid-template-columns:150px 1fr;gap:8px 12px;align-items:center}
.kv>label{color:var(--mute);font-size:12.5px}
.preview{border:1px solid var(--line);border-radius:9px;background:var(--sheet);min-height:280px;max-height:62vh;overflow:auto}
.preview pre{white-space:pre-wrap;margin:0;padding:16px;font:13px/1.6 Inter,system-ui,sans-serif;color:var(--ink2)}
.preview iframe{width:100%;height:62vh;border:0;background:#fff}
.preview img{max-width:100%;display:block;margin:auto}
.diff div{font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;padding:0 10px;white-space:pre-wrap}
.diff .add{background:rgba(43,196,176,.12);color:var(--add-ink)} .diff .del{background:rgba(240,100,106,.12);color:var(--del-ink);text-decoration:line-through}
.timeline{border-left:1px solid var(--line2);margin-left:6px;padding-left:16px}
.timeline>div{position:relative;padding-bottom:14px}
.timeline>div:before{content:"";position:absolute;left:-21px;top:6px;width:9px;height:9px;border-radius:50%;background:var(--panel2);border:1px solid var(--line2)}
.timeline>div.sig:before{background:var(--teal);border-color:var(--teal)}
.sigbox{border:1px solid rgba(43,196,176,.35);background:rgba(43,196,176,.06);border-radius:9px;padding:10px 12px;font-size:12.5px}

.modal-bg{position:fixed;inset:0;background:var(--scrim);z-index:60;display:grid;place-items:center;padding:20px}
.modal{background:var(--sheet);border:1px solid var(--line2);border-radius:14px;width:min(720px,100%);max-height:90vh;overflow:auto;padding:22px}
.drop{border:1.5px dashed var(--line2);border-radius:12px;padding:28px;text-align:center;color:var(--ink2);cursor:pointer}
.drop.on{border-color:var(--teal);background:rgba(43,196,176,.06)}
.ai{border:1px solid rgba(122,167,255,.3);background:rgba(122,167,255,.06);border-radius:9px;padding:10px 12px}
.ai .why{color:var(--mute);font-size:12px}
.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:var(--panel2);border:1px solid var(--line2);border-radius:10px;padding:10px 16px;box-shadow:0 10px 30px var(--shadow);z-index:80;max-width:90vw}
.toast.err{border-color:rgba(240,100,106,.5)}
.chat{display:flex;flex-direction:column;gap:14px}
.msg{max-width:780px;padding:12px 14px;border-radius:12px;white-space:pre-wrap}
.msg.me{align-self:flex-end;background:rgba(43,196,176,.12)}
.msg.bot{background:var(--panel);border:1px solid var(--line)}
.cite{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;border-radius:5px;background:rgba(43,196,176,.18);color:var(--teal);font-size:11px;font-weight:600;cursor:pointer;padding:0 4px;margin:0 1px}
.bar{height:8px;border-radius:5px;background:var(--soft);overflow:hidden}
.bar i{display:block;height:100%;background:var(--teal)}
.empty{padding:40px;text-align:center;color:var(--mute)}
.banner{border:1px solid rgba(240,169,59,.35);background:rgba(240,169,59,.07);border-radius:9px;padding:9px 12px;font-size:13px;display:flex;gap:8px;align-items:center}
.banner.teal{border-color:rgba(43,196,176,.35);background:rgba(43,196,176,.06)}
.check{display:flex;align-items:center;gap:8px;cursor:pointer;color:var(--ink2)} .check input{width:auto}
.menu{position:absolute;right:0;top:110%;background:var(--panel2);border:1px solid var(--line2);border-radius:10px;min-width:280px;z-index:50;padding:6px;box-shadow:0 20px 40px var(--shadow)}
.menu .it{padding:8px 10px;border-radius:7px;cursor:pointer;font-size:13px} .menu .it:hover{background:var(--hover)}
.hide-sm{}
@media (max-width: 900px){
  .dm{grid-template-columns:1fr}
  .dm-side{position:fixed;left:0;top:0;z-index:70;width:260px;transform:translateX(-100%);transition:transform .2s}
  .dm-side.open{transform:none}
  .g3,.g4{grid-template-columns:repeat(2,minmax(0,1fr))}
  .g2{grid-template-columns:1fr}
  .dm-body{padding:16px}
  .hide-sm{display:none}
  .kv{grid-template-columns:1fr}
  .hero canvas{display:none}
}
@media (min-width: 901px){ .only-sm{display:none} }

/* Simple layout: four menu items, an inbox of one-button cards */
.dm-big{display:flex;align-items:center;gap:10px;width:100%;text-align:left;border:1px solid transparent;background:none;border-radius:12px;padding:11px 14px;cursor:pointer;color:var(--ink)}
.dm-big b{display:block;font-weight:600;font-size:15px}
.dm-big small{display:block;color:var(--mute);font-size:12.5px;margin-top:1px}
.dm-big:hover{background:var(--hover)}
.dm-big.on{background:rgba(43,196,176,.12);border-color:var(--teal)}
.dm-big .cnt{margin-left:auto;min-width:24px;height:24px;border-radius:12px;background:var(--teal);color:var(--on-teal);font-weight:700;font-size:12.5px;display:grid;place-items:center;padding:0 6px}
.dm-mark.lg{width:34px;height:34px;border-radius:9px;font-size:15px}
.dm-note{padding:12px 10px;border-top:1px solid var(--line);line-height:1.5}
.avatar{width:36px;height:36px;border-radius:50%;border:1px solid var(--line2);background:var(--panel2);color:var(--ink);font-weight:600;font-size:12.5px;cursor:pointer}
.avatar:hover{border-color:var(--teal)}
.ibx-page{max-width:820px}
.eyebrow{color:var(--teal);font-size:12px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;margin-bottom:6px}
h1.big{font-size:30px;letter-spacing:-.02em;margin:0 0 8px}
.ibx-list{border:1px solid var(--line);border-radius:14px;background:var(--panel);overflow:hidden;margin-top:16px}
.ibx{padding:18px 20px;border-top:1px solid var(--line)}
.ibx:first-child{border-top:0}
.ibx-t{display:block;border:0;background:none;padding:0;text-align:left;cursor:pointer;color:var(--ink);font-size:17px;font-weight:600;line-height:1.35}
.ibx-t:hover{color:var(--teal)}
.ibx-n{color:var(--ink2);font-size:13.5px;margin-top:2px}
.ibx-s{color:var(--mute);font-size:14px;margin:4px 0 12px}
.ibx-sec{margin-top:28px}
.ibx-sec h2{margin:0 0 10px;font-size:17px}
.wo-list{display:flex;flex-direction:column;gap:10px}
.wo,.soon{display:flex;flex-direction:column;gap:3px;text-align:left;width:100%;border:1px solid var(--line);background:var(--panel);border-radius:12px;padding:14px 16px;cursor:pointer;color:var(--ink);font-size:14px}
.wo:hover,.soon:hover{border-color:var(--line2)}
.wo b{font-weight:600}
.wo.late{border-color:var(--red)} .wo.late b{color:var(--red)}
.wo.today,.wo.risk{border-color:var(--amber)} .wo.today b,.wo.risk b{color:var(--amber)}
.wo-m{font-weight:500}
.wo-s{color:var(--mute)}
.soon .late{color:var(--red)} .soon .warn,.warn{color:var(--amber)} .soon .teal{color:var(--teal)}
.linkbtn{border:0;background:none;color:var(--teal);cursor:pointer;padding:0;font-size:13.5px}
.linkbtn:hover{text-decoration:underline}
.pills{display:flex;gap:6px;overflow-x:auto;padding-bottom:10px;margin-bottom:14px;border-bottom:1px solid var(--line)}
.pill{flex:none;border:1px solid var(--line2);background:var(--panel);color:var(--ink2);border-radius:20px;padding:5px 12px;cursor:pointer;font-size:13px;white-space:nowrap}
.pill:hover{color:var(--ink)}
.pill.on{background:rgba(43,196,176,.12);border-color:var(--teal);color:var(--ink)}
.pill .n{margin-left:6px;color:var(--teal);font-size:12px}
@media (max-width: 900px){ h1.big{font-size:24px} .ibx{padding:16px} }
/* Versions under each document, and the version view */
.vr{margin-top:10px;border-top:1px solid var(--line);padding-top:6px;display:flex;flex-direction:column;gap:2px}
.vr-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:none;border:0;border-radius:8px;padding:6px 8px;color:var(--ink);cursor:pointer;text-align:left;font:inherit;font-size:13px}
.vr-row:hover{background:var(--hover)}
.vr-row b{font-weight:600;min-width:46px}
.vr-d{margin-left:auto}
.vr .linkbtn{align-self:flex-start;padding:4px 8px}
.card.dl{margin-bottom:10px;cursor:pointer}
.vv-file{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--line);border-radius:10px;margin-bottom:6px}
.vv-file.on{border-color:var(--teal)}
.vv-name{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:none;border:0;color:var(--ink);cursor:pointer;font:inherit;text-align:left;padding:0}
.vv-name b{font-weight:500}
.ibx-r{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 12px}
.ibx-r .chip{background:none;cursor:pointer;font:inherit;font-size:12px}
.ibx-r .chip b{font-weight:600}
button.chip{background:none;cursor:pointer;font-family:inherit}
/* List or map for the ontology */
.seg{display:inline-flex;border:1px solid var(--line2);border-radius:20px;overflow:hidden}
.seg button{background:none;border:0;color:var(--ink2);padding:5px 14px;cursor:pointer;font:inherit;font-size:13px}
.seg button.on{background:rgba(43,196,176,.14);color:var(--ink)}
.ot{display:flex;flex-direction:column;gap:10px}
.ot-node{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:left;background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--teal);border-radius:10px;padding:9px 12px;color:var(--ink);font:inherit;cursor:pointer}
.ot-node:disabled{cursor:default}
.ot-node.center{border-width:2px;border-left-width:5px}
.ot-node b{font-weight:600;font-size:14px;overflow-wrap:anywhere}
.ot-k{font-size:11px;text-transform:uppercase;letter-spacing:.05em}
.ot-group{margin-left:12px;padding-left:14px;border-left:2px solid var(--line2)}
.ot-h{font-size:12px;color:var(--mute);margin:2px 0 6px}
.ot-kids{display:flex;flex-direction:column;gap:6px}
.ot-kids.inner{margin:6px 0 4px 14px;padding-left:12px;border-left:2px dashed var(--line2)}
@media (max-width: 700px){ .vr-d{margin-left:0} .vv-file{padding:8px} }
`;
