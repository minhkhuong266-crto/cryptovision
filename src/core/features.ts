/** Bảng đặc trưng một dòng cho mỗi coin, tính từ nến ngày. */
import { atr, bbWidth, last, mean, pctChange, percentileOfLast, rsi, sma, type Num } from "./indicators";

/** Một nến: [thời điểm mở (ms), mở, cao, thấp, đóng, khối lượng coin, giá trị giao dịch USD]. */
export type Bar = [t: number, o: number, h: number, l: number, c: number, v: number, q: number];

export type Derivs = {
  /** Funding kỳ gần nhất, dạng tỉ lệ (0.0001 = 0,01%). */
  funding: Num;
  /** Giá trị vị thế mở, USD. */
  oiUsd: Num;
  /** % thay đổi vị thế mở so với 1 và 7 ngày trước. */
  oiChg1d: Num;
  oiChg7d: Num;
};

export const NO_DERIVS: Derivs = { funding: null, oiUsd: null, oiChg1d: null, oiChg7d: null };

export type Features = {
  symbol: string;
  /** Tên hiển thị: BTCUSDT -> BTC. */
  base: string;
  days: number;
  price: number;
  chg1d: Num;
  chg7d: Num;
  chg30d: Num;
  chg90d: Num;
  ma20: Num;
  ma50: Num;
  ma200: Num;
  /** MA50 hôm nay cao hơn 10 ngày trước. */
  ma50Rising: boolean | null;
  rsi: Num;
  /** ATR 14 ngày theo % giá. */
  atrPct: Num;
  atr: Num;
  /** Giá trị giao dịch nến gần nhất, USD. */
  quoteVol: number;
  /** Giá trị giao dịch nến gần nhất so với trung bình 20 nến trước. */
  volRatio: Num;
  /** Trung bình 5 ngày so với trung bình 30 ngày. */
  volTrend: Num;
  /** Tỉ trọng giá trị giao dịch rơi vào ngày tăng trong 20 ngày (0–1). */
  upVolShare: Num;
  /** % cách đỉnh cao nhất trong dữ liệu (âm). */
  drawdown: number;
  /** Đỉnh 20 ngày trước đó (không tính hôm nay) và % khoảng cách tới nó. */
  hi20: Num;
  distHi20: Num;
  lo20: Num;
  /** Chênh lệch lợi suất so với BTC, điểm %. */
  rs30: Num;
  rs90: Num;
  /** Vị trí độ rộng Bollinger trong 120 ngày (0 = hẹp nhất). */
  squeeze: Num;
  /** Số ngày gần nhất giá đóng cửa nằm trong biên 20%. */
  baseDays: number;
  trend: "up" | "down" | "side";
};

export const baseName = (symbol: string): string => symbol.replace(/USDT$/, "");

/** Số ngày liền trước hôm nay mà giá đóng cửa dao động trong biên `band` (mặc định 20%). */
export function baseLength(close: number[], band = 0.2, max = 90): number {
  let hi = -Infinity, lo = Infinity, n = 0;
  for (let i = close.length - 2; i >= 0 && n < max; i--) {
    hi = Math.max(hi, close[i]);
    lo = Math.min(lo, close[i]);
    if (lo <= 0 || hi / lo - 1 > band) break;
    n++;
  }
  return n;
}

export function computeFeatures(symbol: string, bars: Bar[], btcClose?: number[]): Features | null {
  if (bars.length < 15) return null;
  const close = bars.map((b) => b[4]), high = bars.map((b) => b[2]), low = bars.map((b) => b[3]), q = bars.map((b) => b[6]);
  const n = close.length, price = close[n - 1];
  const ma20s = sma(close, 20), ma50s = sma(close, 50), ma200s = sma(close, 200);
  const ma20 = last(ma20s), ma50 = last(ma50s), ma200 = last(ma200s);
  const a = last(atr(high, low, close));
  const prevQ = q.slice(-21, -1);
  const avgQ20 = prevQ.length >= 10 ? mean(prevQ) : null;
  const win = Math.min(20, n - 1);
  let upQ = 0, allQ = 0;
  for (let i = n - win; i < n; i++) {
    allQ += q[i];
    if (close[i] >= close[i - 1]) upQ += q[i];
  }
  const prevHigh = high.slice(-21, -1), prevLow = low.slice(-21, -1);
  const hi20 = prevHigh.length >= 10 ? Math.max(...prevHigh) : null;
  const lo20 = prevLow.length >= 10 ? Math.min(...prevLow) : null;
  const rs = (d: number): Num => {
    const mine = pctChange(close, d), btc = btcClose ? pctChange(btcClose, d) : null;
    return mine === null || btc === null ? null : mine - btc;
  };
  const maxHigh = Math.max(...high);
  let trend: Features["trend"] = "side";
  if (ma20 !== null && ma50 !== null) {
    if (price > ma20 && ma20 > ma50) trend = "up";
    else if (price < ma20 && ma20 < ma50) trend = "down";
  }
  return {
    symbol, base: baseName(symbol), days: n, price,
    chg1d: pctChange(close, 1), chg7d: pctChange(close, 7), chg30d: pctChange(close, 30), chg90d: pctChange(close, 90),
    ma20, ma50, ma200,
    ma50Rising: ma50 !== null && n > 60 && ma50s[n - 11] !== null ? ma50 > (ma50s[n - 11] as number) : null,
    rsi: last(rsi(close)),
    atr: a, atrPct: a !== null && price > 0 ? (a / price) * 100 : null,
    quoteVol: q[n - 1],
    volRatio: avgQ20 ? q[n - 1] / avgQ20 : null,
    volTrend: n >= 35 ? mean(q.slice(-5)) / mean(q.slice(-30)) : null,
    upVolShare: allQ > 0 ? upQ / allQ : null,
    drawdown: maxHigh > 0 ? (price / maxHigh - 1) * 100 : 0,
    hi20, lo20, distHi20: hi20 ? (price / hi20 - 1) * 100 : null,
    rs30: rs(30), rs90: rs(90),
    squeeze: percentileOfLast(bbWidth(close), 120),
    baseDays: baseLength(close),
    trend,
  };
}
