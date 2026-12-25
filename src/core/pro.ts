/**
 * Phần tính toán cho các công cụ nâng cao (những thứ các nền tảng trả phí hay khóa ở gói đắt):
 * CVD, độ sâu sổ lệnh, quyền chọn (max pain, put/call, gamma), kỳ hạn, kiểm chứng tín hiệu trên quá khứ,
 * chỉ báo chu kỳ Bitcoin và các chỉ số on-chain suy ra từ dữ liệu miễn phí.
 * Thuần hàm, không gọi mạng – để kiểm thử được.
 */
import { computeFeatures, NO_DERIVS, type Bar } from "./features";
import { mean, sma, type Num } from "./indicators";
import { detectSignal, SIGNAL_LABELS, type Signal, type SignalType } from "./signals";

/* ------------------------------------------------------------------ CVD */
export type FlowInput = { t: number; close: number; quote: number; takerBuyQuote: number };
export type FlowPoint = { t: number; close: number; delta: number; cvd: number };

/** Mỗi nến: mua chủ động − bán chủ động = 2 × mua chủ động − tổng giá trị. Cộng dồn lại thành CVD (USD). */
export function cvdSeries(bars: FlowInput[]): FlowPoint[] {
  let cvd = 0;
  return bars.map((b) => {
    const delta = 2 * b.takerBuyQuote - b.quote;
    cvd += delta;
    return { t: b.t, close: b.close, delta, cvd };
  });
}

export type CvdRead = { priceChg: number; spot: Num; fut: number; text: string; tone: "up" | "down" | "flat" };

/** Đọc quan hệ giá – CVD giao ngay – CVD future trong cửa sổ đang xem. */
export function cvdRead(fut: FlowPoint[], spot: FlowPoint[] | null): CvdRead | null {
  if (fut.length < 2) return null;
  const priceChg = (fut[fut.length - 1].close / fut[0].close - 1) * 100;
  const f = fut[fut.length - 1].cvd, s = spot && spot.length ? spot[spot.length - 1].cvd : null;
  const up = priceChg > 0.5, down = priceChg < -0.5;
  let text: string, tone: CvdRead["tone"] = "flat";
  if (s === null) {
    text = f > 0 ? "Trên future, bên mua chủ động đang lấn át." : "Trên future, bên bán chủ động đang lấn át.";
    tone = f > 0 ? "up" : "down";
  } else if (up && s > 0) {
    text = "Giá tăng và giao ngay đang mua ròng – đợt tăng có tiền thật đỡ phía sau.";
    tone = "up";
  } else if (up && s <= 0 && f > 0) {
    text = "Giá tăng nhưng giao ngay bán ròng, chỉ future mua – đợt tăng dựa vào đòn bẩy, dễ hụt hơi.";
    tone = "down";
  } else if (up) {
    text = "Giá tăng dù cả hai bên đều bán chủ động nhiều hơn – lệnh mua chờ sẵn đang hấp thụ lực bán.";
    tone = "up";
  } else if (down && s > 0) {
    text = "Giá giảm nhưng giao ngay vẫn mua ròng – có người gom khi giá xuống.";
    tone = "up";
  } else if (down && s <= 0 && f <= 0) {
    text = "Giá giảm và cả giao ngay lẫn future đều bán ròng – lực bán là thật.";
    tone = "down";
  } else if (down) {
    text = "Giá giảm, giao ngay bán ròng trong khi future vẫn mua – bên mua đòn bẩy đang bị kẹt.";
    tone = "down";
  } else {
    text = s > 0 ? "Giá đi ngang, giao ngay mua ròng nhẹ." : "Giá đi ngang, giao ngay bán ròng nhẹ.";
  }
  return { priceChg, spot: s, fut: f, text, tone };
}

/* ------------------------------------------------------------------ sổ lệnh */
export type Level = [price: number, qty: number];
export type DepthBand = { pct: number; bidUsd: number; askUsd: number; covered: boolean };
export type Wall = { side: "bid" | "ask"; price: number; usd: number; distPct: number };
export type DepthSummary = { mid: number; spreadPct: number; coverPct: number; bands: DepthBand[]; walls: Wall[]; imbalance: Num; imbalancePct: number };

