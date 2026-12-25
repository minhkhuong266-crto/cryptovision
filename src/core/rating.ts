/** Chấm điểm coin 0–100 theo 6 tiêu chí (luật cố định, không phải mô hình học máy). */
import { lin, type Num } from "./indicators";
import type { Derivs, Features } from "./features";
import { fmt } from "../lib/format";

export type RatingPart = { key: string; label: string; points: number; max: number; why: string };
export type Rating = { score: number; grade: string; parts: RatingPart[] };

export const MAX_POINTS = { trend: 25, momentum: 20, flow: 15, derivs: 15, liquidity: 10, safety: 15 } as const;

export function gradeOf(score: number): string {
  if (score >= 85) return "A+";
  if (score >= 75) return "A";
  if (score >= 65) return "B+";
  if (score >= 55) return "B";
  if (score >= 45) return "C";
  if (score >= 35) return "D";
  return "E";
}

const pct = (x: Num, digits = 1) => (x === null ? "chưa có số liệu" : `${x > 0 ? "+" : ""}${fmt(x, digits)}%`);
const mark = (b: boolean | null) => (b === null ? "?" : b ? "✓" : "✗");

/** Điểm funding (tối đa 8): dương nhẹ là lành mạnh, quá cao là đòn bẩy long quá đông, âm sâu là bi quan. */
export function fundingPoints(funding: Num): number {
  if (funding === null) return 4;
  const f = funding * 100; // % mỗi kỳ
  if (f >= 0 && f <= 0.012) return 8;
  if (f > 0.012 && f <= 0.03) return 6;
  if (f > 0.03 && f <= 0.06) return 3;
  if (f > 0.06) return 1;
  if (f >= -0.01) return 6;
  if (f >= -0.03) return 5;
  return 4;
}

/** Điểm vị thế mở so với giá (tối đa 7): giá tăng kèm vị thế mở tăng là xu hướng có tiền mới ủng hộ. */
export function oiPoints(chg7d: Num, oiChg7d: Num): number {
  if (chg7d === null || oiChg7d === null) return 3.5;
  if (chg7d >= 0 && oiChg7d >= 0) return 7;
  if (chg7d >= 0) return 4;      // giá tăng do đóng vị thế bán
  if (oiChg7d >= 0) return 1;    // giá giảm mà vị thế mở tăng: lực bán khống mới hoặc bên mua bị kẹt
  return 3;                      // giá giảm, đòn bẩy đang được xả
}

export function rate(f: Features, d: Derivs): Rating {
  const M = MAX_POINTS;
  const above = (ma: Num) => (ma === null ? null : f.price > ma);
  const a20 = above(f.ma20), a50 = above(f.ma50), a200 = above(f.ma200);
  const half = (b: boolean | null, pts: number) => (b === null ? pts / 2 : b ? pts : 0);
  const stacked = f.ma20 !== null && f.ma50 !== null ? f.ma20 > f.ma50 : null;

  const trend = half(a20, 5) + half(a50, 6) + half(a200, 6) + half(stacked, 4) + half(f.ma50Rising, 4);

  let rsiPts = 3;
  if (f.rsi !== null) rsiPts = f.rsi >= 50 && f.rsi <= 70 ? 6 : f.rsi > 70 && f.rsi <= 80 ? 4 : f.rsi > 80 ? 2 : f.rsi >= 40 ? 3 : f.rsi >= 30 ? 2 : 1;
  const momentum = lin(f.rs30, -20, 20, 8) + lin(f.rs90, -30, 30, 6) + rsiPts;

  const volPts = f.volTrend === null ? 3 : (f.chg7d ?? 0) >= 0 ? lin(f.volTrend, 0.7, 1.5, 6) : 6 - lin(f.volTrend, 0.7, 1.5, 6);
  const flow = lin(f.upVolShare, 0.4, 0.65, 9) + volPts;

  const derivs = fundingPoints(d.funding) + oiPoints(f.chg7d, d.oiChg7d);

  const liquidity = lin(f.quoteVol > 0 ? Math.log10(f.quoteVol) : null, 7, 9, M.liquidity);

  const safety = lin(f.atrPct === null ? null : -f.atrPct, -12, -3, 6) + lin(f.drawdown, -70, -10, 5) + lin(f.days, 60, 365, 4);

  const parts: RatingPart[] = [
    { key: "trend", label: "Xu hướng giá", points: trend, max: M.trend, why: `Trên MA20/MA50/MA200: ${mark(a20)}${mark(a50)}${mark(a200)}; MA20 ${stacked === null ? "chưa đủ dữ liệu" : stacked ? "trên" : "dưới"} MA50; MA50 ${f.ma50Rising === null ? "chưa đủ dữ liệu" : f.ma50Rising ? "dốc lên" : "dốc xuống"}` },
    { key: "momentum", label: "Động lượng và sức mạnh so với BTC", points: momentum, max: M.momentum, why: `So với BTC: 30 ngày ${pct(f.rs30)}, 90 ngày ${pct(f.rs90)}; RSI ${f.rsi === null ? "chưa có" : fmt(f.rsi, 0)}` },
    { key: "flow", label: "Dòng tiền và khối lượng", points: flow, max: M.flow, why: `${f.upVolShare === null ? "Chưa đủ dữ liệu" : `${fmt((f.upVolShare * 100), 0)}% giá trị giao dịch 20 ngày rơi vào ngày tăng`}; khối lượng 5 ngày bằng ${f.volTrend === null ? "?" : fmt(f.volTrend, 2)} lần trung bình 30 ngày` },
    { key: "derivs", label: "Phái sinh", points: derivs, max: M.derivs, why: d.funding === null ? "Chưa có số liệu phái sinh – chấm mức trung tính" : `Funding ${fmt((d.funding * 100), 4)}% mỗi kỳ; vị thế mở 7 ngày ${pct(d.oiChg7d)} trong khi giá ${pct(f.chg7d)}` },
    { key: "liquidity", label: "Thanh khoản", points: liquidity, max: M.liquidity, why: `Giá trị giao dịch nến ngày gần nhất ${fmt((f.quoteVol / 1e6), 0)} triệu USD` },
    { key: "safety", label: "Mức độ an toàn", points: safety, max: M.safety, why: `Biến động ${f.atrPct === null ? "?" : fmt(f.atrPct, 1)}% mỗi ngày; thấp hơn đỉnh ${fmt(Math.abs(f.drawdown), 0)}%; có ${f.days} ngày dữ liệu` },
  ];
  const score = Math.round(parts.reduce((s, p) => s + p.points, 0) * 10) / 10;
  return { score, grade: gradeOf(score), parts: parts.map((p) => ({ ...p, points: Math.round(p.points * 10) / 10 })) };
}

/** Điểm "sẵn sàng bùng nổ" 0–100: nền giá chặt, biến động co hẹp, sát đỉnh nền, mạnh hơn BTC. */
export function radarScore(f: Features): number {
  const squeeze = f.squeeze === null ? 12 : (1 - f.squeeze) * 25;
  const base = lin(f.baseDays, 5, 40, 20);
  const near = f.distHi20 === null ? 10 : lin(f.distHi20, -15, 0, 20);
  const rs = lin(f.rs30, -15, 15, 15);
  const dry = f.volTrend === null ? 5 : 10 - lin(f.volTrend, 0.6, 1.4, 10) * 0.5;
  const trend = f.trend === "up" ? 10 : f.trend === "side" ? 6 : 1;
  return Math.round(squeeze + base + near + rs + dry + trend);
}
