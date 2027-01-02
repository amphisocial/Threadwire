"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { execFileSync } = require("child_process");
const path = require("path");
const license = require("../gateway/license.cjs");

const keys = license.generateKeyPair();
const opts = (o = {}) => ({ publicKey: keys.publicKey, ...o });
const make = (o = {}) => license.sign({ customer: "Example Co", issued: "2027-01-01", expires: "2027-06-30", products: ["doc"], ...o }, keys.privateKey);

test("a key works through the end of its last day, UTC", () => {
  const k = make();
  assert.equal(license.verify(k, opts({ now: Date.parse("2027-06-30T23:59:00Z") })).ok, true);
  const r = license.verify(k, opts({ now: Date.parse("2027-07-01T00:00:00Z") }));
  assert.equal(r.ok, false); assert.equal(r.reason, "expired"); assert.equal(r.license.customer, "Example Co");
  assert.equal(license.verify(k, opts({ now: Date.parse("2026-12-01T00:00:00Z") })).reason, "not_yet_valid");
});

test("a changed key or one signed by someone else is refused", () => {
  const k = make();
  const [h, p, s] = k.split(".");
  const body = JSON.parse(Buffer.from(p, "base64url").toString());
  body.products = ["doc", "delivery", "workforce"]; body.expires = "2099-12-31";
  const forged = [h, Buffer.from(JSON.stringify(body)).toString("base64url"), s].join(".");
  assert.equal(license.verify(forged, opts({ now: Date.parse("2027-02-01") })).reason, "signature");
  const other = license.sign({ customer: "X", expires: "2099-01-01", products: ["doc"] }, license.generateKeyPair().privateKey);
  assert.equal(license.verify(other, opts()).reason, "signature");
  assert.equal(license.verify("hello", opts()).reason, "malformed");
  assert.equal(license.verify("", opts()).reason, "missing");
  assert.equal(license.verify(k, { now: Date.parse("2027-02-01") }).reason, process.env.TW_LICENSE_PUBLIC_KEY ? "signature" : "no_public_key");
});

test("a key bound to a site works only there", () => {
  const k = make({ site: "docs.example.com" });
  const now = Date.parse("2027-02-01");
  assert.equal(license.verify(k, opts({ now, siteHost: "docs.example.com" })).ok, true);
  assert.equal(license.verify(k, opts({ now, siteHost: "docs.other.com" })).reason, "wrong_site");
});

test("bad license details are refused when issuing", () => {
  assert.throws(() => make({ products: ["docs"] }), /Unknown product/);
  assert.throws(() => make({ products: [] }), /at least one product/);
  assert.throws(() => make({ expires: "2026-12-31" }), /before the issue date/);
  assert.throws(() => make({ users: 0 }), /whole number/);
  assert.throws(() => make({ customer: " " }), /customer/);
});

test("keys issued by the Threadwire server (Python) check out here", (t) => {
  const py = `import sys; sys.path.insert(0, ${JSON.stringify(path.resolve(__dirname, "../../backend"))})
from app.license import sign
print(sign({"customer": "Example Co", "issued": "2027-01-01", "expires": "2027-06-30", "products": ["workforce", "doc"], "users": 25}, sys.argv[1])[0])`;
  let key;
  try { key = execFileSync("python3", ["-c", py, keys.privateKey]).toString().trim(); } catch (e) { return t.skip("python3 with the cryptography package isn't here: " + String(e.message).split("\n")[0]); }
  const r = license.verify(key, opts({ now: Date.parse("2027-03-01") }));
  assert.equal(r.ok, true); assert.deepEqual(r.license.products, ["doc", "workforce"]); assert.equal(r.license.users, 25);
});