/**
 * Tóm tắt sổ lệnh: tổng lệnh chờ mua/bán trong từng khoảng cách tới giá hiện tại và các "bức tường" lớn nhất.
 * coverPct: sàn chỉ trả một số mức giá nhất định, nên chỉ những khoảng nằm trong phạm vi này mới đủ số liệu.
 */
export function depthSummary(bids: Level[], asks: Level[], bandPcts = [0.25, 0.5, 1, 2, 5]): DepthSummary | null {
  if (!bids.length || !asks.length) return null;
  const b = [...bids].sort((x, y) => y[0] - x[0]), a = [...asks].sort((x, y) => x[0] - y[0]);
  const mid = (b[0][0] + a[0][0]) / 2;
  if (!(mid > 0)) return null;
  const coverPct = Math.min((mid - b[b.length - 1][0]) / mid, (a[a.length - 1][0] - mid) / mid) * 100;
  const sumBid = (pct: number) => b.reduce((s, [p, q]) => (p >= mid * (1 - pct / 100) ? s + p * q : s), 0);
  const sumAsk = (pct: number) => a.reduce((s, [p, q]) => (p <= mid * (1 + pct / 100) ? s + p * q : s), 0);
  const bands = bandPcts.map((pct) => ({ pct, bidUsd: sumBid(pct), askUsd: sumAsk(pct), covered: pct <= coverPct + 1e-9 }));
  // Gom các mức giá thành từng nấc rộng 0,1% rồi lấy những nấc dày nhất mỗi bên – chỉ trong ±5% quanh giá, xa hơn thì chưa ảnh hưởng.
  const wallRange = Math.min(coverPct, 5);
  const step = mid * 0.001;
  const bucket = (rows: Level[], side: "bid" | "ask"): Wall[] => {
    const m = new Map<number, { usd: number; px: number }>();
    for (const [p, q] of rows) {
      if (Math.abs(p - mid) / mid * 100 > wallRange) continue;
      const k = Math.round(p / step);
      const cur = m.get(k) ?? { usd: 0, px: 0 };
      cur.usd += p * q;
      cur.px += p * p * q;
      m.set(k, cur);
    }
    return [...m.values()].filter((x) => x.usd > 0).map((x) => ({ side, price: x.px / x.usd, usd: x.usd, distPct: (x.px / x.usd / mid - 1) * 100 })).sort((x, y) => y.usd - x.usd).slice(0, 4);
  };
  // Độ nghiêng mua/bán đo ở gần giá: khoảng rộng nhất không quá ±1% mà sàn trả đủ số liệu.
  const ref = [...bands].reverse().find((x) => x.covered && x.pct <= 1) ?? bands.find((x) => x.covered) ?? bands[0];
  const tot = ref.bidUsd + ref.askUsd;
  return { mid, spreadPct: (a[0][0] - b[0][0]) / mid * 100, coverPct, bands, walls: [...bucket(b, "bid"), ...bucket(a, "ask")], imbalance: tot > 0 ? (ref.bidUsd - ref.askUsd) / tot : null, imbalancePct: ref.pct };
}

/* ------------------------------------------------------------------ vùng giá theo khối lượng */
export type ProfileRow = { lo: number; hi: number; mid: number; usd: number; inValue: boolean };
export type VolumeProfile = { rows: ProfileRow[]; poc: number; vah: number; val: number; total: number; from: number };

/**
 * Chia khoảng giá đã đi qua thành các nấc, rải giá trị giao dịch của từng nến đều trên khoảng cao–thấp của nến đó.
 * POC là nấc giao dịch nhiều nhất; vùng giá trị là dải liền quanh POC chứa `valuePct` tổng giá trị (mặc định 70%).
 */
