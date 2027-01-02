import { getInstall } from "./install.js";
// Where the vault lives.
//
// ServerVault: the company vault on Threadwire's server (doc.threadwire.ai).
//   People sign in with their Threadwire account; the document API keeps
//   files and metadata for their company and applies every rule there.
// LocalVault: a demo vault kept in this browser (IndexedDB). Used for the
//   preview and whenever the document API can't be reached, so the app always
//   works. It runs the same rules from src/core/vault.js.

import { applyOp, visibleState, getUser, upgradeVault } from "../core/vault.js";
import { buildDemoVault, DEMO_USERS } from "../core/seed.js";
import { answerLocally } from "../core/ai.js";
import { sha256Hex } from "../core/extract.js";

class Emitter {
  constructor() { this.fns = new Set(); }
  on(fn) { this.fns.add(fn); return () => this.fns.delete(fn); }
  emit() { for (const fn of this.fns) fn(); }
}

// ---------------------------------------------------------------------------
// Browser demo vault
// ---------------------------------------------------------------------------

const DB = "threadwire-docs";
// Browsers that block storage (private windows, sandboxed previews) get an
// in-memory stand-in, so the demo still works; it just isn't kept.
function memoryDb() {
  const stores = { kv: new Map(), blobs: new Map() };
  return {
    memory: true,
    transaction(name) {
      const m = stores[name];
      const t = { oncomplete: null, onerror: null, onabort: null };
      const req = (v) => ({ result: v });
      t.objectStore = () => ({
        get: (k) => req(m.get(k)),
        put: (v, k) => (m.set(k, v), req(k)),
        clear: () => (m.clear(), req(undefined)),
      });
      setTimeout(() => t.oncomplete && t.oncomplete(), 0);
      return t;
    },
  };
}
function idb() {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore("kv");
        r.result.createObjectStore("blobs");
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(memoryDb());
      r.onblocked = () => res(memoryDb());
    } catch {
      res(memoryDb());
    }
  });
}
export const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
  sget(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  sset(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
};
function tx(db, store, mode, fn) {
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const out = fn(t.objectStore(store));
    t.oncomplete = () => res(out && "result" in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

// In the browser demo only: one buyer from a customer in the customer portal,
// with that customer's part shared, so the portal can be tried by switching
// to them. Real vaults never get this person.
export const DEMO_PORTAL_ID = "buyer@harbormarine.example";
function addDemoPortal(s) {
  const cust = Object.values(s.objects).find((o) => o.type === "customer" && o.title === "Harbor Marine Inc.");
  const admin = s.users.find((u) => u.role === "admin");
  if (!cust || !admin || getUser(s, DEMO_PORTAL_ID)) return;
  s.users.push({ id: DEMO_PORTAL_ID, name: "Dana Whitfield", role: "portal", customer: cust.id });
  const now = Date.now();
  for (const o of Object.values(s.objects)) {
    const cs = (o.props && o.props.p_customer) || [];
    if (cs.length === 1 && cs[0] === cust.id && ["c_custdrawing", "c_custbom", "c_shipment"].includes(o.classId)) {
      try { applyOp(s, admin, "setPortal", { id: o.id, on: true }, now); } catch { /* skip */ }
    }
  }
}

export class LocalVault extends Emitter {
  mode = "local";
  async init() {
    this.db = await idb();
    this.urls = new Map();
    let s = await tx(this.db, "kv", "readonly", (st) => st.get("vault"));
    if (!s) s = await this.seed();
    if (upgradeVault(s)) await tx(this.db, "kv", "readwrite", (st) => st.put(s, "vault"));
    this.full = s;
    const saved = store.get("twdocs.user");
    this.user = getUser(s, saved) || s.users.find((u) => u.role === "admin") || s.users[0];
    this.refresh();
    return this;
  }
  async seed() {
    const s = await buildDemoVault({ putBlob: (text, mime) => this.putBlobRaw(new Blob([text], { type: mime })) });
    addDemoPortal(s);
    await tx(this.db, "kv", "readwrite", (st) => st.put(s, "vault"));
    return s;
  }
  async putBlobRaw(blob) {
    const buf = await blob.arrayBuffer();
    const sha = await sha256Hex(buf);
    await tx(this.db, "blobs", "readwrite", (st) => st.put(blob, sha));
    return { sha, size: blob.size };
  }
  refresh() {
    this.state = visibleState(this.full, this.user);
    this.emit();
  }
  persist() {
    clearTimeout(this.t);
    this.t = setTimeout(() => tx(this.db, "kv", "readwrite", (st) => st.put(this.full, "vault")).catch(() => {}), 150);
  }
  async op(name, args) {
    const result = applyOp(this.full, this.user, name, args);
    this.persist();
    this.refresh();
    return result;
  }
  async putFile(f) {
    await tx(this.db, "blobs", "readwrite", (st) => st.put(new Blob([f.buf], { type: f.mime }), f.sha));
    return { sha: f.sha };
  }
  async blobUrl(objectId, sha) {
    if (this.urls.has(sha)) return this.urls.get(sha);
    const blob = await tx(this.db, "blobs", "readonly", (st) => st.get(sha));
    if (!blob) throw new Error("This file isn't in this browser's demo vault.");
    const url = URL.createObjectURL(blob);
    this.urls.set(sha, url);
    return url;
  }
  async blobText(objectId, sha) {
    const blob = await tx(this.db, "blobs", "readonly", (st) => st.get(sha));
    return blob ? blob.text() : "";
  }
  async ask(question, scope) {
    return { ...answerLocally(this.full, this.user, question, { scope }), source: "local" };
  }
  shareUrl(tokenValue) {
    return `${location.origin}/s/${tokenValue}`;
  }
  async shared(tokenValue) {
    const link = this.full.shareLinks.find((x) => x.token === tokenValue);
    if (!link || link.revoked || link.expiresAt < new Date().toISOString()) return null;
    const o = this.full.objects[link.objectId];
    if (!o || o.deleted) return null;
    const v = link.v ? o.versions.find((x) => x.v === link.v) : o.versions[o.versions.length - 1];
    return { title: o.title, v: v.v, expiresAt: link.expiresAt, files: v.files.map((f, i) => ({ name: f.name, size: f.size, mime: f.mime, url: null, sha: f.sha, i })) };
  }
  async sharedFileUrl(tokenValue, file) {
    return this.blobUrl(null, file.sha);
  }
  people() { return DEMO_USERS; }
  async switchUser(id) {
    const u = getUser(this.full, id);
    if (!u) return;
    this.user = u;
    store.set("twdocs.user", id);
    this.refresh();
  }
  async reset() {
    await tx(this.db, "kv", "readwrite", (st) => st.clear());
    await tx(this.db, "blobs", "readwrite", (st) => st.clear());
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.full = await this.seed();
    this.user = this.full.users[0];
    store.del("twdocs.user");
    this.refresh();
  }
}

// ---------------------------------------------------------------------------
// Company vault on the server
// ---------------------------------------------------------------------------

async function j(res) {
  if (res.ok) return res.json();
  let msg = "Something went wrong. Try again.";
  try { const b = await res.json(); const d = b.detail || b.error; if (typeof d === "string") msg = d; else if (Array.isArray(d)) msg = d.map((x) => (x && x.msg) || "").join(" ") || msg; } catch { /* keep default */ }
  const e = new Error(msg);
  e.status = res.status;
  throw e;
}
const send = (method, body) => ({ method, credentials: "include", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

export class ServerVault extends Emitter {
  mode = "server";
  constructor(session) { super(); this.session = session; this.user = session.user; }
  async init() {
    await this.pull();
    this.timer = setInterval(() => { if (document.visibilityState === "visible") this.pull().catch(() => {}); }, 20000);
    return this;
  }
  async pull() {
    const res = await fetch("/api/doc/state?rev=" + (this.state ? this.state.rev : -1), { credentials: "include" });
    if (res.status === 204) return;
    this.state = await j(res);
    this.user = this.state.users.find((u) => u.id === this.user.id) || this.user;
    this.emit();
  }
  async op(name, args) {
    const out = await j(await fetch("/api/doc/op", send("POST", { op: name, args })));
    this.state = out.state;
    this.emit();
    return out.result;
  }
  async putFile(f) {
    return j(await fetch("/api/doc/blob", { method: "PUT", credentials: "include", headers: { "Content-Type": "application/octet-stream", "X-File-Sha256": f.sha }, body: f.buf }));
  }
  async blobUrl(objectId, sha) {
    return `/api/doc/blob/${sha}?obj=${encodeURIComponent(objectId)}`;
  }
  async blobText(objectId, sha) {
    const r = await fetch(await this.blobUrl(objectId, sha), { credentials: "include" });
    return r.ok ? r.text() : "";
  }
  async ask(question, scope) {
    return j(await fetch("/api/doc/ask", send("POST", { question, scope })));
  }
  // Full-text search done by the server in Postgres: ids and scores.
  async searchText(text) {
    const out = await j(await fetch("/api/doc/search?q=" + encodeURIComponent(text), { credentials: "include" }));
    return new Map(out.hits.map((h) => [h.id, h.score]));
  }
  async loadSample() {
    const out = await j(await fetch("/api/doc/sample", send("POST", {})));
    this.state = out.state;
    this.emit();
    return out.count;
  }
  shareUrl(tokenValue) {
    return `${location.origin}/s/${tokenValue}`;
  }
  async shared(tokenValue) {
    const r = await fetch("/api/doc/share/" + encodeURIComponent(tokenValue));
    if (!r.ok) return null;
    const d = await r.json();
    d.files = d.files.map((f, i) => ({ ...f, i, url: `/api/doc/share/${encodeURIComponent(tokenValue)}/file/${i}` }));
    return d;
  }
  async sharedFileUrl(tokenValue, file) { return file.url; }
  async signOut() {
    await fetch("/api/auth/logout", send("POST")).catch(() => {});
    location.reload();
  }
}

// Works out which vault to open: the company vault if the document API
// answers, a sign-in screen if it answers "not signed in", and the browser
// demo vault if there's no document API (the preview, or a dev server).
export async function detect() {
  const qs = new URLSearchParams(location.search);
  // A private install has no demo vault: everything filed there is real work.
  const inst = await getInstall();
  // ?demo=1 here, or ?try=1 from the "Try with sample data" button on threadwire.ai
  if (!inst && (qs.get("demo") === "1" || qs.get("try") === "1" || store.sget("twdocs.demo") === "1")) return { kind: "local" };
  // On the real site, a document service that isn't answering is an error,
  // never a quiet switch to the demo vault (someone could file real work there).
  const live = Boolean(inst) || /(^|\.)threadwire\.ai$/.test(location.hostname);
  try {
    const r = await fetch("/api/doc/session", { credentials: "include" });
    const ct = r.headers.get("content-type") || "";
    if (!ct.includes("application/json")) return live ? { kind: "down" } : { kind: "local" };
    if (r.status === 401) return { kind: "signin", detail: (await r.json()).detail };
    if (r.status === 403) return { kind: "denied", detail: (await r.json()).detail };
    if (r.ok) return { kind: "server", session: await r.json() };
    return live ? { kind: "down" } : { kind: "local", note: "The document service isn't answering right now." };
  } catch {
    return live ? { kind: "down" } : { kind: "local" };
  }
}
