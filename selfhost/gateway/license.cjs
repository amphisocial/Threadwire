"use strict";
/* Threadwire private install licenses.

   A license key is three parts joined by dots:

       TWL1.<payload>.<signature>

   payload    base64url of a small JSON object (see below)
   signature  base64url Ed25519 signature over "TWL1.<payload>", made with
              Threadwire's private key. Only the matching public key ships in
              the install image, so an install can check a key but never make
              one.

   Payload fields
     v         1
     id        license id, e.g. "lic_7Q2M9X"
     customer  the customer's company name, shown on the install's admin page
     products  which products run: any of "doc", "delivery", "workforce"
     issued    YYYY-MM-DD
     expires   YYYY-MM-DD; the license works through the end of that day (UTC)
     users     optional, most active staff accounts (null = no limit)
     site      optional host name, e.g. "docs.example.com"; when set, the key
               works only on an install whose site address has that host
*/
const crypto = require("crypto");

const PREFIX = "TWL1";
const PRODUCTS = ["doc", "delivery", "workforce"];
const DAY = 86400000;

// The image build replaces __TW_LICENSE_PUBKEY__ with Threadwire's public key
// (base64 of the raw 32-byte Ed25519 key). A built image never reads the key
// from the environment, so a customer can't swap in a key of their own.
// Outside a built image (tests, local runs) TW_LICENSE_PUBLIC_KEY is used.
function publicKeyB64() {
  // eslint-disable-next-line no-undef
  if (typeof __TW_LICENSE_PUBKEY__ !== "undefined" && __TW_LICENSE_PUBKEY__) return __TW_LICENSE_PUBKEY__;
  return process.env.TW_LICENSE_PUBLIC_KEY || "";
}

const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");

// Ed25519 keys as Node KeyObjects, from raw 32-byte values.
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
function publicKeyFromRaw(raw) {
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: "der", type: "spki" });
}
function privateKeyFromText(text) {
  const t = String(text || "").trim();
  if (t.includes("BEGIN")) return crypto.createPrivateKey(t);
  const raw = Buffer.from(t, "base64");
  if (raw.length !== 32) throw new Error("The private key must be a PEM file or base64 of 32 bytes.");
  return crypto.createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, raw]), format: "der", type: "pkcs8" });
}

function generateKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const pubRaw = publicKey.export({ format: "der", type: "spki" }).subarray(SPKI_PREFIX.length);
  const privRaw = privateKey.export({ format: "der", type: "pkcs8" }).subarray(PKCS8_PREFIX.length);
  return { publicKey: pubRaw.toString("base64"), privateKey: privRaw.toString("base64") };
}

const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z"));

function normalizePayload(p) {
  const products = [...new Set((p.products || []).map(String))];
  const bad = products.filter((x) => !PRODUCTS.includes(x));
  if (bad.length) throw new Error("Unknown product: " + bad.join(", "));
  if (!products.length) throw new Error("A license needs at least one product.");
  if (!p.customer || !String(p.customer).trim()) throw new Error("A license needs the customer's name.");
  if (!isDate(p.expires)) throw new Error("expires must be a date like 2027-12-31.");
  const issued = p.issued || new Date().toISOString().slice(0, 10);
  if (!isDate(issued)) throw new Error("issued must be a date like 2027-01-01.");
  if (p.expires < issued) throw new Error("expires is before the issue date.");
  const users = p.users == null || p.users === "" ? null : Number(p.users);
  if (users !== null && (!Number.isInteger(users) || users < 1)) throw new Error("users must be a whole number above 0.");
  const site = p.site ? String(p.site).trim().toLowerCase() : null;
  if (site && !/^[a-z0-9.-]+$/.test(site)) throw new Error("site must be a host name like docs.example.com.");
  return {
    v: 1,
    id: p.id || "lic_" + crypto.randomBytes(5).toString("hex").toUpperCase(),
    customer: String(p.customer).trim(),
    products: PRODUCTS.filter((x) => products.includes(x)),
    issued,
    expires: p.expires,
    users,
    site,
  };
}

function sign(payload, privateKeyText) {
  const body = normalizePayload(payload);
  const head = PREFIX + "." + b64u(JSON.stringify(body));
  const sig = crypto.sign(null, Buffer.from(head), privateKeyFromText(privateKeyText));
  return head + "." + b64u(sig);
}

/* Checks a key. Never throws: returns { ok, reason, license }.
   reason is one of: missing, malformed, signature, no_public_key, expired,
   not_yet_valid, wrong_site. license is filled in whenever the key parsed and
   its signature was good, expired or not, so the admin page can show it. */
function verify(key, opts = {}) {
  const now = opts.now != null ? Number(opts.now) : Date.now();
  const text = String(key || "").replace(/\s+/g, "");
  if (!text) return { ok: false, reason: "missing" };
  const parts = text.split(".");
  if (parts.length !== 3 || parts[0] !== PREFIX) return { ok: false, reason: "malformed" };
  const pubB64 = opts.publicKey || publicKeyB64();
  if (!pubB64) return { ok: false, reason: "no_public_key" };
  let good = false;
  try {
    const pub = publicKeyFromRaw(Buffer.from(pubB64, "base64"));
    good = crypto.verify(null, Buffer.from(parts[0] + "." + parts[1]), pub, unb64u(parts[2]));
  } catch { good = false; }
  if (!good) return { ok: false, reason: "signature" };
  let lic;
  try { lic = JSON.parse(unb64u(parts[1]).toString("utf8")); } catch { return { ok: false, reason: "malformed" }; }
  if (!lic || lic.v !== 1 || !isDate(lic.expires) || !Array.isArray(lic.products)) return { ok: false, reason: "malformed" };
  lic.products = lic.products.filter((x) => PRODUCTS.includes(x));
  const endsAt = Date.parse(lic.expires + "T00:00:00Z") + DAY; // through the end of that day, UTC
  const startsAt = isDate(lic.issued) ? Date.parse(lic.issued + "T00:00:00Z") - DAY : 0; // a day of slack for time zones
  const daysLeft = Math.max(0, Math.ceil((endsAt - now) / DAY));
  const out = { ...lic, ends_at: new Date(endsAt).toISOString(), days_left: daysLeft };
  if (now < startsAt) return { ok: false, reason: "not_yet_valid", license: out };
  if (now >= endsAt) return { ok: false, reason: "expired", license: { ...out, days_left: 0 } };
  if (lic.site && opts.siteHost && String(opts.siteHost).toLowerCase() !== lic.site) return { ok: false, reason: "wrong_site", license: out };
  return { ok: true, license: out };
}

const REASONS = {
  missing: "No license key has been entered.",
  malformed: "That isn't a Threadwire license key. Check that you copied all of it.",
  signature: "That license key wasn't issued by Threadwire, or it was changed after it was issued.",
  no_public_key: "This install image has no license check key. Ask Threadwire for a new image.",
  expired: "This license has expired.",
  not_yet_valid: "This license isn't valid yet. Check the server's clock.",
  wrong_site: "This license is for another site address.",
  clock: "The server's clock is behind the last time this install ran. Fix the clock, then restart.",
};

module.exports = { PREFIX, PRODUCTS, sign, verify, generateKeyPair, normalizePayload, REASONS, publicKeyB64 };