export function volumeProfile(bars: Bar[], bins = 36, valuePct = 0.7): VolumeProfile | null {
  if (bars.length < 5) return null;
  const lo = Math.min(...bars.map((b) => b[3])), hi = Math.max(...bars.map((b) => b[2]));
  if (!(hi > lo) || !(lo > 0)) return null;
  const step = (hi - lo) / bins, usd = new Array<number>(bins).fill(0);
  for (const b of bars) {
    const q = b[6] > 0 ? b[6] : b[5] * b[4];
    const i0 = Math.min(bins - 1, Math.max(0, Math.floor((b[3] - lo) / step))), i1 = Math.min(bins - 1, Math.max(0, Math.floor((b[2] - lo) / step)));
    const span = b[2] - b[3];
    if (!(span > 0)) { usd[i0] += q; continue; }
    for (let i = i0; i <= i1; i++) {
      const a = Math.max(b[3], lo + i * step), z = Math.min(b[2], lo + (i + 1) * step);
      if (z > a) usd[i] += (q * (z - a)) / span;
    }
  }
  const total = usd.reduce((s, x) => s + x, 0);
  if (!(total > 0)) return null;
  const pocI = usd.indexOf(Math.max(...usd));
  let a = pocI, z = pocI, acc = usd[pocI];
  while (acc < total * valuePct && (a > 0 || z < bins - 1)) {
    const down = a > 0 ? usd[a - 1] : -1, up = z < bins - 1 ? usd[z + 1] : -1;
    if (up >= down) { z += 1; acc += usd[z]; } else { a -= 1; acc += usd[a]; }
  }
  const rows = usd.map((u, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, mid: lo + (i + 0.5) * step, usd: u, inValue: i >= a && i <= z }));
  return { rows, poc: rows[pocI].mid, vah: rows[z].hi, val: rows[a].lo, total, from: bars[0][0] };
}

/** Ngưỡng coi là "lệnh lớn" theo quy mô giao dịch của coin: khoảng 0,002% giá trị giao dịch 24 giờ, từ 20 nghìn tới 250 nghìn USD. */
export function bigTradeThreshold(vol24hUsd: number): number {
  const raw = Math.min(250_000, Math.max(20_000, vol24hUsd * 0.00002));
  if (raw >= 250_000) return 250_000;
  const mag = 10 ** Math.floor(Math.log10(raw));
  return Math.round(raw / mag) * mag;
}

/* ------------------------------------------------------------------ quyền chọn */
export type OptionRow = { expiry: number; strike: number; type: "C" | "P"; oi: number; iv: Num; vol: number };

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

/** Ngày đáo hạn kiểu Deribit: "27MAR27" -> 08:00 UTC ngày 27/03/2027. */
export function parseDeribitExpiry(s: string): number | null {
  const m = /^(\d{1,2})([A-Z]{3})(\d{2})$/.exec(s);
  if (!m || MONTHS[m[2]] === undefined) return null;
  return Date.UTC(2000 + Number(m[3]), MONTHS[m[2]], Number(m[1]), 8);
}

/** Tên hợp đồng Deribit: "BTC-27MAR27-60000-C". */
export function parseDeribitOption(name: string): { expiry: number; strike: number; type: "C" | "P" } | null {
  const p = name.split("-");
  if (p.length !== 4 || (p[3] !== "C" && p[3] !== "P")) return null;
  const expiry = parseDeribitExpiry(p[1]), strike = Number(p[2]);
  return expiry === null || !(strike > 0) ? null : { expiry, strike, type: p[3] };
}

/** Mức giá đáo hạn khiến tổng tiền người mua quyền chọn nhận được là ít nhất. */
export function maxPain(rows: OptionRow[]): number | null {
  const strikes = [...new Set(rows.map((r) => r.strike))].sort((x, y) => x - y);
  if (!strikes.length) return null;
  let best: number | null = null, bestPay = Infinity;
  for (const k of strikes) {
    let pay = 0;
    for (const r of rows) pay += r.oi * (r.type === "C" ? Math.max(0, k - r.strike) : Math.max(0, r.strike - k));
    if (pay < bestPay) {
      bestPay = pay;
      best = k;
    }
  }
  return best;
}

/** Gamma Black-Scholes (lãi suất 0). sigma và T tính theo năm. */
export function bsGamma(S: number, K: number, T: number, sigma: number): number {
  if (!(S > 0) || !(K > 0) || !(T > 0) || !(sigma > 0)) return 0;
  const d1 = (Math.log(S / K) + 0.5 * sigma * sigma * T) / (sigma * Math.sqrt(T));
  return Math.exp(-0.5 * d1 * d1) / Math.sqrt(2 * Math.PI) / (S * sigma * Math.sqrt(T));
}

export type ExpiryRow = { expiry: number; days: number; oiCall: number; oiPut: number; oiUsd: number; pcr: Num; maxPain: number | null; atmIv: Num };
export type StrikeRow = { strike: number; call: number; put: number; gex: number };
export type OptionsSummary = {
  spot: number; oiCall: number; oiPut: number; oiUsd: number; pcrOi: Num; pcrVol: Num;
  expiries: ExpiryRow[]; strikes: StrikeRow[]; gexTotal: number; callWall: number | null; putWall: number | null;
};

