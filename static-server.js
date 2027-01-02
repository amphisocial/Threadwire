#!/usr/bin/env node
/* Minimal, zero-dependency static file server with SPA fallback.
   Replaces the `serve` package so there's no global dependency or CLI-flag
   drift between environments. PM2 runs one instance per product.

   Usage:  node static-server.js <dist-dir> <port>
   Example: node static-server.js apps/delivery/dist 4001
   (paths are resolved against the process working directory / PM2 `cwd`.) */
const http = require("http");
const fs = require("fs");
const path = require("path");

const root = path.resolve(process.argv[2] || process.env.SERVE_PATH || "dist");
const port = parseInt(process.argv[3] || process.env.SERVE_PORT || "3000", 10);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

// Video is streamed with byte ranges: Safari and iOS will not play a <video>
// whose server ignores Range requests.
const STREAMED = new Set([".mp4", ".webm"]);

function serveMedia(req, res, filePath, stat) {
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    "Content-Type": TYPES[ext],
    "Cache-Control": "public, max-age=31536000, immutable",
    "Accept-Ranges": "bytes",
  };
  const size = stat.size;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = parseInt(m[1], 10);
      if (m[2]) end = Math.min(parseInt(m[2], 10), size - 1);
    } else {
      start = Math.max(size - parseInt(m[2], 10), 0); // suffix range: last N bytes
    }
    if (start > end || start >= size) {
      return send(res, 416, "", { "Content-Range": `bytes */${size}` });
    }
    status = 206;
    headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
  }
  headers["Content-Length"] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(filePath, { start, end }).on("error", () => res.destroy()).pipe(res);
}

function send(res, status, body, headers) {
  res.writeHead(status, headers || {});
  res.end(body);
}

function serveFile(res, filePath, fallback, extra) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (fallback) return serveFile(res, path.join(root, "index.html"), null, extra);
      return send(res, 404, "Not found", extra);
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = TYPES[ext] || "application/octet-stream";
    // hashed Vite assets are immutable; never cache index.html
    const cache = ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable";
    send(res, 200, data, { "Content-Type": type, "Cache-Control": cache, ...(extra || {}) });
  });
}

// Private sales demos (/salesdemo/...) are shared by direct link only:
// tell search engines not to index them, on top of each page's robots tag.
const PRIVATE_PREFIX = "/salesdemo";
const privateHeaders = (urlPath) =>
  urlPath === PRIVATE_PREFIX || urlPath.startsWith(PRIVATE_PREFIX + "/")
    ? { "X-Robots-Tag": "noindex, nofollow, noarchive" }
    : null;

const server = http.createServer((req, res) => {
  try {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    let filePath = path.normalize(path.join(root, urlPath));
    if (!filePath.startsWith(root)) return send(res, 403, "Forbidden"); // no traversal

    fs.stat(filePath, (err, stat) => {
      if (!err && stat.isFile() && STREAMED.has(path.extname(filePath).toLowerCase())) {
        return serveMedia(req, res, filePath, stat);
      }
      if (!err && stat.isDirectory()) filePath = path.join(filePath, "index.html");
      // If the path has no file extension and isn't a real file, fall back to
      // index.html so client-side routes (e.g. /case-studies) resolve.
      const spaFallback = !path.extname(filePath);
      serveFile(res, filePath, spaFallback, privateHeaders(urlPath));
    });
  } catch (e) {
    send(res, 500, "Server error");
  }
});

server.listen(port, () => {
  console.log(`static-server: serving ${root} on :${port}`);
});
