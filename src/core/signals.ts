/** Tín hiệu theo luật cố định. Đây là kế hoạch tham khảo do máy sinh ra, không phải khuyến nghị đầu tư. */
import type { Bar, Derivs, Features } from "./features";
import { fmt, fmtPrice } from "../lib/format";

export type SignalType = "breakout" | "pullback" | "oversold" | "breakdown" | "overheat";
export type Signal = {
  type: SignalType;
  label: string;
  /** buy: điểm vào theo xu hướng; watch: theo dõi; risk: cảnh báo. */
  side: "buy" | "watch" | "risk";
  entry?: number;
  stop?: number;
  target1?: number;
  target2?: number;
  reasons: string[];
};

export const SIGNAL_LABELS: Record<SignalType, string> = {
  breakout: "Vượt nền", pullback: "Điều chỉnh trong xu hướng tăng", oversold: "Quá bán, có nến hồi", breakdown: "Gãy hỗ trợ", overheat: "Đòn bẩy quá nóng",
};

const plan = (entry: number, stop: number) => ({ entry, stop, target1: entry + 2 * (entry - stop), target2: entry + 3 * (entry - stop) });

export function detectSignal(f: Features, d: Derivs, bars: Bar[]): Signal | null {
  const n = bars.length;
  if (n < 30 || f.atr === null) return null;
  const low10 = Math.min(...bars.slice(-10).map((b) => b[3]));
  const prevClose = bars[n - 2][4];
  const vol = f.volRatio ?? 0;

  if (f.lo20 !== null && f.price < f.lo20 && vol >= 1.3) {
    return { type: "breakdown", label: SIGNAL_LABELS.breakdown, side: "risk", reasons: [`Giá xuống dưới đáy 20 ngày (${fmtPrice(f.lo20)})`, `Khối lượng gấp ${fmt(vol, 1)} lần trung bình 20 ngày`] };
  }
  if (f.ma50 !== null && f.price < f.ma50 && prevClose >= f.ma50 && vol >= 1.5) {
    return { type: "breakdown", label: SIGNAL_LABELS.breakdown, side: "risk", reasons: ["Giá vừa xuống dưới MA50", `Khối lượng gấp ${fmt(vol, 1)} lần trung bình 20 ngày`] };
  }
  if (d.funding !== null && d.funding >= 0.0006 && (d.oiChg7d ?? 0) >= 20) {
    return { type: "overheat", label: SIGNAL_LABELS.overheat, side: "risk", reasons: [`Funding ${fmt((d.funding * 100), 3)}% mỗi kỳ – bên mua đang trả phí cao`, `Vị thế mở tăng ${fmt((d.oiChg7d as number), 0)}% trong 7 ngày`] };
  }
  if (n >= 60 && f.hi20 !== null && f.price > f.hi20 && vol >= 1.5 && (f.ma50 === null || f.price > f.ma50)) {
    const stop = Math.max(low10, f.price - 3 * f.atr);
    if (stop < f.price) {
      return { type: "breakout", label: SIGNAL_LABELS.breakout, side: "buy", ...plan(f.price, stop), reasons: [`Giá vượt đỉnh 20 ngày (${fmtPrice(f.hi20)})`, `Khối lượng gấp ${fmt(vol, 1)} lần trung bình 20 ngày`, f.baseDays >= 10 ? `Trước đó tích lũy ${f.baseDays} ngày` : "Nền tích lũy ngắn – độ tin cậy thấp hơn"] };
    }
  }
  const stacked = f.ma20 !== null && f.ma50 !== null && f.ma20 > f.ma50 && (f.ma200 === null || f.ma50 > f.ma200);
  if (stacked && f.ma20 !== null && f.ma50 !== null && f.price > f.ma50 && Math.abs(f.price / f.ma20 - 1) <= 0.03 && f.rsi !== null && f.rsi >= 40 && f.rsi <= 62 && (f.chg1d ?? 0) > 0) {
    return { type: "pullback", label: SIGNAL_LABELS.pullback, side: "buy", ...plan(f.price, f.price - 2 * f.atr), reasons: ["MA20 trên MA50 – xu hướng trung hạn tăng", "Giá lùi về sát MA20 rồi tăng lại", `RSI ${fmt(f.rsi, 0)} – chưa quá mua`] };
  }
  if (f.rsi !== null && f.rsi < 30 && (f.chg1d ?? 0) > 0) {
    const low3 = Math.min(...bars.slice(-3).map((b) => b[3]));
    return { type: "oversold", label: SIGNAL_LABELS.oversold, side: "watch", entry: f.price, stop: low3, reasons: [`RSI ${fmt(f.rsi, 0)} – vùng quá bán`, "Nến gần nhất tăng trở lại", "Ngược xu hướng: rủi ro cao, chỉ để theo dõi"] };
  }
  return null;
}

export type LiqBucket = { pct: number; price: number; longUsd: number; shortUsd: number };

/**
 * Ước tính vùng thanh lý: giả định vị thế được mở rải theo khối lượng các nến gần đây ở vài mức đòn bẩy phổ biến,
 * bỏ những mức giá thanh lý mà giá đã chạm sau đó, rồi chia theo tổng vị thế mở hiện tại.
 * Đây là mô hình, không phải lệnh thật trên sàn.
 */
export function estimateLiquidations(bars: Bar[], oiUsd: number, step = 2, range = 20): LiqBucket[] {
  const tiers: [lev: number, share: number][] = [[5, 0.2], [10, 0.3], [25, 0.3], [50, 0.15], [100, 0.05]];
  const n = bars.length;
  if (n < 10 || !(oiUsd > 0)) return [];
  const price = bars[n - 1][4];
  const buckets = new Map<number, LiqBucket>();
  for (let p = -range; p <= range; p += step) if (p !== 0) buckets.set(p, { pct: p, price: price * (1 + p / 100), longUsd: 0, shortUsd: 0 });
  let total = 0;
  const add = (liq: number, w: number, side: "longUsd" | "shortUsd") => {
    const p = (liq / price - 1) * 100;
    const key = p < 0 ? Math.floor(p / step) * step : Math.ceil(p / step) * step;
    const b = buckets.get(key);
    if (b) b[side] += w;
  };
  for (let i = 0; i < n; i++) {
    const [, , h, l, c, , q] = bars[i];
    const entry = (h + l + c) / 3;
    const weight = q * Math.pow(0.97, n - 1 - i); // vị thế cũ dần được đóng
    let minAfter = Infinity, maxAfter = -Infinity;
    for (let j = i + 1; j < n; j++) {
      minAfter = Math.min(minAfter, bars[j][3]);
      maxAfter = Math.max(maxAfter, bars[j][2]);
    }
    for (const [lev, share] of tiers) {
      const w = weight * share * 0.5;
      total += 2 * w;
      const longLiq = entry * (1 - 1 / lev + 0.005), shortLiq = entry * (1 + 1 / lev - 0.005);
      if (longLiq < price && longLiq < minAfter) add(longLiq, w, "longUsd");
      if (shortLiq > price && shortLiq > maxAfter) add(shortLiq, w, "shortUsd");
    }
  }
  if (!(total > 0)) return [];
  const k = oiUsd / total;
  return [...buckets.values()].map((b) => ({ ...b, longUsd: b.longUsd * k, shortUsd: b.shortUsd * k })).sort((a, b) => b.pct - a.pct);
}
