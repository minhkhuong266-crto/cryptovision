import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { AppShell } from "@/components/layout/AppShell";

const beVietnam = Be_Vietnam_Pro({
  variable: "--font-be-vietnam",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const base = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");

/** Màn hình khởi động iOS: (rộng, cao) điểm CSS × tỉ lệ điểm ảnh – khớp scripts/make_icons.py. */
const SPLASH: [number, number, number][] = [
  [440, 956, 3], [430, 932, 3], [428, 926, 3], [420, 912, 3], [414, 896, 3], [414, 896, 2],
  [402, 874, 3], [393, 852, 3], [390, 844, 3], [375, 812, 3], [375, 667, 2],
];

export const metadata: Metadata = {
  title: { default: "CryptoVision", template: "%s · CryptoVision" },
  description: "Theo dõi và chấm điểm thị trường crypto từ dữ liệu công khai.",
  applicationName: "CryptoVision",
  // Biểu tượng (icon.png, apple-icon.png) và manifest (manifest.ts) trong thư mục app được Next tự gắn thẻ <link>.
  appleWebApp: {
    capable: true,
    title: "CryptoVision",
    statusBarStyle: "black-translucent",
    startupImage: SPLASH.map(([w, h, dpr]) => ({
      url: `${base}/splash/splash-${w * dpr}x${h * dpr}.png`,
      media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
    })),
  },
  formatDetection: { telephone: false, email: false, address: false },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0C1020" },
    { media: "(prefers-color-scheme: light)", color: "#0C1020" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // cho nội dung tràn dưới tai thỏ; lề an toàn xử lý bằng env(safe-area-inset-*)
};

const themeScript = `(function(){try{var t=localStorage.getItem('cv-theme');if(t==='light'){document.documentElement.classList.remove('dark')}else{document.documentElement.classList.add('dark')}}catch(e){document.documentElement.classList.add('dark')}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi" className={`${beVietnam.variable} dark h-full antialiased`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
