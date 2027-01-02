import React, { useMemo, useState, useEffect } from "react";
import { Search as SearchIcon, X, Save } from "lucide-react";
import { useApp, fmtDate, askBox } from "./common.jsx";
import { search, parseQuery } from "../core/search.js";
import { getClass, getWorkflow } from "../core/vault.js";
import { escapeRegExp } from "../core/text.js";
import { VersionRows, VersionView, revsUsing } from "./Versions.jsx";

function Highlight({ text, terms }) {
  if (!text) return null;
  if (!terms.length) return <span>{text}</span>;
  const re = new RegExp("(" + terms.map(escapeRegExp).join("|") + ")", "ig");
  const parts = text.split(re);
  return <span>{parts.map((p, i) => (i % 2 ? <mark key={i} style={{ background: "rgba(43,196,176,.22)", color: "var(--ink)", borderRadius: 3, padding: "0 2px" }}>{p}</mark> : p))}</span>;
}

export default function SearchPage({ initial }) {
  const { state, user, open, run, go, vault } = useApp();
  const [q, setQ] = useState(initial);
  const [ver, setVer] = useState(null);
  const usedIn = (ecoId) => revsUsing(state, ecoId);
  const [f, setF] = useState({});
  useEffect(() => setQ(initial), [initial]);
  // On the company vault, the words are searched in Postgres; the filters
  // still run here. If the server search fails, the browser index is used.
  const words = useMemo(() => parseQuery(state, q).text.trim(), [state, q]);
  const [server, setServer] = useState(null); // { words, rev, hits }
  useEffect(() => {
    if (vault.mode !== "server" || !words || !vault.searchText) return;
    let live = true;
    const t = setTimeout(() => {
      vault.searchText(words).then((hits) => { if (live) setServer({ words, rev: state.rev, hits }); }).catch(() => { if (live) setServer({ words, rev: state.rev, hits: null }); });
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [vault, words, state.rev]);
  const hits = server && server.words === words ? server.hits : null;
  const res = useMemo(() => search(state, user, { q, filters: { ...f, props: f.props || {} }, hits }), [state, user, q, f, hits]);
  const setFilter = (k, v) => setF((x) => { const n = { ...x }; if (v === undefined || v === null || v === "") delete n[k]; else n[k] = v; return n; });
  const setPropFilter = (k, v) => setF((x) => { const props = { ...(x.props || {}) }; if (!v) delete props[k]; else props[k] = v; return { ...x, props }; });
  const active = Object.keys(f).filter((k) => k !== "props").length + Object.keys(f.props || {}).length;

  const saveView = async () => {
    const name = await askBox({ title: "Save as a view", message: "It shows in the row of lists at the top of Documents, grouped by class.", input: q ? `Search: ${q}` : "My view", ok: "Save view" });
    if (!name) return;
    const filter = { ...f, props: { ...(f.props || {}) } };
    // Free words in the query can't be kept as a filter; metadata terms can.
    const { filters } = parseQuery(state, q);
    Object.assign(filter, { ...filters, props: { ...filters.props, ...filter.props } });
    const r = await run("saveView", { name, filter, groupBy: ["class"] }, "View saved.");
    go("view", r.id);
  };

  const Facet = ({ title, entries, label, active: isOn, onPick }) =>
    entries.length ? (
      <div style={{ marginBottom: 16 }}>
        <h3>{title}</h3>
        {entries.slice(0, 8).map(([k, n]) => (
          <button key={k} className={"dm-nav" + (isOn(k) ? " on" : "")} style={{ padding: "5px 8px" }} onClick={() => onPick(isOn(k) ? null : k)}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label(k)}</span> <span className="n">{n}</span>
          </button>
        ))}
      </div>
    ) : null;

  return (
    <div>
      <form className="row" style={{ marginBottom: 14 }} onSubmit={(e) => { e.preventDefault(); go("search", q); }}>
        <div className="dm-search" style={{ maxWidth: "none" }}>
          <SearchIcon size={15} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Words in the file, its name or its details" />
        </div>
        {(q || active > 0) && <button type="button" className="btn g" onClick={() => { setQ(""); setF({}); }}><X size={14} /> Clear</button>}
        <button type="button" className="btn hide-sm" onClick={saveView}><Save size={14} /> Save as view</button>
      </form>
      <p className="small mute" style={{ marginTop: -6 }}>
        Search reads inside every file and its details. Narrow it with words like <code>class:contract</code>, <code>customer:harbor</code>, <code>state:approved</code> or <code>project:dock</code>.
      </p>

      <div className="grid" style={{ gridTemplateColumns: "220px minmax(0,1fr)", alignItems: "start" }}>
        <div className="hide-sm">
          <div style={{ marginBottom: 16 }}>
            <h3>Show</h3>
            <select value={f.type || ""} onChange={(e) => setFilter("type", e.target.value)}>
              <option value="">Everything</option>
              {state.objectTypes.map((t) => <option key={t.id} value={t.id}>{t.plural}</option>)}
            </select>
          </div>
          <Facet title="Class" entries={res.facets.classes} label={(k) => getClass(state, k)?.name || k} active={(k) => f.classId === k} onPick={(k) => setFilter("classId", k)} />
          <Facet title="State" entries={res.facets.states} label={(k) => { const [w, s] = k.split("/"); return getWorkflow(state, w)?.states.find((x) => x.id === s)?.name || s; }} active={(k) => f.state === k.split("/")[1]} onPick={(k) => setFilter("state", k && k.split("/")[1])} />
          <Facet title="Customer" entries={res.facets.customers} label={(k) => state.objects[k]?.title || k} active={(k) => (f.props || {}).p_customer === k} onPick={(k) => setPropFilter("p_customer", k)} />
          <Facet title="Project" entries={res.facets.projects} label={(k) => state.objects[k]?.title || k} active={(k) => (f.props || {}).p_project === k} onPick={(k) => setPropFilter("p_project", k)} />
          <h3>Changed</h3>
          <div className="row" style={{ gap: 6, marginBottom: 10 }}>
            <input type="date" value={f.modifiedFrom || ""} onChange={(e) => setFilter("modifiedFrom", e.target.value)} aria-label="Changed from" />
            <input type="date" value={f.modifiedTo || ""} onChange={(e) => setFilter("modifiedTo", e.target.value)} aria-label="Changed to" />
          </div>
          <label className="check"><input type="checkbox" checked={!!f.includeArchived} onChange={(e) => setFilter("includeArchived", e.target.checked || null)} /> Include archived</label>
        </div>

        <div style={{ minWidth: 0 }}>
          <div className="mute small" style={{ marginBottom: 8 }}>
            {res.total} result{res.total === 1 ? "" : "s"}{q ? ` for “${q}”` : ""}{active ? `, ${active} filter${active === 1 ? "" : "s"} on` : ""}
          </div>
          {res.results.length === 0 && <div className="empty">Nothing matches. Try fewer words, or clear the filters.</div>}
          {res.results.map(({ obj, snippet }) => {
            const cls = getClass(state, obj.classId);
            const cur = obj.versions[obj.versions.length - 1];
            const lr = obj.revs && obj.revs.length ? obj.revs[obj.revs.length - 1] : null;
            return (
              <div key={obj.id} className="card" style={{ marginBottom: 10, cursor: "pointer" }} onClick={() => open(obj.id)}>
                <div className="row between">
                  <b style={{ fontWeight: 500 }}><Highlight text={obj.title} terms={res.terms} /></b>
                  <span className="mute small hide-sm">{obj.props.p_docnumber ? obj.props.p_docnumber + " · " : ""}{cls?.name} · {lr ? "rev " + lr.letter : "v" + cur?.v} · {fmtDate(obj.modifiedAt)}</span>
                </div>
                {snippet && <div className="small" style={{ color: "var(--ink2)", marginTop: 6 }}><Highlight text={snippet} terms={res.terms} /></div>}
                <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  {[].concat(obj.props.p_customer || []).map((id) => state.objects[id] && <span key={id} className="chip">{state.objects[id].title}</span>)}
                  {[].concat(obj.props.p_project || []).map((id) => state.objects[id] && <span key={id} className="chip">{state.objects[id].title}</span>)}
                  {obj.workflow && (() => { const wf = getWorkflow(state, obj.workflow.id); const st = wf && wf.states.find((x) => x.id === obj.workflow.state); return st ? <span className="chip"><i style={{ background: st.color }} />{st.name}</span> : null; })()}
                  {obj.archived && <span className="chip amber">Archived</span>}
                </div>
                {obj.type === "eco" && usedIn(obj.id).map(({ doc, rev }) => (
                  <span key={doc.id + rev} className="chip teal" style={{ marginTop: 8, marginRight: 6, cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); open(doc.id, "files@" + rev); }}>In {doc.props.p_docnumber || doc.title} rev {rev}</span>
                ))}
                {state.objectTypes.find((t) => t.id === obj.type)?.hasFiles && (obj.revs || obj.versions).length > 0 && <VersionRows obj={obj} onPick={(x) => setVer({ obj, ver: x })} />}
              </div>
            );
          })}
        </div>
      </div>
      {ver && <VersionView obj={state.objects[ver.obj.id] || ver.obj} ver={ver.ver} onClose={() => setVer(null)} />}
    </div>
  );
}
