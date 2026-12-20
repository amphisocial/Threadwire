// PM2 — independent Threadwire front-end services (monorepo layout), plus the
// Threadwire Docs API (tw-doc-api), a small Node server for doc.threadwire.ai.
// Each app is its own folder under apps/ with its own dist, served by the
// bundled zero-dependency static-server.js (no global `serve` needed).
// Backend stays on systemd (threadwire-api :8000); nginx maps each subdomain
// to a port below.
//
//   pm2 start /opt/threadwire/ecosystem.config.js
//   pm2 save
//
// Restart one product independently:
//   pm2 restart tw-workforce
module.exports = {
  apps: [
    { name: "tw-home",         script: "static-server.js", args: "apps/home/dist 4000",         cwd: "/opt/threadwire", autorestart: true },
    { name: "tw-delivery",     script: "static-server.js", args: "apps/delivery/dist 4001",     cwd: "/opt/threadwire", autorestart: true },
    { name: "tw-workforce",    script: "static-server.js", args: "apps/workforce/dist 4002",    cwd: "/opt/threadwire", autorestart: true },
    { name: "tw-requirements", script: "static-server.js", args: "apps/requirements/dist 4003", cwd: "/opt/threadwire", autorestart: true },
    { name: "tw-doc",          script: "static-server.js", args: "apps/doc/dist 4004",          cwd: "/opt/threadwire", autorestart: true },
    // Document vault API. Files and metadata live outside /opt/threadwire, in
    // the deploy user's home folder, so redeploys never touch them.
    {
      name: "tw-doc-api",
      script: "apps/doc/server/doc-api.cjs",
      cwd: "/opt/threadwire",
      autorestart: true,
      env: { PORT: "8004", HOST: "127.0.0.1", TW_API_URL: "http://127.0.0.1:8000", DOC_STORE: "postgres", DOC_DATA_DIR: require("path").join(require("os").homedir(), "threadwire-doc-data") },
    },
  ],
};
