/**
 * Đường dẫn trang phân tích coin. Dùng tham số truy vấn (/coin?s=SOL) thay cho đoạn động (/coin/SOL)
 * vì bản xuất tĩnh (GitHub Pages) không phục vụ được đường dẫn động cho mã bất kỳ.
 */
export const coinHref = (base: string) => `/coin?s=${encodeURIComponent(base.toUpperCase())}`;

/** Bỏ dấu / cuối (bản xuất tĩnh bật trailingSlash) để so khớp đường dẫn ổn định. */
export const cleanPath = (pathname: string | null) => (pathname || "/").replace(/\/+$/, "") || "/";

/** Các trang hiển thị toàn màn hình, không có thanh điều hướng. */
export const BARE_ROUTES = ["/install"];
