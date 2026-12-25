"use client";

/**
 * Ghép dữ liệu thô thành "vũ trụ" coin: mỗi coin một dòng gồm đặc trưng, phái sinh, điểm, tín hiệu.
 * Tất cả tính ngay trên máy người dùng từ nến ngày của Binance; kết quả lưu IndexedDB để lần sau mở là có ngay.
 */
import { useMemo, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { computeFeatures, type Bar, type Derivs, type Features } from "@/core/features";
import { radarScore, rate, type Rating } from "@/core/rating";
import { detectSignal, type Signal } from "@/core/signals";
import { marketHealth, type Health } from "@/core/health";
import type { Num } from "@/core/indicators";
import { idbGet, idbSet } from "./idb";
import { pool } from "./http";
import {
  fetchCgMarkets, fetchFng, fetchGlobal, fetchKlines, fetchOiHist, fetchPremium, fetchSpotPrices, fetchSymbolMeta, fetchTickers,
  type CgCoin, type OiPoint, type Premium, type SymbolMeta, type Ticker,
} from "./sources";
import { liveTick, spotRef } from "./stream";

export const UNIVERSE_SIZE = 60;
const FRESH_MS = 10 * 60_000;
const CACHE_KEY = "universe-v1";
const META_KEY = "symbols-v1";

export type CoinRow = {
  symbol: string;
  base: string;
  name: string | null;
  sector: string;
  f: Features;
  d: Derivs;
  rating: Rating;
  signal: Signal | null;
  radar: number;
  /** 30 giá đóng cửa gần nhất để vẽ đường nhỏ. */
  spark: number[];
  cap: number | null;
  rank: number | null;
  athChg: number | null;
  /** Thay đổi 24 giờ trượt và giá trị giao dịch 24 giờ (khác chg1d của nến ngày theo giờ UTC). */
  chg24h: number;
  vol24h: number;
};

export type Universe = { asOf: number; rows: CoinRow[]; avgFunding: Num; totalOi: number; failed: string[] };

/** Tên dùng để tra CoinGecko: 1000PEPE -> PEPE. */
export const cgKey = (base: string) => base.replace(/^1000000|^1000/, "");

function derivsOf(premium: Premium | undefined, oi: OiPoint[] | null): Derivs {
  const n = oi?.length ?? 0;
  const cur = n ? oi![n - 1].usd : null;
  const chg = (back: number): Num => (cur !== null && n > back && oi![n - 1 - back].usd > 0 ? (cur / oi![n - 1 - back].usd - 1) * 100 : null);
  return { funding: premium?.funding ?? null, oiUsd: cur, oiChg1d: chg(1), oiChg7d: chg(7) };
}

/** Nến ngày hôm nay chưa đóng: lấy giá hiện tại và giá trị giao dịch 24 giờ gần nhất để so được với các ngày đã đủ. */
function patchLiveBar(bars: Bar[], t: Ticker | undefined): Bar[] {
  if (!t || !bars.length) return bars;
  const b = bars[bars.length - 1];
  const scale = b[6] > 0 ? t.quoteVol / b[6] : 1;
  bars[bars.length - 1] = [b[0], b[1], Math.max(b[2], t.price), Math.min(b[3], t.price), t.price, b[5] * scale, t.quoteVol];
  return bars;
}

export type CoinDetail = { row: CoinRow; bars: Bar[]; oi: OiPoint[] | null };

/** Tính một coin từ đầu (dùng cho cả lượt tải vũ trụ lẫn trang coin nằm ngoài vũ trụ). */
export async function buildCoin(symbol: string, ctx: { ticker?: Ticker; premium?: Premium; meta?: SymbolMeta; cg?: CgCoin; btcClose?: number[] }): Promise<CoinDetail | null> {
  const [rawBars, oi] = await Promise.all([fetchKlines(symbol, "1d", 499), fetchOiHist(symbol, 30).catch(() => null)]);
  const bars = patchLiveBar(rawBars, ctx.ticker);
  const f = computeFeatures(symbol, bars, ctx.btcClose);
  if (!f) return null;
  const d = derivsOf(ctx.premium, oi);
  return {
    bars, oi,
    row: {
      symbol, base: f.base, name: ctx.cg?.name ?? null, sector: ctx.meta?.sector ?? "Khác", f, d,
      rating: rate(f, d), signal: detectSignal(f, d, bars), radar: radarScore(f), spark: bars.slice(-30).map((b) => b[4]),
      cap: ctx.cg?.cap ?? null, rank: ctx.cg?.rank ?? null, athChg: ctx.cg?.athChg ?? null,
      chg24h: ctx.ticker?.chgPct ?? f.chg1d ?? 0, vol24h: ctx.ticker?.quoteVol ?? f.quoteVol,
    },
  };
}

/** Danh sách hợp đồng crypto của Binance (1,2 MB) – chỉ tải lại mỗi ngày một lần. */
export async function loadMeta(): Promise<Record<string, SymbolMeta>> {
  const hit = await idbGet<{ at: number; meta: Record<string, SymbolMeta> }>(META_KEY);
  if (hit && Date.now() - hit.at < 24 * 3600_000 && Object.keys(hit.meta).length > 50) return hit.meta;
  try {
    const meta = await fetchSymbolMeta();
    await idbSet(META_KEY, { at: Date.now(), meta });
    return meta;
  } catch (e) {
    if (hit) return hit.meta;
    throw e;
  }
}

/* ------------------------------------------------------------------ tiến độ tải (để hiện "đang tải 23/60") */
let progress = { done: 0, total: 0 };
const progressListeners = new Set<() => void>();
const setProgress = (done: number, total: number) => {
  progress = { done, total };
  progressListeners.forEach((l) => l());
};
const subscribeProgress = (cb: () => void) => {
  progressListeners.add(cb);
  return () => void progressListeners.delete(cb);
};
const ZERO = { done: 0, total: 0 };
export const useLoadProgress = () => useSyncExternalStore(subscribeProgress, () => progress, () => ZERO);

export async function buildUniverse(): Promise<Universe> {
  setProgress(0, UNIVERSE_SIZE);
  const [meta, tickers, premium, cg] = await Promise.all([loadMeta(), fetchTickers(), fetchPremium(), fetchCgMarkets().catch(() => new Map<string, CgCoin>())]);
  const ranked = [...tickers.values()].filter((t) => meta[t.symbol] && t.quoteVol > 0).sort((a, b) => b.quoteVol - a.quoteVol);
  const symbols = ranked.slice(0, UNIVERSE_SIZE).map((t) => t.symbol);
  for (const must of ["ETHUSDT", "BTCUSDT"]) if (!symbols.includes(must) && tickers.has(must)) symbols.unshift(must);
  // BTC trước để có mốc so sánh sức mạnh tương đối cho các coin còn lại.
  const btc = await buildCoin("BTCUSDT", { ticker: tickers.get("BTCUSDT"), premium: premium.get("BTCUSDT"), meta: meta.BTCUSDT, cg: cg.get("BTC") });
  const btcClose = btc?.bars.map((b) => b[4]);
  const rest = symbols.filter((s) => s !== "BTCUSDT");
  setProgress(1, symbols.length);
  const built = await pool(rest, 6, (s) => buildCoin(s, { ticker: tickers.get(s), premium: premium.get(s), meta: meta[s], cg: cg.get(cgKey(s.replace(/USDT$/, ""))), btcClose }), (done) => setProgress(done + 1, symbols.length));
  const rows: CoinRow[] = [];
  const failed: string[] = [];
  if (btc) rows.push(btc.row);
  built.forEach((b, i) => (b ? rows.push(b.row) : failed.push(rest[i].replace(/USDT$/, ""))));
  if (rows.length < 5) throw new Error("Binance không trả đủ dữ liệu nến – thử lại sau ít phút");
  let wSum = 0, w = 0, totalOi = 0;
  for (const r of rows) {
    if (r.d.oiUsd) totalOi += r.d.oiUsd;
    if (r.d.funding !== null && r.d.oiUsd) {
      wSum += r.d.funding * r.d.oiUsd;
      w += r.d.oiUsd;
    }
  }
  return { asOf: Date.now(), rows, avgFunding: w > 0 ? wSum / w : null, totalOi, failed };
}

/* ------------------------------------------------------------------ hook */
/** Vũ trụ coin: hiện ngay bản lưu lần trước (nếu có) trong lúc tải bản mới. */
export function useUniverse() {
  const cached = useQuery({ queryKey: ["universe-cache"], queryFn: async () => (await idbGet<Universe>(CACHE_KEY)) ?? null, staleTime: Infinity, gcTime: Infinity });
  const live = useQuery({
    queryKey: ["universe"],
    queryFn: async () => {
      const hit = await idbGet<Universe>(CACHE_KEY);
      if (hit && Date.now() - hit.asOf < FRESH_MS) return hit;
      const u = await buildUniverse();
      await idbSet(CACHE_KEY, u);
      return u;
    },
    staleTime: FRESH_MS,
    refetchInterval: 15 * 60_000,
    retry: 1,
  });
  const data = live.data ?? cached.data ?? undefined;
  return { data, isLoading: !data && (live.isLoading || cached.isLoading), isFetching: live.isFetching, error: live.error, stale: !!data && !live.data, refetch: live.refetch };
}

/** Giá và funding trực tiếp (30 giây một lần khi ứng dụng đang mở). */
export function useLive() {
  const tickers = useQuery({ queryKey: ["tickers"], queryFn: fetchTickers, refetchInterval: 30_000, staleTime: 20_000 });
  const premium = useQuery({ queryKey: ["premium"], queryFn: fetchPremium, refetchInterval: 60_000, staleTime: 40_000 });
  return { tickers: tickers.data, premium: premium.data };
}

/** Giá giao ngay của mọi cặp USDT trên Binance – nền cho luồng trực tiếp và để biết coin nào có giao ngay. */
export const useSpotPrices = () => useQuery({ queryKey: ["spot-prices"], queryFn: fetchSpotPrices, staleTime: 60_000, refetchInterval: 120_000, retry: 1 });

/**
 * price: giá hợp đồng future. spot: giá giao ngay quy về cùng đơn vị với hợp đồng (hợp đồng 1000PEPE thì đã nhân 1.000).
 * spotSrc: "binance" = giá giao ngay Binance; "index" = giá chỉ số nhiều sàn (coin không có giao ngay trên Binance).
 * basis: future đắt hơn (+) hay rẻ hơn (−) giao ngay bao nhiêu phần trăm.
 */
export type LiveRow = CoinRow & { price: number; spot: number | null; spotSymbol: string | null; spotMult: number; spotSrc: "binance" | "index" | null; basis: number | null; index: number | null };

/** Phủ giá mới nhất (luồng trực tiếp nếu có, không thì số liệu gọi định kỳ) lên một dòng coin. */
export function overlayLive(r: CoinRow, t: Ticker | undefined, p: Premium | undefined, spotMap: Map<string, number> | undefined): LiveRow {
  const lf = liveTick("fut", r.symbol);
  const price = lf?.c ?? t?.price ?? r.f.price;
  const sr = spotMap ? spotRef(r.symbol, (s) => spotMap.has(s)) : null;
  const index = p?.index ?? null;
  let raw = sr ? liveTick("spot", sr.symbol)?.c ?? spotMap?.get(sr.symbol) ?? null : null;
  // Cặp giao ngay đã ngừng giao dịch (giá đứng yên) hoặc trùng mã với một coin khác sẽ lệch xa giá chỉ số gộp nhiều sàn:
  // lệch quá 5% thì không tin giá giao ngay Binance nữa, dùng giá chỉ số.
  if (raw !== null && sr && index !== null && index > 0 && Math.abs((raw * sr.mult) / index - 1) > 0.05) raw = null;
  const spot = raw !== null && sr ? raw * sr.mult : index;
  return {
    ...r, price,
    chg24h: lf && lf.o > 0 ? (lf.c / lf.o - 1) * 100 : t?.chgPct ?? r.chg24h,
    vol24h: lf?.q ?? t?.quoteVol ?? r.vol24h,
    d: p && p.funding !== null ? { ...r.d, funding: p.funding } : r.d,
    spot, spotSymbol: raw !== null && sr ? sr.symbol : null, spotMult: sr?.mult ?? 1, spotSrc: raw !== null ? "binance" : index !== null ? "index" : null,
    basis: spot ? (price / spot - 1) * 100 : null, index,
  };
}

/** Các dòng của vũ trụ với giá, % 24 giờ, funding và giá giao ngay mới nhất phủ lên trên. Giá nhảy từng giây: dùng các ô Live* trong components/live. */
export function useRows(): { rows: LiveRow[]; universe: Universe | undefined; state: ReturnType<typeof useUniverse> } {
  const state = useUniverse();
  const { tickers, premium } = useLive();
  const spot = useSpotPrices().data;
  const rows = useMemo<LiveRow[]>(() => {
    if (!state.data) return [];
    return state.data.rows.map((r) => overlayLive(r, tickers?.get(r.symbol), premium?.get(r.symbol), spot));
  }, [state.data, tickers, premium, spot]);
  return { rows, universe: state.data, state };
}
export const useGlobal = () => useQuery({ queryKey: ["global"], queryFn: fetchGlobal, staleTime: 5 * 60_000, refetchInterval: 10 * 60_000 });
export const useFng = () => useQuery({ queryKey: ["fng"], queryFn: () => fetchFng(30), staleTime: 30 * 60_000 });

export function useHealth(u: Universe | undefined, fng: Num): Health | null {
  return useMemo(() => {
    if (!u || !u.rows.length) return null;
    const feats = u.rows.map((r) => r.f);
    return marketHealth(feats, feats.find((f) => f.symbol === "BTCUSDT"), { fng, avgFunding: u.avgFunding });
  }, [u, fng]);
}

/** Mọi hợp đồng crypto của Binance (để tìm coin nằm ngoài nhóm được chấm điểm). */
export const useSymbols = () => useQuery({ queryKey: ["symbols"], queryFn: async () => Object.keys(await loadMeta()).map((s) => s.replace(/USDT$/, "")).sort(), staleTime: Infinity });

/** Một coin bất kỳ: lấy từ vũ trụ nếu có, không thì tính riêng. */
export function useCoin(base: string) {
  const symbol = `${base}USDT`;
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["coin", symbol],
    enabled: !!base,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<CoinDetail> => {
      // Dùng lại số liệu đã tải cho các màn hình khác thay vì tải lần nữa.
      const [meta, tickers, premium, cg] = await Promise.all([
        loadMeta(),
        qc.fetchQuery({ queryKey: ["tickers"], queryFn: fetchTickers, staleTime: 20_000 }),
        qc.fetchQuery({ queryKey: ["premium"], queryFn: fetchPremium, staleTime: 40_000 }),
        qc.fetchQuery({ queryKey: ["cg-markets"], queryFn: fetchCgMarkets, staleTime: 10 * 60_000 }).catch(() => new Map<string, CgCoin>()),
      ]);
      if (!tickers.has(symbol) || !meta[symbol]) throw new Error(`Binance không có hợp đồng crypto ${symbol}`);
      const btcClose = symbol === "BTCUSDT" ? undefined : (await qc.fetchQuery({ queryKey: ["klines", "BTCUSDT", "1d"], queryFn: () => fetchKlines("BTCUSDT", "1d", 499), staleTime: 5 * 60_000 })).map((b) => b[4]);
      const built = await buildCoin(symbol, { ticker: tickers.get(symbol), premium: premium.get(symbol), meta: meta[symbol], cg: cg.get(cgKey(base)), btcClose });
      if (!built) throw new Error(`${base} mới niêm yết, chưa đủ 15 ngày dữ liệu để phân tích`);
      return built;
    },
  });
}
