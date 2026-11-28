#!/usr/bin/env node
// FreeView — Servidor local sin dependencias (Node 18+)
// Arranca la interfaz web + el proxy de datos en vivo (/api/candles, /api/quote, /api/search)
// en http://localhost:3456 y abre el navegador automáticamente.

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import worker from "./_worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT || 3456);
const HOST = process.env.HOST || "127.0.0.1";
const NO_OPEN = process.argv.includes("--no-open") || process.env.FREEVIEW_NO_OPEN === "1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css":  "text/css; charset=utf-8",
  ".js":   "application/javascript; charset=utf-8",
  ".mjs":  "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg":  "image/svg+xml",
  ".png":  "image/png",
  ".jpg":  "image/jpeg",
  ".ico":  "image/x-icon",
};

function serveStatic(reqUrl) {
  let pathname = decodeURIComponent(reqUrl.pathname || "/");
  if (pathname === "/") pathname = "/index.html";
  const resolved = path.resolve(PUBLIC_DIR, "." + pathname);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    return new Response("Forbidden", { status: 403 });
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return new Response("Not found", { status: 404 });
  }
  const ext = path.extname(resolved).toLowerCase();
  const data = fs.readFileSync(resolved);
  return new Response(data, {
    status: 200,
    headers: {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
    },
  });
}

const env = {
  ASSETS: {
    fetch: async (request) => serveStatic(new URL(request.url)),
  },
};

function openBrowser(url) {
  try {
    if (process.platform === "win32") {
      spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
    } else if (process.platform === "darwin") {
      spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
    } else {
      spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
    }
  } catch (_) {}
}

const server = http.createServer(async (req, res) => {
  try {
    const fullUrl = `http://${req.headers.host || `${HOST}:${PORT}`}${req.url || "/"}`;
    const webReq = new Request(fullUrl, {
      method: req.method || "GET",
      headers: req.headers,
    });
    const webRes = await worker.fetch(webReq, env, {});
    res.statusCode = webRes.status;
    webRes.headers.forEach((val, key) => res.setHeader(key, val));
    const buf = Buffer.from(await webRes.arrayBuffer());
    res.end(buf);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: err?.message || "Internal error" }));
  }
});

server.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\n  FreeView listo en ${url}`);
  console.log("  Pulsa Ctrl+C para cerrar el servidor.\n");
  if (!NO_OPEN) openBrowser(url);
});
