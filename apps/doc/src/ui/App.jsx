import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search as SearchIcon, BarChart3, Settings, Trash2, Bell, Plus, LogOut, Menu, FileText, RotateCcw, Sun, Moon, Users } from "lucide-react";
import { Ctx, ago, askBox } from "./common.jsx";
import { CSS } from "./styles.js";
import { getTheme, setTheme } from "./theme.js";
import Inbox, { inboxItems } from "./Inbox.jsx";
import Customers from "./Customers.jsx";
import Documents from "./Documents.jsx";
import ObjectPanel from "./ObjectPanel.jsx";
import NewDocument from "./NewDocument.jsx";
import Ask from "./Ask.jsx";
import Reports from "./Reports.jsx";
import Admin from "./Admin.jsx";
import { isAdmin } from "../core/vault.js";
import { ProductLinks, LicenseBanner, useInstall } from "./Products.jsx";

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
  const [openTab, setOpenTab] = useState(null);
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
      if (r.page === "o") { setOpenTab(null); setOpenId(r.rest[0]); }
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

  const open = useCallback((id, tab) => {
    setOpenTab(tab || null);
    setOpenId(id);
    vault.op("opened", { id }).catch(() => {});
  }, [vault]);
  const go = (page, ...rest) => { location.hash = "#/" + [page, ...rest.map(encodeURIComponent)].join("/"); };

  const ctx = useMemo(() => ({ vault, state, user, run, open, go, say, newDocument: (opts) => setNewDoc(opts || {}) }), [vault, state, user, run, open, say]);

  const waiting = useMemo(() => inboxItems(state, user).length, [state, user]);
  const unread = state.notifications.filter((n) => !n.read).length;
  const admin = isAdmin(user);

  const r = route;
  const section = r.page === "customers" ? "customers"
    : r.page === "ask" ? "ask"
    : ["search", "view"].includes(r.page) || (r.page === "work" && r.rest[0] && r.rest[0] !== "assigned") ? "documents"
    : ["reports", "admin"].includes(r.page) ? "" : "inbox";
  const nav = (key, page, label, hint, count) => (
    <button className={"dm-big" + (section === key ? " on" : "")} onClick={() => go(page)}>
      <span><b>{label}</b><small>{hint}</small></span>
      {count ? <span className="cnt">{count}</span> : null}
    </button>
  );

  let body;
  if (section === "customers") body = <Customers id={r.rest[0]} />;
  else if (section === "documents") body = <Documents route={r} />;
  else if (r.page === "ask") body = <Ask />;
  else if (r.page === "reports") body = <Reports />;
  else if (r.page === "admin") body = admin ? <Admin tab={r.rest[0] || "structure"} /> : <div className="empty">Only admins can open settings.</div>;
  else body = <Inbox />;

  const initials = user.name.split(" ").map((x) => x[0]).join("").slice(0, 2).toUpperCase();
  const toggleTheme = () => { const t = theme === "light" ? "dark" : "light"; setTheme(t); setThemeState(t); };
  return (
    <Ctx.Provider value={ctx}>
      <style>{CSS}</style>
      <div className="dm">
        <aside className={"dm-side" + (side ? " open" : "")}>
          <div className="dm-brand">
            <span className="dm-mark lg">T</span>
            <span>Threadwire Docs<small>{state.name}</small></span>
          </div>
          {nav("inbox", "home", "Inbox", "What needs you now", waiting)}
          {nav("customers", "customers", "Customers", "What they sent, and their projects")}
          {nav("documents", "search", "Documents", "Find any document")}
          {nav("ask", "ask", "Ask", "Questions about your documents")}
          <ProductLinks inst={inst} admin={admin} onChanged={reloadInst} />
          <div style={{ flex: 1 }} />
          <div className="small mute dm-note">
            {vault.mode === "local" ? "Demo vault with example documents, kept in this browser. " : ""}Settings, templates and reports sit under your name, top right.
          </div>
        </aside>

        <main className="dm-main">
          <div className="dm-top">
            <button className="iconbtn only-sm" onClick={() => setSide((x) => !x)} aria-label="Menu"><Menu size={18} /></button>
            <form className="dm-search" onSubmit={(e) => { e.preventDefault(); go("search", q); }}>
              <SearchIcon size={15} />
              <input placeholder="Search by name, customer, project or state" value={q} onChange={(e) => setQ(e.target.value)} />
            </form>
            <button className="btn p" onClick={() => setNewDoc({})}><Plus size={16} /> <span className="hide-sm">New document</span></button>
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
              <button className="avatar" onClick={() => setWho((x) => !x)} aria-label={`${user.name}, settings and more`} title={user.name}>{initials}</button>
              {who && (
                <div className="menu" onMouseLeave={() => setWho(false)} style={{ width: 280 }}>
                  <div className="it" style={{ cursor: "default" }}><b style={{ fontWeight: 600 }}>{user.name}</b><div className="mute small">{user.role === "admin" ? "Admin" : "Member"}</div></div>
                  {admin && <div className="it" onClick={() => { setWho(false); go("admin"); }}><span className="row"><Settings size={14} /> Settings</span></div>}
                  <div className="it" onClick={() => { setWho(false); go("work", "templates"); }}><span className="row"><FileText size={14} /> Templates</span></div>
                  <div className="it" onClick={() => { setWho(false); go("reports"); }}><span className="row"><BarChart3 size={14} /> Reports</span></div>
                  <div className="it" onClick={() => { setWho(false); go("work", "deleted"); }}><span className="row"><Trash2 size={14} /> Deleted items</span></div>
                  <div className="it" onClick={() => { toggleTheme(); }}><span className="row">{theme === "light" ? <Moon size={14} /> : <Sun size={14} />} {theme === "light" ? "Dark background" : "White background"}</span></div>
                  {vault.mode === "local" && (
                    <>
                      <div className="it mute small" style={{ cursor: "default", borderTop: "1px solid var(--line)" }}><span className="row"><Users size={13} /> Try the demo as someone else</span></div>
                      {state.users.map((u) => (
                        <div key={u.id} className="it" onClick={() => { vault.switchUser(u.id); setWho(false); say(`You're now ${u.name}.`); }}>
                          {u.name} <span className="mute small">{(vault.people().find((p) => p.id === u.id) || {}).title || ""}{u.role === "admin" ? ", admin" : ""}{u.role === "portal" ? `${state.objects[u.customer]?.title || "Customer"}, customer portal` : ""}</span>
                        </div>
                      ))}
                      <div className="it" onClick={async () => { setWho(false); if (await askBox({ title: "Reset the demo vault?", message: "Everything you added here is removed.", ok: "Reset", danger: true })) { await vault.reset(); say("Demo vault reset."); go("home"); } }}><span className="row"><RotateCcw size={14} /> Reset the demo</span></div>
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
      {openId && state.objects[openId] && <ObjectPanel key={openId + ":" + (openTab || "")} id={openId} initialTab={openTab || undefined} onClose={() => { setOpenId(null); if (location.hash.startsWith("#/o/")) history.back(); }} />}
      {openId && !state.objects[openId] && <ObjectPanel.Missing onClose={() => setOpenId(null)} />}
      {newDoc && <NewDocument opts={newDoc} onClose={() => setNewDoc(null)} />}
      {toast && <div className={"toast" + (toast.err ? " err" : "")} role="status">{toast.text}</div>}
    </Ctx.Provider>
  );
}