/**
 * Gộp bảng quyền chọn: theo ngày đáo hạn (vị thế mở, put/call, max pain, biến động kỳ vọng tại giá hiện tại)
 * và theo mức giá (vị thế mở call/put, gamma ước tính). Chỉ giữ các mức giá trong ±`range` quanh giá hiện tại để vẽ.
 * Gamma mỗi 1% giá = gamma × vị thế mở × giá² × 1%, call dương, put âm (giả định nhà tạo lập giữ vị thế ngược với khách).
 */
export function optionsSummary(rows: OptionRow[], spot: number, now: number, expiry: number | null = null, range = 0.4): OptionsSummary | null {
  const live = rows.filter((r) => r.expiry > now && r.oi >= 0);
  if (!live.length || !(spot > 0)) return null;
  const byExp = new Map<number, OptionRow[]>();
  for (const r of live) byExp.set(r.expiry, [...(byExp.get(r.expiry) ?? []), r]);
  const expiries: ExpiryRow[] = [...byExp.entries()].sort((x, y) => x[0] - y[0]).map(([e, rs]) => {
    const oiCall = rs.reduce((s, r) => (r.type === "C" ? s + r.oi : s), 0), oiPut = rs.reduce((s, r) => (r.type === "P" ? s + r.oi : s), 0);
    const near = [...rs].filter((r) => r.iv !== null && r.iv > 0).sort((x, y) => Math.abs(x.strike - spot) - Math.abs(y.strike - spot));
    const k0 = near[0]?.strike;
    const atm = near.filter((r) => r.strike === k0).map((r) => r.iv as number);
    return { expiry: e, days: (e - now) / 86_400_000, oiCall, oiPut, oiUsd: (oiCall + oiPut) * spot, pcr: oiCall > 0 ? oiPut / oiCall : null, maxPain: maxPain(rs), atmIv: atm.length ? mean(atm) : null };
  });
  const scope = expiry === null ? live : live.filter((r) => r.expiry === expiry);
  const m = new Map<number, StrikeRow>();
  for (const r of scope) {
    if (Math.abs(r.strike / spot - 1) > range) continue;
    const row = m.get(r.strike) ?? { strike: r.strike, call: 0, put: 0, gex: 0 };
    if (r.type === "C") row.call += r.oi;
    else row.put += r.oi;
    const g = bsGamma(spot, r.strike, (r.expiry - now) / (365 * 86_400_000), (r.iv ?? 0) / 100) * r.oi * spot * spot * 0.01;
    row.gex += r.type === "C" ? g : -g;
    m.set(r.strike, row);
  }
  const strikes = [...m.values()].sort((x, y) => x.strike - y.strike);
  const oiCall = live.reduce((s, r) => (r.type === "C" ? s + r.oi : s), 0), oiPut = live.reduce((s, r) => (r.type === "P" ? s + r.oi : s), 0);
  const vCall = live.reduce((s, r) => (r.type === "C" ? s + r.vol : s), 0), vPut = live.reduce((s, r) => (r.type === "P" ? s + r.vol : s), 0);
  const top = (key: "call" | "put") => strikes.reduce<StrikeRow | null>((best, r) => (r[key] > (best?.[key] ?? 0) ? r : best), null)?.strike ?? null;
  return {
    spot, oiCall, oiPut, oiUsd: (oiCall + oiPut) * spot, pcrOi: oiCall > 0 ? oiPut / oiCall : null, pcrVol: vCall > 0 ? vPut / vCall : null,
    expiries, strikes, gexTotal: strikes.reduce((s, r) => s + r.gex, 0), callWall: top("call"), putWall: top("put"),
  };
}

/** Chênh lệch của hợp đồng có kỳ hạn so với giao ngay, quy ra % mỗi năm. */
export function annualizedBasis(future: number, spot: number, days: number): Num {
  return spot > 0 && days > 0.5 ? (future / spot - 1) * (365 / days) * 100 : null;
}

