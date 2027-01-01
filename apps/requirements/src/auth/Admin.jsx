import React, { useEffect, useState, useCallback, useMemo } from "react";
import { AGENT_META, DEFAULT_PROMPTS, loadPrompts, savePrompt, isCustomized } from "../workbench/prompts.js";
import {
  listInvites, createInvite, revokeInvite,
  importEntities, importData, listEvents, sampleUrl,
  adminUsage, updateMember, billingCheckout, importFromSource,
  listDataSources, createDataSource, syncDataSource,
  listDocuments, uploadDocument, loadSampleDocs, docDownloadUrl,
  updateSettings, loadSampleDataset, sampleCsvUrl,
  platformOrgs, setCompanyProducts, platformOrgUsers, setUserProducts,
  setMemberAllocation, approveMember, companyPlan, setCompanyPlan,
  resetTwoStep, listLicenses, issueLicense,
} from "../lib/api.js";

/* Size and plan helpers shared by the License and Users tabs. */
const fmtBytes = (n) => {
  if (!n) return "0 GB";
  const gb = n / 1024 ** 3;
  if (gb >= 1024) return (gb / 1024).toFixed(gb >= 10240 ? 0 : 1) + " TB";
  if (gb >= 1) return gb.toFixed(gb >= 10 ? 0 : 1) + " GB";
  return Math.max(1, Math.round(n / 1024 ** 2)) + " MB";
};
const fmtGb = (gb) => (gb >= 1024 ? (gb / 1024).toFixed(gb % 1024 ? 1 : 0) + " TB" : gb + " GB");
const planRange = (p) => (p.users == null ? `${p.min_users}+ users` : `${p.min_users} to ${p.users} users`);

function Meter({ used, max, label, fmt = (x) => x }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  const tone = max && pct >= 100 ? C.red : max && pct >= 80 ? "#C27A00" : C.amber;
  return (
    <div style={{ flex: 1, minWidth: 220 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: C.muted, marginBottom: 6 }}>
        <span>{label}</span>
        <span style={{ color: tone, fontWeight: 600 }}>{fmt(used)}{max != null ? ` of ${fmt(max)}` : " · no limit"}</span>
      </div>
      <div style={{ height: 8, borderRadius: 5, background: C.bg2, overflow: "hidden" }}>
        <div style={{ width: (max ? pct : 4) + "%", height: "100%", background: tone }} />
      </div>
    </div>
  );
}

const PRODUCT_LIST = [
  { key: "delivery", name: "Delivery Intelligence" },
  { key: "workforce", name: "Workforce Intelligence" },
  { key: "requirements", name: "Requirements Intelligence" },
];

/* ---- design tokens (must match ThreadWire.jsx) ---- */
const C = {
  bg: "#F4F6FA", bg2: "#EEF2F7", panel: "#FFFFFF", panel2: "#F5F8FC",
  line: "#DCE3EC", line2: "#C6D2E0",
  ink: "#15222D", muted: "#47606F", faint: "#8093A0",
  amber: "#0B7A6E", thread: "#2F6690", green: "#4dcb80",
  red: "#f26249", blue: "#6ab4ff",
};
const mono = "'Inter',system-ui,sans-serif";
const disp = "'Inter',system-ui,sans-serif";

const inp = {
  fontFamily: mono, fontSize: 13, background: "rgba(255,255,255,.04)",
  border: `1px solid ${C.line2}`, borderRadius: 9, padding: "10px 12px",
  color: C.ink, width: "100%", outline: "none", boxSizing: "border-box",
};
const btn = {
  fontFamily: mono, fontSize: 12.5, fontWeight: 600, borderRadius: 9,
  padding: "9px 14px", cursor: "pointer", border: `1px solid ${C.line2}`,
  background: C.panel2, color: C.ink, display: "inline-flex", alignItems: "center", gap: 6,
};
const btnP = { ...btn, background: `#13233A`, border: "none", color: "#ffffff" };
const card = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 20 };
const eyebrow = { fontFamily: mono, fontSize: 10.5, letterSpacing: ".04em", textTransform: "uppercase", color: C.amber, marginBottom: 12 };

function Tag({ tone, children }) {
  const cols = { green: C.green, red: C.red, blue: C.blue, amber: C.amber, muted: C.faint, thread: C.thread };
  const c = cols[tone] || C.faint;
  return <span style={{ fontFamily: mono, fontSize: 10.5, padding: "2px 8px", borderRadius: 6, color: c, background: c + "22", whiteSpace: "nowrap" }}>{children}</span>;
}

function TabBar({ tabs, active, setActive }) {
  return (
    <div style={{ display: "flex", gap: 4, background: C.bg2, border: `1px solid ${C.line}`, borderRadius: 12, padding: 4, marginBottom: 28 }}>
      {tabs.map(({ id, label, icon }) => (
        <button key={id} onClick={() => setActive(id)} style={{
          flex: 1, fontFamily: mono, fontSize: 13, fontWeight: 600, borderRadius: 9, padding: "10px 14px",
          border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 7,
          background: active === id ? C.panel2 : "transparent",
          color: active === id ? C.ink : C.faint,
          borderBottom: active === id ? `2px solid ${C.amber}` : "2px solid transparent",
          transition: ".15s",
        }}>
          <span>{icon}</span> {label}
        </button>
      ))}
    </div>
  );
}

function SubTabBar({ tabs, active, setActive }) {
  return (
    <div style={{ display: "flex", gap: 8, marginBottom: 20, borderBottom: `1px solid ${C.line}`, paddingBottom: 0 }}>
      {tabs.map(({ id, label }) => (
        <button key={id} onClick={() => setActive(id)} style={{
          fontFamily: mono, fontSize: 12.5, fontWeight: 600, background: "transparent", border: "none",
          cursor: "pointer", padding: "8px 2px", marginRight: 16,
          color: active === id ? C.ink : C.faint,
          borderBottom: active === id ? `2px solid ${C.amber}` : "2px solid transparent",
          transition: ".15s",
        }}>{label}</button>
      ))}
    </div>
  );
}

/* =================== TAB 1: DATA IMPORT =================== */

function FormatHelp({ ent, onClose }) {
  if (!ent) return null;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(4,7,12,.8)", display: "grid", placeItems: "center", padding: 18 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 540, maxHeight: "86vh", overflowY: "auto", background: C.panel, border: `1px solid ${C.line2}`, borderRadius: 14, padding: 22 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
          <span style={{ fontWeight: 800, fontSize: 17, fontFamily: disp }}>{ent.label} — CSV format</span>
          <span onClick={onClose} style={{ marginLeft: "auto", cursor: "pointer", color: C.faint, fontSize: 20 }}>✕</span>
        </div>
        <div style={{ fontSize: 12.5, color: C.muted, lineHeight: 1.55, marginBottom: 14 }}>{ent.note}</div>
        <div style={eyebrow}>Required columns</div>
        <div style={{ border: `1px solid ${C.line}`, borderRadius: 10, overflow: "hidden", marginBottom: 16 }}>
          {ent.columns.map((c, i) => (
            <div key={c.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", background: i % 2 ? C.bg2 : "transparent" }}>
              <span style={{ fontFamily: mono, fontSize: 12.5, color: C.ink }}>{c.name}</span>
              {c.required ? <Tag tone="red">required</Tag> : <span style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>optional</span>}
            </div>
          ))}
        </div>
        <a href={sampleUrl(ent.entity)} style={{ ...btnP, textDecoration: "none" }}>Download sample CSV</a>
      </div>
    </div>
  );
}

const ENTITIES = ["parts", "vendors", "vendor_parts", "work_orders", "sales_orders", "customers", "operators"];
const ENTITY_LABELS = { parts: "Parts", vendors: "Vendors", vendor_parts: "Vendor Parts", work_orders: "Work Orders", sales_orders: "Sales Orders", customers: "Customers", operators: "Operators" };

const SOURCES = [
  { id: "odoo", label: "Odoo", note: "Uses Odoo JSON-RPC (v14+). Requires your Odoo URL, database name, username and an API key generated in Settings → Technical → API Keys.", fields: ["base_url", "db_name", "username", "api_key"] },
  { id: "mrpeasy", label: "MRPeasy", note: "Uses MRPeasy REST API v1. Generate an API token in MRPeasy under Settings → Integrations → API.", fields: ["api_key"] },
];

