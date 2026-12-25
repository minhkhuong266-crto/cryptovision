/** Sức khỏe thị trường 0–100 và chu kỳ Bitcoin. */
import { clamp, lin, mean, type Num } from "./indicators";
import type { Features } from "./features";
import { fmt } from "../lib/format";

export type HealthPart = { key: string; label: string; weight: number; score: number; why: string };
export type Health = { score: number; label: string; parts: HealthPart[]; breadth: { up: number; down: number; flat: number; above20: number; above50: number; above200: number; total: number } };

export function healthLabel(score: number): string {
  if (score >= 86) return "Rất tích cực";
  if (score >= 71) return "Tích cực";
  if (score >= 56) return "Khá";
  if (score >= 41) return "Trung tính";
  if (score >= 21) return "Tiêu cực";
  return "Rất tiêu cực";
}

const median = (a: number[]): Num => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Điểm funding trung bình toàn thị trường: quanh 0,005–0,01% là lành mạnh; quá cao là quá nóng; âm là sợ hãi. */
export function fundingHealth(avg: Num): number {
  if (avg === null) return 50;
  const f = avg * 100;
  if (f >= 0.003 && f <= 0.012) return 85;
  if (f > 0.012) return clamp(85 - ((f - 0.012) / 0.05) * 70, 10, 85);
  if (f >= 0) return 65;
  return clamp(65 + (f / 0.02) * 40, 15, 65);
}

export function marketHealth(coins: Features[], btc: Features | undefined, extra: { fng: Num; avgFunding: Num }): Health {
  const share = (pick: (f: Features) => boolean | null) => {
    const known = coins.map(pick).filter((x): x is boolean => x !== null);
    return known.length ? (known.filter(Boolean).length / known.length) * 100 : 50;
  };
  const up = coins.filter((c) => (c.chg1d ?? 0) > 0.1).length, down = coins.filter((c) => (c.chg1d ?? 0) < -0.1).length;
  const above20 = share((c) => (c.ma20 === null ? null : c.price > c.ma20));
  const above50 = share((c) => (c.ma50 === null ? null : c.price > c.ma50));
  const above200 = share((c) => (c.ma200 === null ? null : c.price > c.ma200));

  let btcScore = 50, btcWhy = "Chưa có dữ liệu BTC";
  if (btc) {
    const pts = (btc.ma50 !== null && btc.price > btc.ma50 ? 30 : 0) + (btc.ma200 !== null && btc.price > btc.ma200 ? 30 : 0) + (btc.ma20 !== null && btc.price > btc.ma20 ? 15 : 0) + (btc.ma50Rising ? 15 : 0) + lin(btc.chg30d, -15, 15, 10);
    btcScore = clamp(pts, 0, 100);
    btcWhy = `BTC ${btc.ma50 !== null && btc.price > btc.ma50 ? "trên" : "dưới"} MA50, ${btc.ma200 !== null && btc.price > btc.ma200 ? "trên" : "dưới"} MA200; 30 ngày ${btc.chg30d === null ? "?" : fmt(btc.chg30d, 1)}%`;
  }
  const breadthScore = clamp(0.4 * above50 + 0.3 * above20 + 0.3 * (coins.length ? (up / coins.length) * 100 : 50), 0, 100);
  const med7 = median(coins.map((c) => c.chg7d).filter((x): x is number => x !== null));
  const volTrend = mean(coins.map((c) => c.volTrend).filter((x): x is number => x !== null));
  const flowScore = clamp(lin(med7, -12, 12, 60) + lin(Number.isNaN(volTrend) ? null : (med7 ?? 0) >= 0 ? volTrend : 2 - volTrend, 0.7, 1.3, 40), 0, 100);
  const derivScore = fundingHealth(extra.avgFunding);
  const sentiment = extra.fng === null ? 50 : clamp(extra.fng, 0, 100);
  const riskScore = btc ? clamp(lin(btc.atrPct === null ? null : -btc.atrPct, -6, -1.5, 50) + lin(btc.drawdown, -50, -5, 50), 0, 100) : 50;

  const parts: HealthPart[] = [
    { key: "btc", label: "Xu hướng Bitcoin", weight: 25, score: btcScore, why: btcWhy },
    { key: "breadth", label: "Độ rộng thị trường", weight: 20, score: breadthScore, why: `${up} coin tăng, ${down} giảm; ${fmt(above50, 0)}% trên MA50` },
    { key: "flow", label: "Dòng tiền", weight: 15, score: flowScore, why: `Trung vị 7 ngày ${med7 === null ? "?" : fmt(med7, 1)}%; khối lượng 5 ngày bằng ${Number.isNaN(volTrend) ? "?" : fmt(volTrend, 2)} lần trung bình 30 ngày` },
    { key: "derivs", label: "Phái sinh", weight: 15, score: derivScore, why: extra.avgFunding === null ? "Chưa có số liệu funding" : `Funding trung bình ${fmt((extra.avgFunding * 100), 4)}% mỗi kỳ` },
    { key: "sentiment", label: "Tâm lý", weight: 10, score: sentiment, why: extra.fng === null ? "Chưa có chỉ số Sợ hãi và Tham lam" : `Chỉ số Sợ hãi và Tham lam ${extra.fng}` },
    { key: "risk", label: "Biến động và rủi ro", weight: 15, score: riskScore, why: btc ? `BTC dao động ${btc.atrPct === null ? "?" : fmt(btc.atrPct, 1)}% mỗi ngày, thấp hơn đỉnh ${fmt(Math.abs(btc.drawdown), 0)}%` : "Chưa có dữ liệu BTC" },
  ];
  const score = Math.round(parts.reduce((s, p) => s + (p.score * p.weight) / 100, 0));
  return {
    score, label: healthLabel(score), parts: parts.map((p) => ({ ...p, score: Math.round(p.score) })),
    breadth: { up, down, flat: coins.length - up - down, above20, above50, above200, total: coins.length },
  };
}