/* ------------------------------------------------------------------ kiểm chứng tín hiệu trên quá khứ */
export type BtTrade = { t: number; type: SignalType; side: Signal["side"]; entry: number; ret5: Num; ret10: Num; ret20: Num; outcome: "target" | "stop" | "open" | null };
export type BtStat = { type: SignalType; label: string; side: Signal["side"]; n: number; win10: Num; avg5: Num; avg10: Num; avg20: Num; hitTarget: Num; hitStop: Num };
export type Backtest = { trades: BtTrade[]; stats: BtStat[]; daysTested: number; from: number };

const avg = (xs: Num[]): Num => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? mean(v) : null;
};

/**
 * Chạy lại các luật tín hiệu trên từng ngày trong quá khứ của chính coin đó, chỉ dùng dữ liệu có tới ngày ấy,
 * rồi xem giá đi tiếp ra sao sau 5/10/20 ngày và chạm mục tiêu 1 hay điểm cắt lỗ trước (trong 20 ngày).
 * Một tín hiệu chỉ được tính ở ngày đầu tiên nó xuất hiện. Không có lịch sử funding/vị thế mở từng ngày,
 * nên luật "đòn bẩy quá nóng" không kiểm chứng được và các luật khác bỏ qua điều kiện phái sinh.
 */
export function backtestSignals(symbol: string, bars: Bar[], btcClose?: number[], minBars = 120): Backtest {
  const n = bars.length, trades: BtTrade[] = [];
  let prev: SignalType | null = null;
  const start = Math.min(n, minBars);
  for (let i = start - 1; i < n; i++) {
    const cut = bars.slice(0, i + 1);
    const f = computeFeatures(symbol, cut, btcClose ? btcClose.slice(0, Math.max(0, btcClose.length - (n - 1 - i))) : undefined);
    const sig = f ? detectSignal(f, NO_DERIVS, cut) : null;
    const type = sig?.type ?? null;
    if (sig && type !== prev && i >= start) {
      const entry = bars[i][4];
      const ret = (d: number): Num => (i + d < n ? (bars[i + d][4] / entry - 1) * 100 : null);
      let outcome: BtTrade["outcome"] = null;
      if (sig.stop && sig.target1) {
        outcome = "open";
        for (let j = i + 1; j < Math.min(n, i + 21); j++) {
          // Cùng một ngày chạm cả hai thì coi là cắt lỗ trước (thận trọng).
          if (bars[j][3] <= sig.stop) { outcome = "stop"; break; }
          if (bars[j][2] >= sig.target1) { outcome = "target"; break; }
        }
      }
      trades.push({ t: bars[i][0], type: sig.type, side: sig.side, entry, ret5: ret(5), ret10: ret(10), ret20: ret(20), outcome });
    }
    prev = type;
  }
  const stats: BtStat[] = (Object.keys(SIGNAL_LABELS) as SignalType[]).map((type) => {
    const ts = trades.filter((t) => t.type === type);
    const side = ts[0]?.side ?? (type === "breakdown" || type === "overheat" ? "risk" : "buy");
    const done10 = ts.filter((t) => t.ret10 !== null);
    // Tín hiệu rủi ro "đúng" khi giá giảm sau đó.
    const wins = done10.filter((t) => (side === "risk" ? (t.ret10 as number) < 0 : (t.ret10 as number) > 0)).length;
    const closed = ts.filter((t) => t.outcome === "target" || t.outcome === "stop");
    return {
      type, label: SIGNAL_LABELS[type], side, n: ts.length, win10: done10.length ? (wins / done10.length) * 100 : null,
      avg5: avg(ts.map((t) => t.ret5)), avg10: avg(ts.map((t) => t.ret10)), avg20: avg(ts.map((t) => t.ret20)),
      hitTarget: closed.length ? (closed.filter((t) => t.outcome === "target").length / closed.length) * 100 : null,
      hitStop: closed.length ? (closed.filter((t) => t.outcome === "stop").length / closed.length) * 100 : null,
    };
  });
  return { trades, stats, daysTested: Math.max(0, n - start), from: bars[Math.min(n - 1, start)]?.[0] ?? 0 };
}

/* ------------------------------------------------------------------ chu kỳ Bitcoin */
export type CyclePoint = { t: number; close: number; ma111: Num; ma350x2: Num; ma200: Num };
export type Cycle = { price: number; ma200d: Num; mayer: Num; ma111: Num; ma350x2: Num; piGapPct: Num; ma200w: Num; vs200wPct: Num; series: CyclePoint[] };

