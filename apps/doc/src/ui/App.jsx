import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Home as HomeIcon, Search as SearchIcon, FolderTree, Inbox, Lock, Star, MessageSquare, BarChart3, Settings, Trash2, Bell, Plus,
  Clock, LogOut, Menu, FileText, Building2, FolderKanban, Truck, Box, Package, GitPullRequest, Layers, RotateCcw, Sun, Moon,
} from "lucide-react";
import { Ctx, ago, askBox } from "./common.jsx";
import { CSS } from "./styles.js";
import { getTheme, setTheme } from "./theme.js";
import Home from "./Home.jsx";
import SearchPage from "./Search.jsx";
import Browse from "./Browse.jsx";
import ObjectPanel from "./ObjectPanel.jsx";
import NewDocument from "./NewDocument.jsx";
import Ask from "./Ask.jsx";
import Work from "./Work.jsx";
import Reports from "./Reports.jsx";
import Admin from "./Admin.jsx";
import { isAdmin } from "../core/vault.js";
import { ProductLinks, LicenseBanner, useInstall } from "./Products.jsx";

const TYPE_ICON = { document: FileText, customer: Building2, project: FolderKanban, supplier: Truck, product: Box, shipment: Package, eco: GitPullRequest };

function parseHash() {
  const h = location.hash.replace(/^#\/?/, "");
  const [page, ...rest] = h.split("/");
  return { page: page || "home", rest: rest.map(decodeURIComponent) };
}

export default function App({ vault }) {
  const [, force] = useState(0);
  useEffect(() => vault.on(() => force((x) => x + 1)), [vault]);
  const state = vault.state;
  const user = vault.user;
  const [route, setRoute] = useState(parseHash);
  const [openId, setOpenId] = useState(() => (parseHash().page === "o" ? parseHash().rest[0] : null));
  const [newDoc, setNewDoc] = useState(null);
  const [toast, setToast] = useState(null);
  const [bell, setBell] = useState(false);
  const [theme, setThemeState] = useState(getTheme);
  const [who, setWho] = useState(false);
  const [side, setSide] = useState(false);
  const [q, setQ] = useState("");
  const toastT = useRef();
  const [inst, reloadInst] = useInstall();

  useEffect(() => {
    const on = () => {
      const r = parseHash();
      if (r.page === "o") setOpenId(r.rest[0]);
      else { setRoute(r); setOpenId(null); }
      setSide(false);
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const say = useCallback((text, err) => {
    clearTimeout(toastT.current);
    setToast({ text, err });
    toastT.current = setTimeout(() => setToast(null), err ? 6000 : 3500);
  }, []);

  const run = useCallback(async (op, args, okText) => {
    try {
      const r = await vault.op(op, args);
      if (okText) say(okText);
      return r;
    } catch (e) {
      say(e.message || "That didn't work.", true);
      throw e;
    }
  }, [vault, say]);

  const open = useCallback((id) => {
    setOpenId(id);
    vault.op("opened", { id }).catch(() => {});
  }, [vault]);
  const go = (page, ...rest) => { location.hash = "#/" + [page, ...rest.map(encodeURIComponent)].join("/"); };

  const ctx = useMemo(() => ({ vault, state, user, run, open, go, say, newDocument: (opts) => setNewDoc(opts || {}) }), [vault, state, user, run, open, say]);

  const mine = state.assignments.filter((a) => !a.done && a.assignees.includes(user.id) && !(a.completedBy || []).includes(user.id));
  const objs = Object.values(state.objects);
  const checkedOut = objs.filter((o) => o.checkedOutBy === user.id && !o.deleted);
  const favs = objs.filter((o) => (o.favoritesBy || []).includes(user.id) && !o.deleted);
  const unread = state.notifications.filter((n) => !n.read).length;
  const admin = isAdmin(user);

  const nav = (page, label, Icon, count, extra = []) => {
    const on = route.page === page && (extra.length === 0 || route.rest[0] === extra[0]);
    return (
      <button className={"dm-nav" + (on ? " on" : "")} onClick={() => go(page, ...extra)}>
        <Icon size={16} /> {label} {count ? <span className="n">{count}</span> : null}
      </button>
    );
  };

  let body;
  const r = route;
  if (r.page === "search") body = <SearchPage initial={r.rest[0] || ""} />;
  else if (r.page === "view") body = <Browse viewId={r.rest[0]} path={r.rest.slice(1)} />;
  else if (r.page === "work") body = <Work tab={r.rest[0] || "assigned"} />;
  else if (r.page === "ask") body = <Ask />;
  else if (r.page === "reports") body = <Reports />;
  else if (r.page === "admin") body = admin ? <Admin tab={r.rest[0] || "structure"} /> : <div className="empty">Only admins can open settings.</div>;
  else body = <Home />;

  const views = state.views;
  return (
    <Ctx.Provider value={ctx}>
      <style>{CSS}</style>
      <div className="dm">
        <aside className={"dm-side" + (side ? " open" : "")}>
          <div className="dm-brand">
            <span className="dm-mark">T</span>
            <span>Threadwire Docs<small>{state.name}</small></span>
          </div>
          <button className="btn p" style={{ margin: "0 4px 10px", justifyContent: "center" }} onClick={() => setNewDoc({})}><Plus size={16} /> New document</button>
          {nav("home", "Home", HomeIcon)}
          {nav("search", "Search", SearchIcon)}
          {nav("ask", "Ask your documents", MessageSquare)}
          {nav("work", "Assigned to me", Inbox, mine.length, ["assigned"])}
          {nav("work", "Checked out to me", Lock, checkedOut.length, ["checkedout"])}
          {nav("work", "Favorites", Star, favs.length, ["favorites"])}
          {nav("work", "Recent", Clock, 0, ["recent"])}
          <div className="dm-sec">Views</div>
          {views.map((v) => {
            const t = v.filter && v.filter.type;
            const Icon = (v.builtin || String(v.id).startsWith("v_")) && t && t !== "document" ? TYPE_ICON[t] || Box : v.builtin ? FolderTree : Layers;
            return (
              <button key={v.id} className={"dm-nav" + (r.page === "view" && r.rest[0] === v.id ? " on" : "")} onClick={() => go("view", v.id)}>
                <Icon size={16} /> {v.name}
              </button>
            );
          })}
          <div className="dm-sec">Company</div>
          {nav("reports", "Reports", BarChart3)}
          {nav("work", "Templates", FileText, 0, ["templates"])}
          {nav("work", "Deleted items", Trash2, 0, ["deleted"])}
          {admin && nav("admin", "Settings", Settings)}
          <ProductLinks inst={inst} admin={admin} onChanged={reloadInst} />
          <div style={{ flex: 1 }} />
          {vault.mode === "local" && (
            <div className="small mute" style={{ padding: "10px 8px", borderTop: "1px solid var(--line)" }}>
              Demo vault, kept in this browser.{" "}
              <button className="btn g sm" onClick={async () => { if (await askBox({ title: "Reset the demo vault?", message: "Everything you added here is removed.", ok: "Reset", danger: true })) { await vault.reset(); say("Demo vault reset."); go("home"); } }}><RotateCcw size={13} /> Reset</button>
            </div>
          )}
        </aside>

        <main className="dm-main">
          <div className="dm-top">
            <button className="iconbtn only-sm" onClick={() => setSide((x) => !x)} aria-label="Menu"><Menu size={18} /></button>
            <form className="dm-search" onSubmit={(e) => { e.preventDefault(); go("search", q); }}>
              <SearchIcon size={15} />
              <input placeholder='Search names, contents and metadata. Try: torque  or  class:contract customer:harbor' value={q} onChange={(e) => setQ(e.target.value)} />
            </form>
            <div className="grow" />
            <button className="iconbtn" onClick={() => { const t = theme === "light" ? "dark" : "light"; setTheme(t); setThemeState(t); }}
              aria-label={theme === "light" ? "Switch to dark background" : "Switch to white background"} title={theme === "light" ? "Dark background" : "White background"}>
              {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <div style={{ position: "relative" }}>
              <button className="iconbtn" onClick={() => { setBell((x) => !x); if (unread) vault.op("readNotifications", {}).catch(() => {}); }} aria-label="Notifications">
                <Bell size={18} />{unread ? <span className="dot" /> : null}
              </button>
              {bell && (
                <div className="menu" onMouseLeave={() => setBell(false)} style={{ width: 360 }}>
                  {state.notifications.length === 0 && <div className="it mute">No notifications.</div>}
                  {[...state.notifications].reverse().slice(0, 12).map((n) => (
                    <div key={n.id} className="it" onClick={() => { setBell(false); if (n.objectId) open(n.objectId); }}>
                      <div>{n.text}</div>
                      <div className="mute small">{ago(n.at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={{ position: "relative" }}>
              <button className="btn g" onClick={() => setWho((x) => !x)}>
                <span className="dm-mark" style={{ width: 24, height: 24, fontSize: 11, background: "var(--panel2)", color: "var(--ink)" }}>{user.name.split(" ").map((x) => x[0]).join("").slice(0, 2)}</span>
                <span className="hide-sm">{user.name}</span>
              </button>
              {who && (
                <div className="menu" onMouseLeave={() => setWho(false)}>
                  <div className="it mute small" style={{ cursor: "default" }}>{user.id} · {user.role === "admin" ? "Admin" : "Member"}</div>
                  {vault.mode === "local" && (
                    <>
                      <div className="it mute small" style={{ cursor: "default" }}>Try the demo as someone else:</div>
                      {state.users.map((u) => (
                        <div key={u.id} className="it" onClick={() => { vault.switchUser(u.id); setWho(false); say(`You're now ${u.name}.`); }}>
                          {u.name} <span className="mute small">{(vault.people().find((p) => p.id === u.id) || {}).title || ""}{u.role === "admin" ? ", admin" : ""}{u.role === "portal" ? `${state.objects[u.customer]?.title || "Customer"}, customer portal` : ""}</span>
                        </div>
                      ))}
                    </>
                  )}
                  {vault.mode === "server" && <div className="it" onClick={() => vault.signOut()}><span className="row"><LogOut size={14} /> Sign out</span></div>}
                </div>
              )}
            </div>
          </div>
          <div className="dm-body"><LicenseBanner inst={inst} admin={admin} />{body}</div>
        </main>
      </div>
      {openId && state.objects[openId] && <ObjectPanel id={openId} onClose={() => { setOpenId(null); if (location.hash.startsWith("#/o/")) history.back(); }} />}
      {openId && !state.objects[openId] && <ObjectPanel.Missing onClose={() => setOpenId(null)} />}
      {newDoc && <NewDocument opts={newDoc} onClose={() => setNewDoc(null)} />}
      {toast && <div className={"toast" + (toast.err ? " err" : "")} role="status">{toast.text}</div>}
    </Ctx.Provider>
  );
}