export type CyclePhase = { key: "bottom" | "recovery" | "growth" | "euphoria"; label: string; desc: string };

/** Giai đoạn chu kỳ theo MVRV (vốn hóa thị trường chia vốn hóa thực hiện). */
export function cyclePhase(mvrv: number): CyclePhase {
  if (mvrv < 1) return { key: "bottom", label: "Vùng đáy", desc: "Giá dưới giá vốn bình quân của toàn mạng – trong lịch sử là vùng tích lũy dài hạn." };
  if (mvrv < 2) return { key: "recovery", label: "Tích lũy – phục hồi", desc: "Giá trên giá vốn bình quân nhưng chưa nóng." };
  if (mvrv < 3.2) return { key: "growth", label: "Tăng trưởng", desc: "Lãi chưa thực hiện của người nắm giữ đang lớn dần." };
  return { key: "euphoria", label: "Hưng phấn", desc: "Trong lịch sử, MVRV trên 3,2 thường xuất hiện gần đỉnh chu kỳ." };
}

/** Bản tin tự động từ số liệu (không dùng mô hình ngôn ngữ). */
export function bulletin(h: Health, btc: Features | undefined, extra: { fng: Num; avgFunding: Num; mvrv: Num; leaders: string[]; btcPrice?: number; btcChg24h?: number }): string[] {
  const out: string[] = [];
  const px = extra.btcPrice ?? btc?.price, chg = extra.btcChg24h ?? btc?.chg1d ?? null;
  out.push(`Sức khỏe thị trường ${h.score}/100 (${h.label}).${px !== undefined ? ` BTC ${fmt(px, 0)} USD, 24 giờ ${chg === null ? "?" : `${chg > 0 ? "+" : ""}${fmt(chg, 2)}%`}.` : ""}`);
  out.push(`Độ rộng: ${h.breadth.up} coin tăng, ${h.breadth.down} giảm; ${fmt(h.breadth.above50, 0)}% trên MA50 và ${fmt(h.breadth.above200, 0)}% trên MA200.`);
  const bits: string[] = [];
  if (extra.fng !== null) bits.push(`chỉ số Sợ hãi và Tham lam ${extra.fng}`);
  if (extra.avgFunding !== null) bits.push(`funding trung bình ${fmt((extra.avgFunding * 100), 4)}%`);
  if (extra.mvrv !== null) bits.push(`MVRV ${fmt(extra.mvrv, 2)} (${cyclePhase(extra.mvrv).label.toLowerCase()})`);
  if (bits.length) out.push(`${bits.join(", ")}.`.replace(/^./, (c) => c.toUpperCase()));
  if (extra.leaders.length) out.push(`Mạnh hơn BTC trong 30 ngày: ${extra.leaders.join(", ")}.`);
  return out;
}