/** Mayer Multiple (giá / MA200 ngày), Pi Cycle (MA111 so với 2 × MA350) và đường trung bình 200 tuần. */
export function cycleIndicators(daily: Bar[], weekly: Bar[]): Cycle | null {
  if (daily.length < 30) return null;
  const close = daily.map((b) => b[4]);
  const m111 = sma(close, 111), m350 = sma(close, 350), m200 = sma(close, 200);
  const series = daily.map((b, i) => ({ t: b[0], close: b[4], ma111: m111[i], ma350x2: m350[i] === null ? null : (m350[i] as number) * 2, ma200: m200[i] }));
  const lastOf = (xs: Num[]) => xs[xs.length - 1] ?? null;
  const price = close[close.length - 1], ma200d = lastOf(m200), ma111 = lastOf(m111), top = lastOf(m350);
  const ma350x2 = top === null ? null : top * 2;
  const w = sma(weekly.map((b) => b[4]), 200), ma200w = weekly.length >= 200 ? lastOf(w) : null;
  return {
    price, ma200d, mayer: ma200d ? price / ma200d : null, ma111, ma350x2,
    piGapPct: ma111 !== null && ma350x2 ? (ma111 / ma350x2 - 1) * 100 : null,
    ma200w, vs200wPct: ma200w ? (price / ma200w - 1) * 100 : null, series,
  };
}

/* ------------------------------------------------------------------ on-chain (Coin Metrics bản cộng đồng) */
export type ChainDay = { t: number; mvrv: Num; mcap: Num; supply: Num; active: Num; flowIn: Num; flowOut: Num; exSupply: Num; issUsd: Num; hash: Num };
export type ChainPoint = { t: number; price: Num; realized: Num; netflow: Num; exSupply: Num; active: Num; puell: Num; hash: Num; mvrv: Num };
export type Chain = {
  series: ChainPoint[]; last: ChainPoint | null;
  netflow7d: Num; netflow30d: Num; exSupplyChg30dPct: Num; activeChg30dPct: Num; exSharePct: Num;
};

/**
 * Suy ra từ các chỉ số miễn phí: giá thực hiện = vốn hóa / MVRV / nguồn cung; dòng tiền ròng vào sàn = nạp − rút;
 * Puell = phát hành hôm nay (USD) / trung bình 365 ngày (cần đủ 365 ngày, thiếu thì dùng số ngày đang có từ 180 trở lên).
 */
export function onchain(days: ChainDay[]): Chain {
  const iss = days.map((d) => d.issUsd);
  const series: ChainPoint[] = days.map((d, i) => {
    const price = d.mcap !== null && d.supply ? d.mcap / d.supply : null;
    const realized = d.mcap !== null && d.mvrv && d.supply ? d.mcap / d.mvrv / d.supply : null;
    const win = iss.slice(Math.max(0, i - 364), i + 1).filter((x): x is number => x !== null);
    return {
      t: d.t, price, realized, netflow: d.flowIn !== null && d.flowOut !== null ? d.flowIn - d.flowOut : null,
      exSupply: d.exSupply, active: d.active, puell: d.issUsd !== null && win.length >= 180 ? d.issUsd / mean(win) : null, hash: d.hash, mvrv: d.mvrv,
    };
  });
  const tail = (k: number) => series.slice(-k);
  const sumFlow = (k: number): Num => {
    const v = tail(k).map((p) => p.netflow).filter((x): x is number => x !== null);
    return v.length ? v.reduce((s, x) => s + x, 0) : null;
  };
  const chg = (key: "exSupply" | "active", k: number): Num => {
    const v = series.map((p) => p[key]).filter((x): x is number => x !== null);
    if (v.length <= k) return null;
    const cur = key === "active" ? mean(v.slice(-7)) : v[v.length - 1], old = key === "active" ? mean(v.slice(-k - 7, -k)) : v[v.length - 1 - k];
    return old > 0 ? (cur / old - 1) * 100 : null;
  };
  const last = series[series.length - 1] ?? null, lastDay = days[days.length - 1];
  return {
    series, last, netflow7d: sumFlow(7), netflow30d: sumFlow(30), exSupplyChg30dPct: chg("exSupply", 30), activeChg30dPct: chg("active", 30),
    exSharePct: lastDay && lastDay.exSupply !== null && lastDay.supply ? (lastDay.exSupply / lastDay.supply) * 100 : null,
  };
}
