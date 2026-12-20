import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Private sales demos: every salesdemo/<customer>/index.html becomes its own
// page at /salesdemo/<customer>/, plus the /salesdemo/ root that lists nothing.
// Add a customer by adding a folder; nothing links to these pages.
function salesDemoPages() {
  const dir = path.join(here, "salesdemo");
  if (!fs.existsSync(dir)) return {};
  const pages = {};
  if (fs.existsSync(path.join(dir, "index.html"))) pages["salesdemo"] = path.join(dir, "index.html");
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, "index.html");
    if (fs.existsSync(file)) pages["salesdemo-" + name] = file;
  }
  return pages;
}

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "dist",
    rollupOptions: { input: { main: path.join(here, "index.html"), ...salesDemoPages() } },
  },
  server: { proxy: { "/api": "http://127.0.0.1:8000" } },
});
