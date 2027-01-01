#!/usr/bin/env node
"use strict";
/* Threadwire license keys, from the command line. Needs only Node 18+.

   Make Threadwire's key pair (once, on a trusted computer):
     node selfhost/tools/license.cjs keygen
       -> prints the public key (goes in the image build) and writes the
          private key to threadwire-license-private.key (keep it secret)

   Issue a key for a customer:
     node selfhost/tools/license.cjs issue --private-key threadwire-license-private.key \
       --customer "Example Co" --products doc --expires 2027-12-31 [--users 50] [--site docs.example.com]

   Read a key back, and check it against a public key:
     node selfhost/tools/license.cjs show TWL1.... [--public-key <base64>]

   The platform admin page on threadwire.ai issues the same keys, using
   TW_LICENSE_PRIVATE_KEY from the server's settings.
*/
const fs = require("fs");
const path = require("path");
const lic = require("../gateway/license.cjs");

function args(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : "true"; out[k] = v; } else out._.push(a);
  }
  return out;
}
const die = (msg) => { console.error(msg); process.exit(1); };

const a = args(process.argv.slice(2));
const cmd = a._[0];
if (cmd === "keygen") {
  const file = path.resolve(a.out || "threadwire-license-private.key");
  if (fs.existsSync(file)) die(file + " already exists. Move it first; a new key pair makes every key issued with the old one stop working in new images.");
  const k = lic.generateKeyPair();
  fs.writeFileSync(file, k.privateKey + "\n", { mode: 0o600 });
  console.log("Private key written to " + file + " (keep it secret, never commit it).");
  console.log("Public key (set as the repository variable TW_LICENSE_PUBLIC_KEY):");
  console.log(k.publicKey);
} else if (cmd === "issue") {
  const keyText = a["private-key"] ? fs.readFileSync(a["private-key"], "utf8") : process.env.TW_LICENSE_PRIVATE_KEY;
  if (!keyText) die("Give --private-key <file> or set TW_LICENSE_PRIVATE_KEY.");
  try {
    const key = lic.sign({ customer: a.customer, products: String(a.products || "doc").split(","), expires: a.expires, users: a.users, site: a.site, id: a.id }, keyText);
    console.log(key);
  } catch (e) { die(e.message); }
} else if (cmd === "show") {
  const key = a._[1] || die("Give the key to read.");
  const parts = key.split(".");
  let payload = null;
  try { payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")); } catch { die("That isn't a Threadwire license key."); }
  console.log(JSON.stringify(payload, null, 2));
  if (a["public-key"] || process.env.TW_LICENSE_PUBLIC_KEY) {
    const r = lic.verify(key, { publicKey: a["public-key"] });
    console.log(r.ok ? `Valid: ${r.license.days_left} days left.` : "Not valid: " + (lic.REASONS[r.reason] || r.reason));
  }
} else {
  console.log("Usage: license.cjs keygen | issue --private-key <file> --customer <name> --products doc[,delivery,workforce] --expires YYYY-MM-DD [--users N] [--site host] | show <key>");
}
