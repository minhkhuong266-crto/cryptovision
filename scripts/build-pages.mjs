#!/usr/bin/env node
/**
 * Build bản tĩnh cho GitHub Pages (npm run build:pages) -> thư mục out/.
 *
 * Biến môi trường (đều tùy chọn):
 *   NEXT_PUBLIC_BASE_PATH  tiền tố đường dẫn, ví dụ /cryptovision (workflow lấy từ actions/configure-pages)
 *   NEXT_PUBLIC_DATA_URL   nơi đặt ảnh chụp dữ liệu (https://raw.githubusercontent.com/<tài-khoản>/<kho>/data). Bỏ trống: thư mục data/ của chính trang.
 *   BUILD_ID               mã bản build để dọn cache của service worker (mặc định: thời điểm build)
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "out");
const env = { ...process.env, NEXT_OUTPUT: "export" };

const dataUrl = (env.NEXT_PUBLIC_DATA_URL || "").trim();
if (dataUrl && !/^https:\/\//i.test(dataUrl)) {
  console.error(`NEXT_PUBLIC_DATA_URL phải bắt đầu bằng https:// (đang là "${dataUrl}") – trang GitHub Pages chạy HTTPS nên trình duyệt chặn nguồn http://.`);
  process.exit(1);
}
console.log(`Build tĩnh · basePath="${env.NEXT_PUBLIC_BASE_PATH || ""}" · ảnh chụp dữ liệu="${dataUrl || "(thư mục data/ của trang)"}"`);

const next = join(root, "node_modules", "next", "dist", "bin", "next");
const r = spawnSync(process.execPath, [next, "build"], { cwd: root, env, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);
if (!existsSync(join(out, "index.html"))) {
  console.error("Không thấy out/index.html – build tĩnh thất bại.");
  process.exit(1);
}

// Build trên Windows: Next ghi tệp prefetch của từng segment thành thư mục con (__next.market\__PAGE__.txt) vì chỉ đổi "/" thành ".",
// trong khi trình duyệt hỏi __next.market.__PAGE__.txt -> 404 (điều hướng vẫn chạy nhưng mất prefetch). Gộp lại cho đúng tên.
// Trên Linux (GitHub Actions) tên đã đúng sẵn nên đoạn này không làm gì.
function flattenSegmentDirs(dir) {
  let fixed = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const full = join(dir, e.name);
    if (!e.name.startsWith("__next.")) {
      fixed += flattenSegmentDirs(full);
      continue;
    }
    const walk = (d, prefix) => {
      for (const f of readdirSync(d, { withFileTypes: true })) {
        if (f.isDirectory()) walk(join(d, f.name), `${prefix}.${f.name}`);
        else {
          renameSync(join(d, f.name), join(dir, `${prefix}.${f.name}`));
          fixed += 1;
        }
      }
    };
    walk(full, e.name);
    rmSync(full, { recursive: true, force: true });
  }
  return fixed;
}
const flattened = flattenSegmentDirs(out);
if (flattened) console.log(`Đã sửa tên ${flattened} tệp prefetch (build trên Windows).`);

// Service worker: gắn mã bản build để mỗi lần phát hành dọn cache cũ.
const buildId = (env.BUILD_ID || env.GITHUB_SHA || new Date().toISOString()).replace(/[^0-9A-Za-z]/g, "").slice(0, 16);
const sw = join(out, "sw.js");
writeFileSync(sw, readFileSync(sw, "utf8").replaceAll("__BUILD_ID__", buildId));

// GitHub Pages: tắt Jekyll (nếu không, thư mục _next bị bỏ qua) và dùng 404.html cho đường dẫn lạ.
writeFileSync(join(out, ".nojekyll"), "");
if (!existsSync(join(out, "404.html")) && existsSync(join(out, "404", "index.html"))) copyFileSync(join(out, "404", "index.html"), join(out, "404.html"));

console.log(`Xong: ${out} (bản build ${buildId})`);
