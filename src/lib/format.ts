/** Định dạng số liệu kiểu Việt Nam (dấu phẩy thập phân, dấu chấm hàng nghìn). */
const nf = (digits: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const NF = [nf(0), nf(1), nf(2), nf(3), nf(4)];

type N = number | null | undefined;
const bad = (n: N): n is null | undefined => n === null || n === undefined || Number.isNaN(n);

export function fmt(n: N, digits = 0): string {
  if (bad(n)) return "–";
  return (NF[digits] ?? nf(digits)).format(n);
}

/** Giá coin tính bằng USD: số chữ số thập phân tự co giãn theo độ lớn. */
export function fmtPrice(n: N): string {
  if (bad(n)) return "–";
  const a = Math.abs(n);
  if (a === 0) return "0";
  if (a >= 10_000) return fmt(n, 0);
  if (a >= 100) return fmt(n, 1);
  if (a >= 1) return fmt(n, 2);
  if (a >= 0.01) return fmt(n, 4);
  return new Intl.NumberFormat("vi-VN", { maximumSignificantDigits: 4 }).format(n);
}

/** Số tiền lớn bằng USD, rút gọn: $1,85 nghìn tỷ · $12,4 tỷ · $350 tr. */
export function fmtUsd(n: N): string {
  if (bad(n)) return "–";
  const a = Math.abs(n), s = n < 0 ? "-" : "";
  if (a >= 1e12) return `${s}$${fmt(a / 1e12, 2)} nghìn tỷ`;
  if (a >= 1e9) return `${s}$${fmt(a / 1e9, a >= 1e11 ? 0 : 1)} tỷ`;
  if (a >= 1e6) return `${s}$${fmt(a / 1e6, a >= 1e8 ? 0 : 1)} tr`;
  if (a >= 1e3) return `${s}$${fmt(a / 1e3, 0)} nghìn`;
  return `${s}$${fmt(a, a >= 10 ? 0 : 2)}`;
}

export function fmtPct(n: N, digits = 2, sign = true): string {
  if (bad(n)) return "–";
  return `${sign && n > 0 ? "+" : ""}${fmt(n, digits)}%`;
}

/** Funding mỗi kỳ (tỉ lệ -> %): 0.0001 -> 0,0100%. */
export function fmtFunding(f: N): string {
  if (bad(f)) return "–";
  return `${f > 0 ? "+" : ""}${fmt(f * 100, 4)}%`;
}

/** Funding quy ra năm (3 kỳ mỗi ngày). */
export const fundingApr = (f: N): number | null => (bad(f) ? null : f * 3 * 365 * 100);

export function fmtTime(ms: N): string {
  if (bad(ms)) return "–";
  return new Date(ms).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
}

export function fmtAgo(ms: N): string {
  if (bad(ms)) return "–";
  const m = Math.max(0, Math.round((Date.now() - ms) / 60_000));
  if (m < 1) return "vừa xong";
  if (m < 60) return `${m} phút trước`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} giờ trước` : `${Math.round(h / 24)} ngày trước`;
}

export function changeClass(change: N): string {
  if (bad(change)) return "text-muted";
  if (change > 0) return "t-up";
  if (change < 0) return "t-down";
  return "t-ref";
}

/** Màu điểm 0–100 */
export function scoreColor(score: N): string {
  if (bad(score)) return "var(--muted)";
  if (score >= 86) return "#00835A";
  if (score >= 71) return "var(--up)";
  if (score >= 56) return "#7FDDB0";
  if (score >= 41) return "var(--ref)";
  if (score >= 21) return "var(--down)";
  return "#8B0000";
}

export const GRADE_COLORS: Record<string, string> = {
  "A+": "#00835A", A: "#00C878", "B+": "#7FDDB0", B: "#388BFF", C: "#F5C542", D: "#FF8C42", E: "#FF4560",
};

export const SIDE_COLORS: Record<string, string> = { buy: "var(--up)", watch: "var(--blue)", risk: "var(--down)" };
