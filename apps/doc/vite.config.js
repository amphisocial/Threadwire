import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Threadwire Docs. /api/doc goes to the document API (server/doc-api.cjs,
// port 8004); every other /api call (sign-in, /api/me, AI) goes to the main
// Threadwire API, exactly like the other apps.
export default defineConfig({
  plugins: [react()],
  build: { outDir: "dist" },
  server: {
    proxy: {
      "/api/doc": "http://127.0.0.1:8004",
      "/api": "http://127.0.0.1:8000",
    },
  },
});
