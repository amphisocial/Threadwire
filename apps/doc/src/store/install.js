// On a private install (Threadwire running in a company's own cloud), the
// install answers /install/api/public with its license: which products are on,
// when it ends and each product's address. On doc.threadwire.ai there's no such
// address, so this resolves to null and nothing changes.
let cached = null;
export function getInstall(force = false) {
  if (!cached || force) {
    cached = fetch("/install/api/public", { credentials: "include" })
      .then((r) => (r.ok && (r.headers.get("content-type") || "").includes("application/json") ? r.json() : null))
      .then((j) => (j && j.self_hosted ? j : null))
      .catch(() => null);
  }
  return cached;
}
export async function saveLicenseKey(key) {
  const r = await fetch("/install/api/admin/license", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.detail || "That didn't work.");
  return j;
}