function CsvImport({ isAdmin }) {
  const [entities, setEntities] = useState([]);
  const [entity, setEntity] = useState("");
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(null);
  const [events, setEvents] = useState([]);

  const loadEvents = () => listEvents(10).then(setEvents).catch(() => {});
  useEffect(() => {
    importEntities().then((es) => { setEntities(es); if (es[0]) setEntity(es[0].entity); }).catch(() => {});
    loadEvents();
  }, []);
  const cur = entities.find((e) => e.entity === entity);

  const onFile = (f) => {
    if (!f) return;
    setFileName(f.name); setResult(null);
    const r = new FileReader();
    r.onload = () => setCsv(String(r.result || ""));
    r.readAsText(f);
  };
  const run = async () => {
    setBusy(true); setResult(null);
    try { const r = await importData(entity, csv); setResult(r); loadEvents(); }
    catch (e) { setResult({ error: e.message }); }
    finally { setBusy(false); }
  };

  if (!isAdmin) return <div style={{ color: C.faint, fontSize: 13 }}>Admin access required.</div>;

  return (
    <>
      <div style={card}>
        <div style={eyebrow}>Import entity</div>
        <div style={{ fontSize: 13, color: C.muted, marginBottom: 14, lineHeight: 1.55 }}>
          Load a CSV file to import data. <b style={{ color: C.ink }}>Import Parts first</b> — BOMs, vendor parts and work orders reference existing part numbers.
          Click <b style={{ color: C.ink }}>?</b> to see the exact column format and download a sample.
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
          <select value={entity} onChange={(e) => { setEntity(e.target.value); setResult(null); }} style={{ ...inp, width: "auto", minWidth: 200 }}>
            {entities.map((e) => <option key={e.entity} value={e.entity}>{e.order}. {e.label}</option>)}
          </select>
          <button title="Format & sample" onClick={() => setHelp(cur)} style={{ ...btn, width: 36, height: 36, padding: 0, borderRadius: "50%", fontWeight: 800, justifyContent: "center" }}>?</button>
          <a href={cur ? sampleUrl(cur.entity) : "#"} style={{ ...btn, textDecoration: "none" }}>Sample CSV</a>
        </div>
        <label style={{ ...btn, display: "inline-block", cursor: "pointer", marginBottom: 10 }}>
          {fileName ? "📄 " + fileName : "Choose CSV file…"}
          <input type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
        <textarea value={csv} onChange={(e) => { setCsv(e.target.value); setResult(null); }}
          placeholder="…or paste CSV here (first row = headers)"
          style={{ ...inp, display: "block", minHeight: 96, fontFamily: mono, fontSize: 12, resize: "vertical", marginBottom: 12 }} />
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button style={btnP} onClick={run} disabled={busy || !csv.trim() || !entity}>{busy ? "Importing…" : "Import " + (cur?.label || "")}</button>
          {cur?.requires_parts && <span style={{ fontSize: 11.5, color: C.faint }}>Parts must already exist</span>}
        </div>
        {result && (result.error
          ? <div style={{ marginTop: 14, fontSize: 12.5, color: C.red }}>✕ {result.error}</div>
          : <div style={{ marginTop: 14, fontSize: 12.5, color: C.green }}>
              ✓ {result.inserted} added · {result.updated} updated{result.error_count ? <span style={{ color: C.red }}> · {result.error_count} errors</span> : ""} (of {result.total})
              {result.errors?.length > 0 && (
                <div style={{ marginTop: 8, border: `1px solid ${C.line}`, borderRadius: 9, overflow: "hidden" }}>
                  {result.errors.map((er, i) => (
                    <div key={i} style={{ display: "flex", gap: 10, padding: "6px 11px", background: i % 2 ? C.bg2 : "transparent", fontFamily: mono, fontSize: 11 }}>
                      <span style={{ color: C.faint }}>row {er.row}</span>
                      <span style={{ color: C.red }}>{er.message}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>)}
      </div>

      {events.length > 0 && (
        <div style={{ ...card, padding: 0, overflow: "hidden", marginTop: 16 }}>
          <div style={{ padding: "10px 16px", fontFamily: mono, fontSize: 10.5, color: C.faint, borderBottom: `1px solid ${C.line}` }}>RECENT IMPORTS</div>
          {events.map((ev, i) => (
            <div key={i} style={{ padding: "10px 16px", borderBottom: i < events.length - 1 ? `1px solid ${C.line}` : "none", display: "flex", alignItems: "center", gap: 10, fontSize: 12.5 }}>
              <span style={{ fontWeight: 600, color: C.ink }}>{ev.entity}</span>
              <span style={{ fontFamily: mono, fontSize: 11, color: C.muted }}>+{ev.inserted} · {ev.updated} updated{ev.errors ? " · " + ev.errors + " errors" : ""}</span>
              <span style={{ marginLeft: "auto", fontFamily: mono, fontSize: 10.5, color: C.faint }}>{new Date(ev.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      )}
      <FormatHelp ent={help} onClose={() => setHelp(null)} />
    </>
  );
}

function SourceImport({ isAdmin }) {
  const [source, setSource] = useState("odoo");
  const [entity, setEntity] = useState("parts");
  const [creds, setCreds] = useState({ base_url: "", db_name: "", username: "", api_key: "" });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);

  const src = SOURCES.find((s) => s.id === source);
  const set = (k) => (e) => setCreds((c) => ({ ...c, [k]: e.target.value }));

  const run = async () => {
    setBusy(true); setResult(null); setPreview(null);
    try {
      const r = await importFromSource({ source, entity, ...creds });
      setResult(r);
      if (r.ok && r.rows?.length) setPreview(r.rows.slice(0, 5));
    } catch (e) { setResult({ ok: false, error: e.message }); }
    finally { setBusy(false); }
  };

  if (!isAdmin) return <div style={{ color: C.faint, fontSize: 13 }}>Admin access required.</div>;

  const fieldLabels = { base_url: "Odoo URL", db_name: "Database name", username: "Username / login", api_key: "API key / password" };

  return (
    <>
      <div style={card}>
        <div style={eyebrow}>Source system</div>
        <div style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap" }}>
          {SOURCES.map((s) => (
            <button key={s.id} onClick={() => { setSource(s.id); setResult(null); setPreview(null); }} style={{
              ...btn,
              background: source === s.id ? C.panel2 : "transparent",
              borderColor: source === s.id ? C.amber : C.line2,
              color: source === s.id ? C.ink : C.faint,
            }}>{s.label}</button>
          ))}
          <div style={{ width: "100%", fontSize: 12.5, color: C.muted, lineHeight: 1.55, marginTop: 4 }}>{src?.note}</div>
        </div>

        <div style={eyebrow}>Entity to import</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 20 }}>
          {ENTITIES.map((e) => (
            <button key={e} onClick={() => setEntity(e)} style={{
              ...btn, fontSize: 12,
              background: entity === e ? C.panel2 : "transparent",
              borderColor: entity === e ? C.amber : C.line2,
              color: entity === e ? C.ink : C.faint,
            }}>{ENTITY_LABELS[e]}</button>
          ))}
        </div>

        <div style={eyebrow}>Connection details</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", gap: 12, marginBottom: 16 }}>
          {src?.fields.map((f) => (
            <label key={f} style={{ display: "block" }}>
              <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>{fieldLabels[f]}</div>
              <input style={inp} type={f === "api_key" ? "password" : "text"}
                placeholder={f === "base_url" ? "https://your-odoo.com" : f === "db_name" ? "your_database" : ""}
                value={creds[f] || ""} onChange={set(f)} />
            </label>
          ))}
        </div>
        <button style={btnP} onClick={run} disabled={busy}>{busy ? "Connecting…" : `Fetch ${ENTITY_LABELS[entity]} from ${src?.label}`}</button>
      </div>

      {result && (
        <div style={{ ...card, marginTop: 16 }}>
          {result.ok ? (
            <>
              <div style={{ color: C.green, fontWeight: 600, fontSize: 13, marginBottom: 12 }}>
                ✓ Fetched {result.count} {ENTITY_LABELS[entity]} from {src?.label}
                {result.count > 500 && <span style={{ color: C.faint }}> (showing first 500)</span>}
              </div>
              {preview && preview.length > 0 && (
                <>
                  <div style={eyebrow}>Preview (first 5 rows)</div>
                  <div style={{ overflowX: "auto", border: `1px solid ${C.line}`, borderRadius: 10 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontFamily: mono, fontSize: 11.5 }}>
                      <thead>
                        <tr style={{ background: C.bg2 }}>
                          {Object.keys(preview[0]).slice(0, 8).map((k) => (
                            <th key={k} style={{ padding: "7px 10px", textAlign: "left", color: C.faint, fontWeight: 500, borderBottom: `1px solid ${C.line}`, whiteSpace: "nowrap" }}>{k}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {preview.map((row, i) => (
                          <tr key={i} style={{ borderBottom: `1px solid ${C.line}` }}>
                            {Object.values(row).slice(0, 8).map((v, j) => (
                              <td key={j} style={{ padding: "7px 10px", color: C.muted, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div style={{ marginTop: 12, fontSize: 12, color: C.faint }}>
                    To persist this data, export as CSV from {src?.label} and use the CSV Import tab, or contact support to enable live sync.
                  </div>
                </>
              )}
            </>
          ) : (
            <div style={{ color: C.red, fontSize: 13 }}>✕ {result.error}</div>
          )}
        </div>
      )}
    </>
  );
}

function DataImportTab({ isAdmin }) {
  const [sub, setSub] = useState("csv");
  return (
    <div>
      <SubTabBar
        tabs={[{ id: "csv", label: "Import by CSV" }, { id: "source", label: "Import from Source System" }]}
        active={sub} setActive={setSub}
      />
      {sub === "csv" ? <CsvImport isAdmin={isAdmin} /> : <SourceImport isAdmin={isAdmin} />}
    </div>
  );
}

/* =================== TAB 2: USER MANAGEMENT =================== */
const WORKFORCE_ROLES = [
  ["viewer", "Viewer"],
  ["discipline_manager", "Discipline Manager"],
  ["engineering_project_lead", "Engineering Project Lead"],
  ["program_manager", "Program Manager"],
];
const WORKFORCE_DISCIPLINES = [
  ["SW", "Software"], ["FW", "Firmware"], ["EE", "Electrical"],
  ["ME", "Mechanical"], ["SE", "Systems"], ["TE", "Test"],
  ["CM", "Configuration Mgmt"], ["PM", "Program / Project Mgmt"],
];

function UserManagementTab({ isAdmin }) {
  const [data, setData] = useState(null);
  const [invites, setInvites] = useState([]);
  const [email, setEmail] = useState("");
  const [inviteMsg, setInviteMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setError("");
    try {
      const usage = await adminUsage();
      setData(usage);
    } catch (e) {
      setError(e.message || "Could not load licensed users.");
      setData(null);
    }
    try {
      setInvites(await listInvites());
    } catch (e) {
      setError((prev) => prev || e.message || "Could not load invitations.");
    }
  }, [isAdmin]);
  useEffect(() => { load(); }, [load]);

  const decide = async (member, approve) => {
    setSaving((s) => ({ ...s, [member.id]: true }));
    setError("");
    try {
      await approveMember(member.id, approve);
      await load();
    } catch (e) {
      setError(e.message || "Could not update the request.");
    } finally {
      setSaving((s) => ({ ...s, [member.id]: false }));
    }
  };

  const sendInvite = async () => {
    setBusy(true); setInviteMsg(null);
    try {
      const r = await createInvite(email);
      setInviteMsg({ ok: true, url: r.invite_url, emailed: r.emailed });
      setEmail(""); load();
    } catch (e) { setInviteMsg({ ok: false, msg: e.message }); }
    finally { setBusy(false); }
  };

  const saveMember = async (member, patch) => {
    setSaving((s) => ({ ...s, [member.id]: true }));
    setError("");
    try {
      await updateMember(member.id, patch);
      await load();
    } catch (e) {
      setError(e.message || "Could not update the member.");
    } finally {
      setSaving((s) => ({ ...s, [member.id]: false }));
    }
  };

  const [sub, setSub] = useState("seats");
  const allocate = async (member, product, allocated) => {
    setSaving((s) => ({ ...s, [member.id]: true }));
    setError("");
    try {
      await setMemberAllocation(member.id, product, allocated);
      await load();
    } catch (e) {
      setError(e.message || "Could not update allocation.");
    } finally {
      setSaving((s) => ({ ...s, [member.id]: false }));
    }
  };

  if (!isAdmin) return <div style={{ color: C.faint, fontSize: 13 }}>Admin access required to manage users.</div>;

  const licensed = data?.licensed_count ?? data?.members?.filter((m) => m.license_assigned !== false).length ?? 0;
  const active = data?.active_account_count ?? data?.members?.filter((m) => m.is_active !== false).length ?? 0;
  const workforcePeople = data?.workforce_people_count ?? 0;
  const companyProducts = data?.company_products || [];
  const plan = data?.company_plan;
  const pending = (data?.members || []).filter((m) => m.approval_status === "pending");
  const people = (data?.members || []).filter((m) => m.approval_status !== "pending");
  const PMETA = { delivery: "Delivery Intelligence", workforce: "Workforce Intelligence", requirements: "Requirements Intelligence" };
  const subTabs = [{ id: "seats", label: "Seats & invites" },
    ...["delivery", "workforce", "requirements"].filter((p) => companyProducts.includes(p))
      .map((p) => ({ id: p, label: PMETA[p].split(" ")[0] + " allocation" }))];

  const inviteBox = (
    <div style={card}>
      <div style={eyebrow}>Invite a licensed user</div>
      <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 12, lineHeight: 1.55 }}>
        Invitations create Threadwire login accounts and consume a license seat once accepted.
        Workforce roster imports are separate and never consume seats.
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input style={{ ...inp, flex: 1, minWidth: 220 }} type="email" placeholder="colleague@company.com"
          value={email} onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && email && sendInvite()} />
        <button style={btnP} onClick={sendInvite} disabled={busy || !email}>{busy ? "Sending…" : "Send invite"}</button>
      </div>
      {inviteMsg && (inviteMsg.ok
        ? <div style={{ marginTop: 12, fontSize: 12.5 }}>
            <div style={{ color: C.green }}>✓ Invite created{inviteMsg.emailed ? " and emailed." : " — SMTP not configured, copy the link below:"}</div>
            {!inviteMsg.emailed && (
              <div style={{ fontFamily: mono, fontSize: 11.5, color: C.thread, marginTop: 8, wordBreak: "break-all", cursor: "pointer",
                background: C.bg2, padding: "8px 12px", borderRadius: 8, border: `1px solid ${C.line}` }}
                onClick={() => navigator.clipboard?.writeText(inviteMsg.url)}>
                {inviteMsg.url}  ⧉ click to copy
              </div>
            )}
          </div>
        : <div style={{ marginTop: 12, fontSize: 12.5, color: C.red }}>✕ {inviteMsg.msg}</div>)}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <SubTabBar tabs={subTabs} active={subTabs.some((t) => t.id === sub) ? sub : "seats"} setActive={setSub} />
      {error && <div style={{ color: C.red, fontSize: 12.5 }}>✕ {error}</div>}

      {sub === "seats" && (
        <>
          {pending.length > 0 && (
            <div style={{ ...card, borderTop: `2px solid #C27A00` }}>
              <div style={eyebrow}>Asking to join your company</div>
              <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 12, lineHeight: 1.55 }}>
                These people signed up with your company's name. They can't sign in until you approve them.
                Decline anyone you don't know.
              </div>
              {pending.map((m) => (
                <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.line}`, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <div style={{ fontSize: 13.5, color: C.ink }}>{m.full_name || m.email}</div>
                    <div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{m.email}</div>
                  </div>
                  <button style={btnP} disabled={!!saving[m.id]} onClick={() => decide(m, true)}>Approve</button>
                  <button style={{ ...btn, color: C.red }} disabled={!!saving[m.id]} onClick={() => decide(m, false)}>Decline</button>
                </div>
              ))}
            </div>
          )}
          {inviteBox}
          <div style={{ ...card, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={eyebrow}>Licensed users</span>
              <span style={{ fontFamily: mono, fontSize: 11, color: C.faint, marginLeft: "auto" }}>
                {data ? `${plan ? `${plan.users_used}${plan.users != null ? ` of ${plan.users}` : ""} users on the ${plan.label} plan · ` : `${licensed} licensed · `}${active} active accounts · ${workforcePeople.toLocaleString()} workforce records` : "Loading…"}
              </span>
            </div>
            <div style={{ padding: "10px 18px", background: C.bg2, borderBottom: `1px solid ${C.line}`, fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
              A <b style={{ color: C.ink }}>license seat</b> grants a login account, and each licensed, active person counts once toward your company plan across every product. Use the per-product tabs above to control which products each user can open.
            </div>
            <div style={{ overflowX: "auto" }}><div style={{ minWidth: 720 }}>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(240px,1fr) 130px 120px", padding: "8px 18px", fontFamily: mono, fontSize: 10.5, color: C.faint, borderBottom: `1px solid ${C.line}` }}>
                <span>ACCOUNT</span><span>LICENSE</span><span style={{ textAlign: "right" }}>STATUS</span>
              </div>
              {!data && !error && <div style={{ padding: 18, color: C.faint, fontSize: 13 }}>Loading…</div>}
              {people.map((m, i) => {
                const accountActive = m.is_active !== false;
                const hasLicense = m.license_assigned !== false;
                const protectedAdmin = m.role === "org_admin" || m.role === "superadmin";
                const isSaving = !!saving[m.id];
                return (
                  <div key={m.id || i} style={{ display: "grid", gridTemplateColumns: "minmax(240px,1fr) 130px 120px", alignItems: "center",
                    padding: "12px 18px", borderBottom: i < people.length - 1 ? `1px solid ${C.line}` : "none",
                    background: !accountActive || !hasLicense ? "rgba(242,98,73,.035)" : "transparent", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 13.5, color: accountActive && hasLicense ? C.ink : C.faint }}>
                        {m.full_name || m.email}
                        <span style={{ fontFamily: mono, fontSize: 10, color: m.role === "org_admin" ? C.amber : C.faint, marginLeft: 6 }}>
                          {m.role === "org_admin" ? "org admin" : m.role === "superadmin" ? "site admin" : "member"}
                        </span>
                      </div>
                      <div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{m.email}</div>
                      <div style={{ fontSize: 11, color: m.two_step ? C.green : C.faint, marginTop: 2 }}>
                        {m.two_step ? "Two-step sign-in on" : "Sets up two-step sign-in at next sign-in"}
                        {m.two_step && isAdmin && (
                          <span style={{ color: C.faint, marginLeft: 8, cursor: "pointer", textDecoration: "underline" }}
                            title="For a lost phone. They sign in with their password and set up two-step again."
                            onClick={async () => {
                              if (!window.confirm(`Reset two-step sign-in for ${m.full_name || m.email}? They'll be signed out and set it up again next time they sign in.`)) return;
                              try { await resetTwoStep(m.id); await load(); } catch (e) { setError(e.message || "Could not reset two-step sign-in."); }
                            }}>Reset</span>
                        )}
                      </div>
                    </div>
                    <button style={{ ...btn, padding: "6px 9px", fontSize: 11, justifyContent: "center",
                      color: hasLicense ? C.green : C.faint, borderColor: hasLicense ? C.green : C.line2 }}
                      disabled={protectedAdmin || isSaving}
                      title={protectedAdmin ? "Administrators must retain a license" : "Assign or release a Threadwire license seat"}
                      onClick={() => saveMember(m, { license_assigned: !hasLicense })}>
                      {hasLicense ? "Licensed" : "No seat"}
                    </button>
                    <div style={{ textAlign: "right" }}>
                      <button style={{ ...btn, padding: "6px 9px", fontSize: 11,
                        color: accountActive ? C.green : C.red, borderColor: accountActive ? C.green : C.red }}
                        disabled={protectedAdmin || isSaving}
                        title={protectedAdmin ? "Administrators cannot be disabled" : "Enable or disable this login account"}
                        onClick={() => saveMember(m, { is_active: !accountActive })}>
                        {isSaving ? "…" : accountActive ? "Active" : "Disabled"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div></div>
          </div>

          {invites.length > 0 && (
            <div style={{ ...card, padding: 0, overflow: "hidden" }}>
              <div style={{ padding: "12px 18px", fontFamily: mono, fontSize: 10.5, color: C.faint, borderBottom: `1px solid ${C.line}` }}>PENDING INVITES</div>
              {invites.map((iv, i) => (
                <div key={iv.id} style={{ padding: "11px 18px", borderBottom: i < invites.length - 1 ? `1px solid ${C.line}` : "none", display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ fontSize: 13.5, color: C.ink }}>{iv.email}</span>
                  <Tag tone={iv.status === "accepted" ? "green" : iv.status === "revoked" ? "red" : "blue"}>{iv.status}</Tag>
                  <span style={{ marginLeft: "auto", fontFamily: mono, fontSize: 10.5, color: C.faint }}>{new Date(iv.created_at).toLocaleDateString()}</span>
                  {iv.status === "pending" && (
                    <button style={{ ...btn, padding: "5px 10px", fontSize: 11, color: C.red, borderColor: C.red }}
                      onClick={() => revokeInvite(iv.id).then(load)}>Revoke</button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {["delivery", "workforce", "requirements"].filter((p) => sub === p && companyProducts.includes(p)).map((product) => {
        const t = (data?.product_tiers || {})[product] || {};
        const cap = null; // one company plan covers every product
        const allocated = t.allocated || 0;
        const full = cap != null && allocated >= cap;
        const isWf = product === "workforce";
        const gridCols = isWf ? "minmax(220px,1fr) 120px 210px 160px" : "minmax(260px,1fr) 140px";
        return (
          <div key={product} style={{ ...card, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "12px 18px", borderBottom: `1px solid ${C.line}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={eyebrow}>{PMETA[product]} — allocation</span>
              <span style={{ fontFamily: mono, fontSize: 11, color: full ? C.red : C.faint, marginLeft: "auto" }}>
                {allocated} people can open it
              </span>
            </div>
            <div style={{ padding: "10px 18px", background: C.bg2, borderBottom: `1px solid ${C.line}`, fontSize: 12, color: C.muted, lineHeight: 1.5 }}>
              Toggle which licensed users can open <b style={{ color: C.ink }}>{PMETA[product]}</b>. Your company plan sets how many people can sign in; it doesn't limit each product separately.
              {isWf && " Workforce role and discipline scope control what an allocated user can do inside Workforce."}
            </div>
            <div style={{ overflowX: "auto" }}><div style={{ minWidth: isWf ? 760 : 480 }}>
              <div style={{ display: "grid", gridTemplateColumns: gridCols, padding: "8px 18px", fontFamily: mono, fontSize: 10.5, color: C.faint, borderBottom: `1px solid ${C.line}` }}>
                <span>ACCOUNT</span><span>ALLOCATION</span>{isWf && <><span>WORKFORCE ROLE</span><span>DISCIPLINE SCOPE</span></>}
              </div>
              {!data && <div style={{ padding: 18, color: C.faint, fontSize: 13 }}>Loading…</div>}
              {people.map((m, i) => {
                const on = (m.products || []).includes(product);
                const hasLicense = m.license_assigned !== false;
                const isSaving = !!saving[m.id];
                return (
                  <div key={m.id || i} style={{ display: "grid", gridTemplateColumns: gridCols, alignItems: "center",
                    padding: "12px 18px", borderBottom: i < people.length - 1 ? `1px solid ${C.line}` : "none", gap: 8,
                    opacity: hasLicense ? 1 : 0.5 }}>
                    <div>
                      <div style={{ fontSize: 13.5, color: C.ink }}>{m.full_name || m.email}</div>
                      <div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{m.email}</div>
                    </div>
                    <button style={{ ...btn, padding: "6px 9px", fontSize: 11, justifyContent: "center",
                      color: on ? C.green : C.faint, borderColor: on ? C.green : C.line2 }}
                      disabled={isSaving || !hasLicense || (!on && full)}
                      title={!hasLicense ? "Assign a license seat first" : (!on && full ? "Seat cap reached" : "Allocate / remove this product")}
                      onClick={() => allocate(m, product, !on)}>
                      {isSaving ? "…" : on ? "Allocated" : "Not allocated"}
                    </button>
                    {isWf && (
                      <>
                        <select style={{ ...inp, padding: "7px 9px", fontSize: 11.5 }} value={m.workforce_role || "viewer"}
                          disabled={isSaving} onChange={(e) => saveMember(m, { workforce_role: e.target.value })}>
                          {WORKFORCE_ROLES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                        {(m.workforce_role || "viewer") === "discipline_manager"
                          ? <select style={{ ...inp, padding: "7px 9px", fontSize: 11.5 }} value={m.workforce_discipline || ""}
                              disabled={isSaving} onChange={(e) => saveMember(m, { workforce_discipline: e.target.value || null })}>
                              <option value="">All disciplines</option>
                              {WORKFORCE_DISCIPLINES.map(([value, label]) => <option key={value} value={value}>{value} · {label}</option>)}
                            </select>
                          : <span style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>—</span>}
                      </>
                    )}
                  </div>
                );
              })}
            </div></div>
          </div>
        );
      })}
    </div>
  );
}

/* =================== TAB 3: LICENSE =================== */
const PRODUCT_META = {
  delivery: { name: "Delivery Intelligence", tone: C.amber },
  workforce: { name: "Workforce Intelligence", tone: C.thread },
  requirements: { name: "Requirements Intelligence", tone: C.blue },
};
const TALK_TO_US = "mailto:hello@threadwire.ai?subject=Threadwire%20%E2%80%94%20services%20%2F%20setup";

function LicenseTab({ isAdmin }) {
  const [plan, setPlan] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { companyPlan().then(setPlan).catch((e) => setErr(e?.message || "Could not load your plan.")); }, []);
  if (err) return <div style={{ fontSize: 12.5, color: C.red }}>✕ {err}</div>;
  if (!plan) return <div style={{ color: C.faint, fontSize: 13 }}>Loading your plan…</div>;
  const storageMax = plan.storage_gb * 1024 ** 3;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      <div style={{ ...card, borderTop: `2px solid ${C.amber}` }}>
        <div style={eyebrow}>Your company plan · every Threadwire product</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
          <span style={{ fontFamily: disp, fontWeight: 800, fontSize: 30, color: C.ink }}>{plan.label}</span>
          <span style={{ fontSize: 13, color: C.muted }}>{planRange(plan)} · {fmtGb(plan.storage_gb)} storage to start</span>
          <a href={TALK_TO_US} style={{ ...btn, marginLeft: "auto", textDecoration: "none" }}>Change plan</a>
        </div>
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
          <Meter label="Users" used={plan.users_used} max={plan.users} />
          <Meter label="Storage" used={plan.storage_used_bytes} max={storageMax} fmt={fmtBytes} />
        </div>
        {plan.pending_requests > 0 && (
          <div style={{ marginTop: 14, fontSize: 12.5, color: "#C27A00" }}>
            {plan.pending_requests} {plan.pending_requests === 1 ? "person is" : "people are"} asking to join. Approve or decline them in Users.
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        {plan.plans.map((p) => {
          const on = p.key === plan.key;
          return (
            <div key={p.key} style={{ ...card, padding: 16, border: `1.5px solid ${on ? C.amber : C.line}`, background: on ? C.amber + "0D" : C.panel }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontFamily: disp, fontWeight: 800, fontSize: 16, color: on ? C.amber : C.ink }}>{p.label}</span>
                {on && <Tag tone="thread">your plan</Tag>}
              </div>
              <div style={{ fontSize: 13, color: C.ink, marginTop: 8 }}>{planRange(p)}</div>
              <div style={{ fontSize: 12, color: C.faint, marginTop: 2 }}>{fmtGb(p.storage_gb)} storage to start</div>
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: 12, color: C.faint, lineHeight: 1.6 }}>
        One plan covers every Threadwire product your company uses. Everyone who is active and licensed counts once,
        whichever products they open. Storage counts the files your company keeps in Threadwire Docs and compliance documents.
        To move to another plan, use “Change plan” and the Threadwire team will set it up.
        {!isAdmin && " Only a company admin can ask to change the plan."}
      </div>
    </div>
  );
}

/* =================== MAIN ADMIN SHELL =================== */
function SettingsTab({ isAdmin, user }) {
  const [qto, setQto] = useState(!!user?.quote_to_order);
  const [comp, setComp] = useState(!!user?.compliance_enabled);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const ENTITIES = ["parts", "boms", "vendors", "vendor_parts", "customers", "sales_orders", "work_orders", "operators", "lots", "inspections", "ncrs", "quotes"];
  if (!isAdmin) return <div style={{ color: C.faint, fontSize: 13, padding: 20 }}>Admins only.</div>;

  const toggle = async (v) => {
    setQto(v); setBusy("qto"); setMsg("");
    try { await updateSettings({ quote_to_order: v }); setMsg("Saved. Reload the app for the change to take full effect."); }
    catch (e) { setMsg(e.message); setQto(!v); } finally { setBusy(""); }
  };
  const toggleComp = async (v) => {
    setComp(v); setBusy("comp"); setMsg("");
    try { await updateSettings({ compliance_enabled: v }); setMsg("Saved. Reload the app for the change to take full effect."); }
    catch (e) { setMsg(e.message); setComp(!v); } finally { setBusy(""); }
  };
  const seed = async (industry) => {
    setBusy(industry); setMsg("");
    try { const r = await loadSampleDataset(industry); const n = Object.values(r.results).reduce((a, x) => a + (x.inserted || 0) + (x.updated || 0), 0); setMsg("Loaded " + n + " records for the " + industry + " dataset."); }
    catch (e) { setMsg(e.message); } finally { setBusy(""); }
  };

  const card = { background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 18, marginBottom: 16 };
  return (
    <div style={{ paddingTop: 8 }}>
      {msg && <div style={{ fontSize: 12.5, color: C.thread, marginBottom: 12 }}>{msg}</div>}

      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Quote-to-Order tracking</div>
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 4, lineHeight: 1.5 }}>
              Turn on the Delivery Desk quote pipeline (quote → order) for shops without a full ERP/MES. Off by default; leave off for companies that already track quotes in their own systems.
            </div>
          </div>
          <button onClick={() => toggle(!qto)} disabled={busy === "qto"}
            style={{ width: 54, height: 30, borderRadius: 999, border: "none", cursor: "pointer", position: "relative", background: qto ? C.green : C.line2, transition: "background .15s" }}>
            <span style={{ position: "absolute", top: 3, left: qto ? 27 : 3, width: 24, height: 24, borderRadius: "50%", background: "#fff", transition: "left .15s" }} />
          </button>
        </div>
      </div>

      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Compliance module</div>
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 4, lineHeight: 1.5 }}>
              Show the Compliance tab (certs, documents, lot trace) in the top navigation for everyone in this workspace. Off by default; turn on when the team is ready to use it.
            </div>
          </div>
          <button onClick={() => toggleComp(!comp)} disabled={busy === "comp"}
            style={{ width: 54, height: 30, borderRadius: 999, border: "none", cursor: "pointer", position: "relative", background: comp ? C.green : C.line2, transition: "background .15s" }}>
            <span style={{ position: "absolute", top: 3, left: comp ? 27 : 3, width: 24, height: 24, borderRadius: "50%", background: "#fff", transition: "left .15s" }} />
          </button>
        </div>
      </div>

      <div style={card}>
        <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Sample datasets</div>
        <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 14, lineHeight: 1.5 }}>
          Seed a full, linked demo dataset (parts, BOMs, vendors, orders, work orders, lots, inspections, NCRs, quotes) for a target industry — or download the CSVs to edit and re-import.
        </div>
        {[["machining", "AMTEC-style machining / grips"], ["fiber", "FTI-style fiber-optic (regulated)"]].map(([ind, label]) => (
          <div key={ind} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: `1px solid ${C.line}` }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13.5 }}>{label}</div>
              <div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{ind}</div>
            </div>
            <button style={btnP} disabled={busy === ind} onClick={() => seed(ind)}>{busy === ind ? "Loading…" : "Load into my org"}</button>
            <details style={{ position: "relative" }}>
              <summary style={{ ...btn, listStyle: "none", cursor: "pointer" }}>Download CSVs ▾</summary>
              <div style={{ position: "absolute", right: 0, marginTop: 6, background: C.panel2, border: `1px solid ${C.line2}`, borderRadius: 10, padding: 8, zIndex: 5, minWidth: 160, maxHeight: 260, overflowY: "auto" }}>
                {ENTITIES.map((e) => <a key={e} href={sampleCsvUrl(ind, e)} style={{ display: "block", padding: "5px 8px", fontFamily: mono, fontSize: 11.5, color: C.thread, textDecoration: "none" }}>{e}.csv ↓</a>)}
              </div>
            </details>
          </div>
        ))}
      </div>
    </div>
  );
}

function DataSourcesDocs({ isAdmin }) {
  const [sources, setSources] = useState([]);
  const [docs, setDocs] = useState([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState("");
  const [form, setForm] = useState({ name: "", prefix: "", company_ref: "", doc_type: "cert" });
  const [up, setUp] = useState({ doc_type: "cert", company_ref: "", lot_number: "", part_number: "", file: null });
  const reload = () => { listDataSources().then(setSources).catch(() => {}); listDocuments().then(setDocs).catch(() => {}); };
  useEffect(() => { if (isAdmin) reload(); }, []);
  if (!isAdmin) return <div style={{ color: C.faint, fontSize: 13, padding: 20 }}>Admins only.</div>;

  const addSource = async () => {
    if (!form.name.trim()) return; setBusy("src");
    try { await createDataSource("s3", form.name.trim(), { prefix: form.prefix.trim(), company_ref: form.company_ref.trim(), doc_type: form.doc_type }); setForm({ name: "", prefix: "", company_ref: "", doc_type: "cert" }); reload(); }
    catch (e) { setMsg(e.message); } finally { setBusy(""); }
  };
  const sync = async (id) => { setBusy(id); try { const r = await syncDataSource(id); setMsg("Indexed " + (r.indexed ?? 0) + " document(s)" + (r.note ? " — " + r.note : "")); reload(); } catch (e) { setMsg(e.message); } finally { setBusy(""); } };
  const doUpload = async () => {
    if (!up.file) { setMsg("Choose a file first"); return; } setBusy("up");
    try { const fd = new FormData(); fd.append("file", up.file); fd.append("doc_type", up.doc_type); fd.append("company_ref", up.company_ref); fd.append("lot_number", up.lot_number); fd.append("part_number", up.part_number);
      const r = await uploadDocument(fd); setMsg("Uploaded to " + r.storage + (r.indexed_text ? " (text indexed)" : "")); setUp({ ...up, file: null }); reload();
    } catch (e) { setMsg(e.message); } finally { setBusy(""); }
  };
  const loadSamples = async () => { setBusy("samples"); try { const r = await loadSampleDocs(); setMsg("Loaded " + r.loaded + " sample doc(s) to " + r.storage); reload(); } catch (e) { setMsg(e.message); } finally { setBusy(""); } };

  const inp = { fontFamily: mono, fontSize: 12, background: C.bg2, border: `1px solid ${C.line}`, borderRadius: 8, padding: "8px 10px", color: C.ink, outline: "none" };
  const DT = ["cert", "coc", "coa", "sop", "inspection", "dhr", "other"];
  return (
    <div style={{ paddingTop: 8 }}>
      <div style={{ fontSize: 12.5, color: C.muted, marginBottom: 14, lineHeight: 1.5 }}>
        Connect an S3 bucket of supplier certs/SOPs (read-only) or upload documents directly. Files are tagged by company and type so the AI can compile cited trace maps. CSV exports from IQMS/Salesforce go through the <b>Data Import</b> tab (Lots, Inspections, NCRs).
      </div>
      {msg && <div style={{ fontSize: 12.5, color: C.thread, marginBottom: 12 }}>{msg}</div>}

      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ flex: "1 1 320px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Connect S3 bucket</div>
          <div style={{ display: "grid", gap: 8 }}>
            <input style={inp} placeholder="Name (e.g. NextPhase certs)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input style={inp} placeholder="Prefix (e.g. nextphase/certs/)" value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })} />
            <div style={{ display: "flex", gap: 8 }}>
              <input style={{ ...inp, flex: 1 }} placeholder="Company ref" value={form.company_ref} onChange={(e) => setForm({ ...form, company_ref: e.target.value })} />
              <select style={{ ...inp, width: 120 }} value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })}>{DT.map((t) => <option key={t} value={t}>{t}</option>)}</select>
            </div>
            <button style={btnP} disabled={busy === "src"} onClick={addSource}>{busy === "src" ? "Adding…" : "Add source"}</button>
            <div style={{ fontSize: 11, color: C.faint }}>Sync indexes objects when the server has S3 configured; otherwise use Upload.</div>
          </div>
        </div>
        <div style={{ flex: "1 1 320px", background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, padding: 16 }}>
          <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>Upload document</div>
          <div style={{ display: "grid", gap: 8 }}>
            <input type="file" onChange={(e) => setUp({ ...up, file: e.target.files[0] || null })} style={{ ...inp, padding: 7 }} />
            <div style={{ display: "flex", gap: 8 }}>
              <select style={{ ...inp, width: 120 }} value={up.doc_type} onChange={(e) => setUp({ ...up, doc_type: e.target.value })}>{DT.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <input style={{ ...inp, flex: 1 }} placeholder="Company ref" value={up.company_ref} onChange={(e) => setUp({ ...up, company_ref: e.target.value })} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input style={{ ...inp, flex: 1 }} placeholder="Lot #" value={up.lot_number} onChange={(e) => setUp({ ...up, lot_number: e.target.value })} />
              <input style={{ ...inp, flex: 1 }} placeholder="Part #" value={up.part_number} onChange={(e) => setUp({ ...up, part_number: e.target.value })} />
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={{ ...btnP, flex: 1 }} disabled={busy === "up"} onClick={doUpload}>{busy === "up" ? "Uploading…" : "Upload"}</button>
              <button style={btn} disabled={busy === "samples"} onClick={loadSamples}>{busy === "samples" ? "Loading…" : "Load sample certs"}</button>
            </div>
          </div>
        </div>
      </div>

      {sources.length > 0 && (
        <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden", marginBottom: 16 }}>
          {sources.map((s, i) => (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "11px 14px", borderBottom: i < sources.length - 1 ? `1px solid ${C.line}` : "none" }}>
              <span style={{ fontFamily: mono, fontSize: 10.5, color: C.blue, textTransform: "uppercase" }}>{s.kind}</span>
              <div style={{ flex: 1 }}><div style={{ fontSize: 13 }}>{s.name}</div><div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{s.config?.prefix || "—"} · {s.last_result || "not synced"}</div></div>
              <button style={btn} disabled={busy === s.id} onClick={() => sync(s.id)}>{busy === s.id ? "Syncing…" : "Sync"}</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ background: C.panel, border: `1px solid ${C.line}`, borderRadius: 12, overflow: "hidden" }}>
        <div style={{ display: "flex", padding: "10px 14px", borderBottom: `1px solid ${C.line}`, fontFamily: mono, fontSize: 10.5, color: C.faint }}>
          <span style={{ width: 70 }}>TYPE</span><span style={{ flex: 1 }}>DOCUMENT</span><span style={{ width: 110 }}>LOT / PART</span><span style={{ width: 90, textAlign: "right" }}>FILE</span>
        </div>
        {docs.length === 0 ? <div style={{ padding: 14, fontSize: 12.5, color: C.faint }}>No documents yet. Upload one or load the sample certs.</div>
          : docs.map((d, i) => (
            <div key={d.id} style={{ display: "flex", alignItems: "center", padding: "10px 14px", borderBottom: i < docs.length - 1 ? `1px solid ${C.line}` : "none" }}>
              <span style={{ width: 70, fontFamily: mono, fontSize: 10.5, color: C.amber, textTransform: "uppercase" }}>{d.doc_type}</span>
              <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 13 }}>{d.title || d.filename}</div><div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{d.company_ref || "—"} · {d.storage} · {d.uploaded_by}</div></div>
              <span style={{ width: 110, fontFamily: mono, fontSize: 10.5, color: C.muted }}>{d.lot_number || "—"}{d.part_number ? " / " + d.part_number : ""}</span>
              <a href={docDownloadUrl(d.id)} style={{ width: 90, textAlign: "right", fontFamily: mono, fontSize: 11.5, color: C.thread }}>download ↓</a>
            </div>
          ))}
      </div>
    </div>
  );
}

/* =================== TAB: AI WORKBENCH (curated prompts) =================== */
function AIWorkbenchTab({ isAdmin }) {
  const order = ["extractor", "derivation", "testgen", "cdrl"];
  const [prompts, setPrompts] = useState(() => loadPrompts());
  const [active, setActive] = useState("extractor");
  const [draft, setDraft] = useState(() => loadPrompts()[ "extractor" ]);
  const [savedTick, setSavedTick] = useState(0);

  useEffect(() => { setDraft(prompts[active]); }, [active]); // eslint-disable-line

  const meta = AGENT_META[active];
  const dirty = draft !== prompts[active];
  const customized = isCustomized(active);

  const save = () => {
    savePrompt(active, draft);
    const next = loadPrompts();
    setPrompts(next);
    setSavedTick(Date.now());
  };
  const resetToDefault = () => {
    setDraft(DEFAULT_PROMPTS[active]);
  };

  return (
    <div>
      <div style={eyebrow}>AI Workbench · curated prompts</div>
      <div style={{ color: C.muted, fontSize: 13.5, lineHeight: 1.6, marginBottom: 20, maxWidth: 720 }}>
        Each agent runs an admin-owned curated prompt. Edits saved here become the
        baseline every engineer sees. Engineers can still fine-tune a copy for a
        single run inside the agent, but the saved version below is the default
        they start from.
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: 20, alignItems: "start" }}>
        {/* agent list */}
        <div style={{ ...card, padding: 8 }}>
          {order.map((k) => {
            const m = AGENT_META[k];
            const on = active === k;
            const cust = isCustomized(k);
            return (
              <button key={k} onClick={() => setActive(k)} style={{
                width: "100%", textAlign: "left", border: "none", cursor: "pointer",
                borderRadius: 9, padding: "11px 12px", marginBottom: 2,
                background: on ? C.panel2 : "transparent",
                borderLeft: on ? `3px solid ${C.amber}` : "3px solid transparent",
                display: "flex", alignItems: "center", gap: 8,
              }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: on ? C.ink : C.muted }}>{m.name}</div>
                  <div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>{m.v}</div>
                </div>
                {cust && <Tag tone="amber">edited</Tag>}
              </button>
            );
          })}
        </div>

        {/* editor */}
        <div style={card}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4, flexWrap: "wrap" }}>
            <span style={{ fontFamily: disp, fontWeight: 800, fontSize: 18 }}>{meta.name}</span>
            <Tag tone="blue">{meta.v}</Tag>
            {customized ? <Tag tone="amber">customized</Tag> : <Tag tone="muted">shipped default</Tag>}
            {savedTick > 0 && !dirty && <span style={{ fontFamily: mono, fontSize: 11, color: C.green }}>✓ saved</span>}
          </div>
          <div style={{ fontFamily: mono, fontSize: 11, color: C.faint, marginBottom: 12 }}>
            Variables auto-filled at run time: {meta.vars.join("  ")}
          </div>

          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={!isAdmin}
            spellCheck={false}
            style={{
              width: "100%", minHeight: 320, resize: "vertical",
              fontFamily: mono, fontSize: 12.5, lineHeight: 1.7,
              color: C.ink, background: C.panel2, border: `1px solid ${C.line2}`,
              borderRadius: 10, padding: 14, outline: "none",
            }}
          />

          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
            {!isAdmin && <span style={{ fontFamily: mono, fontSize: 11.5, color: C.faint }}>Read-only — org admins can edit curated prompts.</span>}
            <div style={{ flex: 1 }} />
            <button style={btn} onClick={resetToDefault} disabled={!isAdmin || draft === DEFAULT_PROMPTS[active]}>Reset to shipped default</button>
            <button style={btn} onClick={() => setDraft(prompts[active])} disabled={!dirty}>Discard changes</button>
            <button style={{ ...btnP, opacity: isAdmin && dirty ? 1 : 0.5, pointerEvents: isAdmin && dirty ? "auto" : "none" }} onClick={save}>Save curated prompt</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* =================== TAB: SUBSCRIPTIONS (platform admin) =================== */
function ProductChips({ selected, onToggle, disabled }) {
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {PRODUCT_LIST.map((p) => {
        const on = selected.includes(p.key);
        return (
          <button key={p.key} disabled={disabled} onClick={() => onToggle(p.key)}
            style={{
              fontFamily: mono, fontSize: 12, fontWeight: 600, borderRadius: 8, padding: "6px 11px",
              cursor: disabled ? "default" : "pointer",
              border: `1px solid ${on ? C.amber : C.line2}`,
              background: on ? C.amber + "1e" : "transparent",
              color: on ? C.amber : C.faint,
            }}>
            {on ? "✓ " : ""}{p.name}
          </button>
        );
      })}
    </div>
  );
}

function SubscriptionsTab() {
  const [orgs, setOrgs] = useState(null);
  const [sel, setSel] = useState(null);        // selected org id
  const [detail, setDetail] = useState(null);  // { company_products, users }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => { platformOrgs().then(setOrgs).catch(() => setOrgs([])); }, []);
  useEffect(() => {
    if (!sel) { setDetail(null); return; }
    setDetail(null);
    platformOrgUsers(sel).then(setDetail).catch(() => setDetail({ company_products: [], users: [] }));
  }, [sel]);

  const org = orgs?.find((o) => o.id === sel);
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 2000); };

  async function toggleCompany(key) {
    if (!org) return;
    const next = org.products.includes(key) ? org.products.filter((p) => p !== key) : [...org.products, key];
    setBusy(true);
    try {
      await setCompanyProducts(org.id, next);
      setOrgs((os) => os.map((o) => (o.id === org.id ? { ...o, products: next } : o)));
      const d = await platformOrgUsers(org.id); setDetail(d);   // effective recomputed server-side
      flash("Company subscription updated");
    } catch (e) { flash("Update failed"); } finally { setBusy(false); }
  }

  async function changePlan(planKey, storageGb) {
    if (!org) return;
    setBusy(true);
    try {
      const r = await setCompanyPlan(org.id, planKey, storageGb);
      setOrgs((os) => os.map((o) => (o.id === org.id ? { ...o, plan: r.key, plan_label: r.label, plan_users: r.users, storage_gb: r.storage_gb, storage_limit_gb: storageGb || null } : o)));
      flash("Plan updated");
    } catch (e) { setMsg(e?.message || "Update failed"); setTimeout(() => setMsg(""), 4000); } finally { setBusy(false); }
  }

  async function toggleUser(u, kind, key) {
    const field = kind === "grant" ? "grants" : "restrictions";
    const cur = u[field] || [];
    const next = cur.includes(key) ? cur.filter((p) => p !== key) : [...cur, key];
    setBusy(true);
    try {
      await setUserProducts(u.id, { [field]: next });
      const d = await platformOrgUsers(sel); setDetail(d);
      flash("User access updated");
    } catch (e) { flash("Update failed"); } finally { setBusy(false); }
  }

  return (
    <div>
      <div style={eyebrow}>Platform · company plans and products</div>
      <div style={{ color: C.muted, fontSize: 13.5, lineHeight: 1.6, marginBottom: 20, maxWidth: 760 }}>
        Set each company's baseline products, then grant or restrict per user. A user's effective
        access is <b>(company baseline + personal grants) − personal restrictions</b>. Effective
        access controls which product apps (delivery / workforce / requirements subdomains) they can open.
        {msg && <span style={{ marginLeft: 10, color: C.green, fontFamily: mono, fontSize: 12 }}>✓ {msg}</span>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "300px 1fr", gap: 20, alignItems: "start" }}>
        {/* org list */}
        <div style={{ ...card, padding: 8, maxHeight: 560, overflow: "auto" }}>
          {orgs == null ? <div style={{ padding: 14, fontFamily: mono, fontSize: 12, color: C.faint }}>Loading…</div>
            : orgs.length === 0 ? <div style={{ padding: 14, fontFamily: mono, fontSize: 12, color: C.faint }}>No companies.</div>
            : orgs.map((o) => (
              <button key={o.id} onClick={() => setSel(o.id)} style={{
                width: "100%", textAlign: "left", border: "none", cursor: "pointer",
                borderRadius: 9, padding: "11px 12px", marginBottom: 2,
                background: sel === o.id ? C.panel2 : "transparent",
                borderLeft: sel === o.id ? `3px solid ${C.amber}` : "3px solid transparent",
              }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: sel === o.id ? C.ink : C.muted }}>{o.legal_name}</div>
                <div style={{ fontFamily: mono, fontSize: 10.5, color: C.faint }}>
                  {o.plan_label || "Team"} · {o.users_used ?? o.member_count}{o.plan_users != null ? `/${o.plan_users}` : ""} users · {o.products.length ? o.products.join(", ") : "no products"}
                </div>
              </button>
            ))}
        </div>

        {/* detail */}
        <div style={card}>
          {!org ? (
            <div style={{ color: C.faint, fontFamily: mono, fontSize: 12.5, padding: "40px 0", textAlign: "center" }}>Select a company to manage its subscriptions.</div>
          ) : (
            <>
              <div style={{ fontFamily: disp, fontWeight: 800, fontSize: 18, marginBottom: 4 }}>{org.legal_name}</div>
              <div style={{ fontFamily: mono, fontSize: 11, color: C.faint, marginBottom: 14 }}>Company baseline — applies to every user in this company</div>
              <ProductChips selected={org.products} onToggle={toggleCompany} disabled={busy} />

              <div style={{ fontFamily: mono, fontSize: 11, color: C.faint, margin: "18px 0 8px" }}>
                Company plan — {org.users_used ?? 0} licensed users today
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                <select style={{ ...inp, width: 260 }} value={org.plan || "team"} disabled={busy}
                  onChange={(e) => changePlan(e.target.value, e.target.value === "enterprise" ? org.storage_limit_gb : null)}>
                  <option value="team">Team · 1 to 25 users · 25 GB</option>
                  <option value="business">Business · 26 to 100 users · 100 GB</option>
                  <option value="scale">Scale · 101 to 500 users · 500 GB</option>
                  <option value="enterprise">Enterprise · no user limit · 3 TB+</option>
                </select>
                {org.plan === "enterprise" && (
                  <label style={{ fontSize: 12, color: C.muted, display: "flex", alignItems: "center", gap: 6 }}>
                    Storage (GB)
                    <input style={{ ...inp, width: 110 }} type="number" min={3072} step={1024} defaultValue={org.storage_gb}
                      key={org.id + ":" + org.storage_gb} disabled={busy}
                      onBlur={(e) => { const v = parseInt(e.target.value, 10); if (v && v !== org.storage_gb) changePlan("enterprise", v); }} />
                  </label>
                )}
              </div>

              <div style={{ borderTop: `1px solid ${C.line}`, margin: "20px 0 14px" }} />
              <div style={{ fontFamily: mono, fontSize: 11, color: C.faint, marginBottom: 12 }}>Per-user grants (+) and restrictions (−). Grant adds beyond baseline; restrict removes from baseline.</div>

              {!detail ? <div style={{ fontFamily: mono, fontSize: 12, color: C.faint }}>Loading users…</div>
                : detail.users.length === 0 ? <div style={{ fontFamily: mono, fontSize: 12, color: C.faint }}>No users in this company.</div>
                : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {detail.users.map((u) => (
                      <div key={u.id} style={{ border: `1px solid ${C.line}`, borderRadius: 10, padding: "12px 14px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 13.5, fontWeight: 600 }}>{u.full_name || u.email}</span>
                          <Tag tone={u.role === "superadmin" ? "amber" : u.role === "org_admin" ? "blue" : "muted"}>{u.role}</Tag>
                          <span style={{ marginLeft: "auto", fontFamily: mono, fontSize: 10.5, color: C.faint }}>
                            access: {u.effective.length ? u.effective.join(", ") : "none"}
                          </span>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                          <div>
                            <div style={{ fontFamily: mono, fontSize: 10, color: C.green, marginBottom: 6 }}>GRANT +</div>
                            <ProductChips selected={u.grants} onToggle={(k) => toggleUser(u, "grant", k)} disabled={busy} />
                          </div>
                          <div>
                            <div style={{ fontFamily: mono, fontSize: 10, color: C.red, marginBottom: 6 }}>RESTRICT −</div>
                            <ProductChips selected={u.restrictions} onToggle={(k) => toggleUser(u, "restrict", k)} disabled={busy} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* Platform admins only: license keys for private installs, where a customer
   runs Threadwire in its own cloud. A key turns on the products it lists until
   its end date; the install stops when it runs out. */
const LICENSE_PRODUCTS = [["doc", "Docs"], ["delivery", "Delivery Intelligence"], ["workforce", "Workforce Management"]];
function PrivateLicensesTab() {
  const [data, setData] = useState(null);
  const [f, setF] = useState({ customer: "", products: ["doc"], expires: "", users: "", site: "", note: "" });
  const [made, setMade] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const load = () => listLicenses().then(setData).catch((e) => setData({ error: e.message, licenses: [] }));
  useEffect(() => { load(); }, []);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const toggle = (p) => set("products", f.products.includes(p) ? f.products.filter((x) => x !== p) : [...f.products, p]);
  const copy = (text, id) => { navigator.clipboard?.writeText(text).then(() => { setCopied(id); setTimeout(() => setCopied(""), 1500); }); };
  async function issue() {
    setErr(""); setBusy(true);
    try {
      const r = await issueLicense({ customer: f.customer.trim(), products: f.products, expires: f.expires, users: f.users ? Number(f.users) : null, site: f.site.trim() || null, note: f.note.trim() || null });
      setMade(r); load();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const names = (ps) => ps.map((p) => (LICENSE_PRODUCTS.find(([k]) => k === p) || [p, p])[1]).join(", ");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={card}>
        <div style={eyebrow}>Private installs</div>
        <div style={{ fontSize: 13.5, color: C.muted, lineHeight: 1.55, marginBottom: 14 }}>
          A license key lets a customer run Threadwire in its own cloud. It turns on the products you tick until the end date, then the install stops until it gets a new key.
          {data && !data.configured && <div style={{ color: C.red, marginTop: 8 }}>This server has no TW_LICENSE_PRIVATE_KEY setting, so it can't sign keys yet.</div>}
          {data && data.public_key && <div style={{ marginTop: 8, fontSize: 12 }}>Matching public key for image builds: <code style={{ wordBreak: "break-all" }}>{data.public_key}</code></div>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
          <input style={inp} placeholder="Customer company name" value={f.customer} onChange={(e) => set("customer", e.target.value)} />
          <label style={{ fontSize: 12.5, color: C.muted, display: "flex", alignItems: "center", gap: 8 }}>Works through
            <input style={{ ...inp, flex: 1 }} type="date" min={today} value={f.expires} onChange={(e) => set("expires", e.target.value)} /></label>
          <input style={inp} placeholder="Most staff accounts (empty = no limit)" inputMode="numeric" value={f.users} onChange={(e) => set("users", e.target.value.replace(/\D/g, ""))} />
          <input style={inp} placeholder="Only for this site, e.g. docs.example.com (optional)" value={f.site} onChange={(e) => set("site", e.target.value)} />
        </div>
        <div style={{ display: "flex", gap: 14, margin: "12px 0", flexWrap: "wrap" }}>
          {LICENSE_PRODUCTS.map(([k, label]) => (
            <label key={k} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
              <input type="checkbox" checked={f.products.includes(k)} onChange={() => toggle(k)} /> {label}
            </label>
          ))}
        </div>
        <input style={inp} placeholder="Note for Threadwire (optional), e.g. order number" value={f.note} onChange={(e) => set("note", e.target.value)} />
        <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 12 }}>
          <button style={{ ...btnP, opacity: busy ? 0.7 : 1 }} disabled={busy || !f.customer.trim() || !f.expires || !f.products.length || !(data && data.configured)} onClick={issue}>{busy ? "Signing…" : "Issue license key"}</button>
          {err && <span style={{ color: C.red, fontSize: 12.5 }}>{err}</span>}
        </div>
        {made && (
          <div style={{ marginTop: 14, padding: 12, border: `1px solid ${C.line}`, borderRadius: 10 }}>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Key for <b>{made.customer}</b>: {names(made.products)}, through {made.expires}.</div>
            <textarea readOnly value={made.license_key} style={{ ...inp, width: "100%", minHeight: 80, fontSize: 11.5 }} onFocus={(e) => e.target.select()} />
            <button style={btn} onClick={() => copy(made.license_key, "new")}>{copied === "new" ? "Copied" : "Copy key"}</button>
          </div>
        )}
      </div>
      <div style={card}>
        <div style={eyebrow}>Issued keys</div>
        {!data && <div style={{ color: C.muted, fontSize: 13 }}>Loading…</div>}
        {data && data.error && <div style={{ color: C.red, fontSize: 13 }}>{data.error}</div>}
        {data && !data.error && !data.licenses.length && <div style={{ color: C.muted, fontSize: 13 }}>No keys issued yet.</div>}
        {data && data.licenses.map((l) => (
          <div key={l.license_id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "9px 0", borderTop: `1px solid ${C.line}`, fontSize: 13 }}>
            <div style={{ flex: 1 }}>
              <b>{l.customer}</b> <span style={{ color: C.muted }}>{l.license_id}</span>
              <div style={{ color: C.muted, fontSize: 12 }}>{names(l.products)} · through {l.expires}{l.expires < today ? " (ended)" : ""}{l.users ? ` · up to ${l.users} users` : ""}{l.site ? ` · ${l.site}` : ""}{l.note ? ` · ${l.note}` : ""} · issued {l.issued_at.slice(0, 10)}{l.issued_by ? ` by ${l.issued_by}` : ""}</div>
            </div>
            <button style={btn} onClick={() => copy(l.license_key, l.license_id)}>{copied === l.license_id ? "Copied" : "Copy key"}</button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Admin({ user, onClose }) {
  const isAdmin = user.role === "org_admin" || user.role === "superadmin";
  const isPlatformAdmin = user.role === "superadmin";
  const [tab, setTab] = useState("import");

  return (
    <div style={{ minHeight: "100vh", background: C.bg, color: C.ink, fontFamily: "'Inter',sans-serif" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
        * { box-sizing: border-box; }
        select option { background: #FFFFFF; color: #15222D; }
        input::placeholder, textarea::placeholder { color: #8093A0; }
        input:focus, textarea:focus, select:focus { border-color: #0B7A6E !important; outline: none; }
      `}</style>

      <div style={{ maxWidth: 1020, margin: "0 auto", padding: "28px 22px 80px" }}>

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 4 }}>
          <span style={{ fontFamily: disp, fontWeight: 800, fontSize: 26 }}>Admin</span>
          <Tag tone={isAdmin ? "amber" : "blue"}>{isAdmin ? "org admin" : "read-only"}</Tag>
          <button style={{ ...btn, marginLeft: "auto" }} onClick={onClose}>← Back to app</button>
        </div>
        <div style={{ color: C.faint, fontSize: 13, marginBottom: 28 }}>
          {user.org?.legal_name} · {user.full_name || user.email}
        </div>

        {/* Main tab bar */}
        <TabBar
          tabs={[
            { id: "import", label: "Data Import", icon: "⬆" },
            { id: "workbench", label: "AI Workbench", icon: "🤖" },
            { id: "users", label: "User Management", icon: "👥" },
            { id: "compliance", label: "Data Sources", icon: "🧬" },
            { id: "settings", label: "Settings", icon: "⚙" },
            { id: "license", label: "License", icon: "★" },
            ...(isPlatformAdmin ? [{ id: "subscriptions", label: "Subscriptions", icon: "🧩" }, { id: "licenses", label: "Private installs", icon: "🔑" }] : []),
          ]}
          active={tab} setActive={setTab}
        />

        {tab === "import" && <DataImportTab isAdmin={isAdmin} />}
        {tab === "workbench" && <AIWorkbenchTab isAdmin={isAdmin} />}
        {tab === "users" && <UserManagementTab isAdmin={isAdmin} />}
        {tab === "compliance" && <DataSourcesDocs isAdmin={isAdmin} />}
        {tab === "settings" && <SettingsTab isAdmin={isAdmin} user={user} />}
        {tab === "license" && <LicenseTab isAdmin={isAdmin} />}
        {tab === "subscriptions" && isPlatformAdmin && <SubscriptionsTab />}
        {tab === "licenses" && isPlatformAdmin && <PrivateLicensesTab />}
      </div>
    </div>
  );
}
