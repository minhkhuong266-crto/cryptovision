import type { MetadataRoute } from "next";

// Bản xuất tĩnh (GitHub Pages) cần tệp manifest được sinh sẵn lúc build.
export const dynamic = "force-static";

const base = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: `${base}/`,
    name: "CryptoVision",
    short_name: "CryptoVision",
    description: "Theo dõi và chấm điểm thị trường crypto từ dữ liệu công khai.",
    lang: "vi",
    dir: "ltr",
    start_url: `${base}/`,
    scope: `${base}/`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#090C18",
    theme_color: "#0C1020",
    categories: ["finance", "business"],
    icons: [
      { src: `${base}/icons/icon-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${base}/icons/icon-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${base}/icons/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Phái sinh", url: `${base}/derivs/`, icons: [{ src: `${base}/icons/icon-192.png`, sizes: "192x192" }] },
      { name: "Radar", url: `${base}/radar/`, icons: [{ src: `${base}/icons/icon-192.png`, sizes: "192x192" }] },
      { name: "Danh mục", url: `${base}/portfolio/`, icons: [{ src: `${base}/icons/icon-192.png`, sizes: "192x192" }] },
    ],
  };
}
