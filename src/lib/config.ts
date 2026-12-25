/**
 * Cấu hình chạy phía trình duyệt. Ứng dụng là trang tĩnh: không có máy chủ riêng, không có tài khoản.
 */

export const APP_NAME = "CryptoVision";

/** Tiền tố đường dẫn khi triển khai dưới thư mục con (GitHub Pages: /ten-kho). Next tự thêm cho <Link> và router. */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || "").replace(/\/+$/, "");
/** Dùng cho tệp tĩnh tự viết đường dẫn (ảnh, sw.js) – những chỗ Next không tự thêm basePath. */
export const withBase = (path: string) => `${BASE_PATH}${path}`;

/**
 * Nơi đặt các tệp ảnh chụp do GitHub tính sẵn theo lịch (ví lớn, doanh thu giao thức, stablecoin).
 * Bản phát hành: nhánh `data` của kho (workflow đặt NEXT_PUBLIC_DATA_URL). Chạy trên máy: thư mục public/data.
 */
export const DATA_URL = (process.env.NEXT_PUBLIC_DATA_URL || withBase("/data")).replace(/\/+$/, "");

/** Ứng dụng đang chạy ở dạng đã cài lên màn hình chính (không có thanh địa chỉ)? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  // iPadOS 13+ tự nhận là Macintosh nhưng có màn cảm ứng
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
}
