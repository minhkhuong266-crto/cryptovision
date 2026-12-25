import type { NextConfig } from "next";

/**
 * Ứng dụng là trang tĩnh thuần:
 *  - `npm run dev`: chạy thử trên máy;
 *  - NEXT_OUTPUT=export (npm run build:pages): xuất ra thư mục `out/` để đưa lên GitHub Pages.
 *
 * NEXT_PUBLIC_BASE_PATH: tiền tố khi trang nằm dưới thư mục con, ví dụ GitHub Pages của kho "cryptovision"
 * phục vụ tại https://<tài-khoản>.github.io/cryptovision -> NEXT_PUBLIC_BASE_PATH=/cryptovision.
 */
const isExport = process.env.NEXT_OUTPUT === "export";
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");

const nextConfig: NextConfig = {
  output: isExport ? "export" : undefined,
  basePath: basePath || undefined,
  // GitHub Pages phục vụ /radar/ từ radar/index.html; có dấu / cuối để tải lại trang (F5) không bị 404.
  trailingSlash: isExport,
  images: { unoptimized: true },
  reactStrictMode: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
