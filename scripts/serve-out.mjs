#!/usr/bin/env node
/**
 * Máy chủ tĩnh tối giản để xem thử bản xuất `out/` đúng như GitHub Pages phục vụ (npm run preview:pages).
 * Giữ nguyên tiền tố NEXT_PUBLIC_BASE_PATH, trả 404.html cho đường dẫn lạ. Chỉ dùng để thử trên máy.
 *   PORT=4173 (mặc định) · NEXT_PUBLIC_BASE_PATH=/cryptovision
 */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
// Cũng nhận tham số dòng lệnh: node scripts/serve-out.mjs --base=/cryptovision --port=4173
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
const base = (arg("base") ?? process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");
const port = Number(arg("port") ?? process.env.PORT ?? 4173);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".map": "application/json" };

if (!existsSync(join(out, "index.html"))) {
  console.error("Chưa có thư mục out/. Chạy: npm run build:pages");
  process.exit(1);
}

createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  if (base) {
    if (path === base) path = `${base}/`;
    if (!path.startsWith(`${base}/`)) {
      res.writeHead(302, { Location: `${base}/` });
      return res.end();
    }
    path = path.slice(base.length);
  }
  let file = normalize(join(out, path));
  if (file !== out && !file.startsWith(out + sep)) {
    res.writeHead(403);
    return res.end();
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  let status = 200;
  if (!existsSync(file)) {
    file = join(out, "404.html");
    status = 404;
  }
  res.writeHead(status, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-cache" });
  res.end(readFileSync(file));
}).listen(port, () => console.log(`Xem thử bản tĩnh: http://localhost:${port}${base}/`));
