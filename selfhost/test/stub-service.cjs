"use strict";
// Stand-in for the Threadwire API or the Docs API in the gateway test.
// node stub-service.cjs api|docs
const http = require("http");
const kind = process.argv[2];
const port = Number(kind === "api" ? process.env.TW_API_PORT : process.env.TW_DOC_PORT || process.env.PORT);
http.createServer((req, res) => {
  const p = req.url.split("?")[0];
  const send = (s, o) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
  if (p === "/api/health" || p === "/api/doc/health") return send(200, { ok: true, kind });
  if (p === "/api/me") return /tw_test=admin/.test(req.headers.cookie || "") ? send(200, { email: "admin@example.test", role: "org_admin" }) : send(401, { detail: "Not signed in" });
  if (p === "/api/_env") return send(200, { products: process.env.TW_LICENSED_PRODUCTS, self_hosted: process.env.TW_SELF_HOSTED, cookie_domain: process.env.TW_COOKIE_DOMAIN, db: /^postgres/.test(process.env.DATABASE_URL || "") });
  return send(200, { kind, path: p, method: req.method, host: req.headers["x-forwarded-host"] });
}).listen(port, "127.0.0.1");
