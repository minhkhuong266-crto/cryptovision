/** Chỉ báo kỹ thuật thuần (không phụ thuộc trình duyệt) – dùng chung cho ứng dụng và kiểm thử. */

export type Num = number | null;

export const last = <T>(a: T[]): T => a[a.length - 1];
export const mean = (a: number[]): number => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

/** Nội suy tuyến tính x trong [lo, hi] -> [0, pts]; thiếu số liệu -> mức trung tính (một nửa). */
export function lin(x: Num | undefined, lo: number, hi: number, pts: number): number {
  if (x === null || x === undefined || Number.isNaN(x)) return pts * 0.5;
  return clamp((x - lo) / (hi - lo), 0, 1) * pts;
}

/** Trung bình động đơn giản; phần tử chưa đủ dữ liệu là null. */
export function sma(v: number[], n: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= n) s -= v[i - n];
    if (i >= n - 1) out[i] = s / n;
  }
  return out;
}

/** Trung bình động hàm mũ, khởi tạo bằng SMA của n phần tử đầu. */
export function ema(v: number[], n: number): Num[] {
  const out: Num[] = new Array(v.length).fill(null);
  if (v.length < n) return out;
  const k = 2 / (n + 1);
  let e = mean(v.slice(0, n));
  out[n - 1] = e;
  for (let i = n; i < v.length; i++) {
    e = v[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

/** RSI Wilder. */
export function rsi(close: number[], n = 14): Num[] {
  const out: Num[] = new Array(close.length).fill(null);
  if (close.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = close[i] - close[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < close.length; i++) {
    const d = close[i] - close[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

/** Biên độ dao động trung bình (ATR Wilder). */
export function atr(high: number[], low: number[], close: number[], n = 14): Num[] {
  const out: Num[] = new Array(close.length).fill(null);
  if (close.length <= n) return out;
  const tr = (i: number) => Math.max(high[i] - low[i], Math.abs(high[i] - close[i - 1]), Math.abs(low[i] - close[i - 1]));
  let a = 0;
  for (let i = 1; i <= n; i++) a += tr(i);
  a /= n;
  out[n] = a;
  for (let i = n + 1; i < close.length; i++) {
    a = (a * (n - 1) + tr(i)) / n;
    out[i] = a;
  }
  return out;
}

/** Độ rộng dải Bollinger (4 độ lệch chuẩn chia trung bình). */
export function bbWidth(close: number[], n = 20): Num[] {
  const out: Num[] = new Array(close.length).fill(null);
  for (let i = n - 1; i < close.length; i++) {
    const w = close.slice(i - n + 1, i + 1);
    const m = mean(w);
    const sd = Math.sqrt(mean(w.map((x) => (x - m) ** 2)));
    out[i] = m > 0 ? (4 * sd) / m : null;
  }
  return out;
}

/** MACD (12, 26, 9): trả về histogram. */
export function macdHist(close: number[]): Num[] {
  const e12 = ema(close, 12), e26 = ema(close, 26);
  const line = close.map((_, i) => (e12[i] !== null && e26[i] !== null ? (e12[i] as number) - (e26[i] as number) : null));
  const start = line.findIndex((x) => x !== null);
  const out: Num[] = new Array(close.length).fill(null);
  if (start < 0) return out;
  const sig = ema(line.slice(start) as number[], 9);
  for (let i = start; i < close.length; i++) {
    const s = sig[i - start];
    out[i] = s === null ? null : (line[i] as number) - s;
  }
  return out;
}

/** % thay đổi so với n phần tử trước; null nếu chưa đủ dữ liệu. */
export function pctChange(v: number[], n: number): Num {
  if (v.length <= n) return null;
  const a = v[v.length - 1 - n];
  return a > 0 ? (last(v) / a - 1) * 100 : null;
}

/** Vị trí phần trăm (0–1) của giá trị cuối trong n giá trị gần nhất khác null. */
export function percentileOfLast(v: Num[], n: number): Num {
  const w = v.filter((x): x is number => x !== null).slice(-n);
  if (w.length < 20) return null;
  const cur = last(w);
  return w.filter((x) => x <= cur).length / w.length;
}
