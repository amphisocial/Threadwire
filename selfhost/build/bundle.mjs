// Bundles and minifies the Node parts of the private install image: the
// gateway (with Threadwire's public license key and the version built in) and
// the Docs API, plus the shared Docs core modules the Docs API loads at run
// time. Run inside the image build, from the repo root, after npm install.
import { build, transform } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const out = process.argv[2] || "/out";
const pub = process.env.TW_LICENSE_PUBLIC_KEY || "";
const version = process.env.TW_VERSION || "dev";
if (!/^[A-Za-z0-9+/]{43}=$/.test(pub)) {
  if (process.env.TW_ALLOW_NO_LICENSE_KEY !== "1") { console.error("TW_LICENSE_PUBLIC_KEY must be Threadwire's license public key (base64, 44 characters)."); process.exit(1); }
  console.warn("Building without a license public key: this image accepts no license. For tests only.");
}
const common = { bundle: true, platform: "node", target: "node22", format: "cjs", minify: true, legalComments: "none", sourcemap: false, logLevel: "warning" };

await build({ ...common, entryPoints: ["selfhost/gateway/index.cjs"], outfile: path.join(out, "gateway.js"),
  define: { __TW_LICENSE_PUBKEY__: JSON.stringify(pub), __TW_VERSION__: JSON.stringify(version) } });
await build({ ...common, entryPoints: ["apps/doc/server/doc-api.cjs"], outfile: path.join(out, "docs/server/doc-api.js"), external: ["pg-native"] });
fs.writeFileSync(path.join(out, "docs/server/package.json"), '{"type":"commonjs"}\n');

// doc-api.cjs imports ../src/core/*.js by path at run time; ship those minified.
const core = "apps/doc/src/core";
fs.mkdirSync(path.join(out, "docs/src/core"), { recursive: true });
fs.writeFileSync(path.join(out, "docs/src/package.json"), '{"type":"module"}\n');
for (const f of fs.readdirSync(core).filter((x) => x.endsWith(".js"))) {
  const r = await transform(fs.readFileSync(path.join(core, f), "utf8"), { loader: "js", format: "esm", minify: true, legalComments: "none", target: "node22" });
  fs.writeFileSync(path.join(out, "docs/src/core", f), r.code);
}
console.log("Bundled gateway and Docs API", version, pub ? "with license key" : "WITHOUT license key");
