/**
 * Các nguồn dữ liệu công khai (không cần khóa). Mọi hàm đều gọi thẳng từ trình duyệt của người dùng.
 * Danh sách nguồn và điều kiện sử dụng: xem trang "Nguồn dữ liệu" trong ứng dụng và docs/nguon-du-lieu.md.
 */
import type { Bar } from "@/core/features";
import { getJson, num, postJson } from "./http";
import { DATA_URL } from "@/lib/config";

const FAPI = "https://fapi.binance.com";

/* ------------------------------------------------------------------ Binance phái sinh (USDT vĩnh cửu) */
export type SymbolMeta = { sector: string; onboard: number };

const SECTOR_VI: Record<string, string> = {
  DeFi: "DeFi", "Layer-1": "Layer-1", "Layer-2": "Layer-2", AI: "AI", Meme: "Meme", PoW: "PoW", Gaming: "Game", Infrastructure: "Hạ tầng",
  NFT: "NFT", Metaverse: "Metaverse", Payment: "Thanh toán", Storage: "Lưu trữ", RWA: "RWA", Index: "Chỉ số",
};
const STABLE_BASES = new Set(["USDC", "FDUSD", "TUSD", "USDP", "DAI", "BUSD", "USDE", "USD1", "PYUSD", "EUR", "EURI"]);

/** Danh sách hợp đồng crypto đang giao dịch (bỏ cổ phiếu, hàng hóa, stablecoin) kèm nhãn ngành của Binance. */
export async function fetchSymbolMeta(): Promise<Record<string, SymbolMeta>> {
  type Sym = { symbol: string; status: string; contractType: string; underlyingType: string; underlyingSubType?: string[]; quoteAsset: string; baseAsset: string; onboardDate: number };
  const j = await getJson<{ symbols: Sym[] }>("Binance", `${FAPI}/fapi/v1/exchangeInfo`, undefined, 30_000);
  const out: Record<string, SymbolMeta> = {};
  for (const s of j.symbols) {
    if (s.status !== "TRADING" || s.contractType !== "PERPETUAL" || s.underlyingType !== "COIN" || s.quoteAsset !== "USDT" || STABLE_BASES.has(s.baseAsset)) continue;
    const tag = (s.underlyingSubType ?? []).find((t) => SECTOR_VI[t]);
    out[s.symbol] = { sector: tag ? SECTOR_VI[tag] : "Khác", onboard: s.onboardDate };
  }
  return out;
}

export type Ticker = { symbol: string; price: number; chgPct: number; quoteVol: number; high: number; low: number };

export async function fetchTickers(): Promise<Map<string, Ticker>> {
  type T = { symbol: string; lastPrice: string; priceChangePercent: string; quoteVolume: string; highPrice: string; lowPrice: string };
  const j = await getJson<T[]>("Binance", `${FAPI}/fapi/v1/ticker/24hr`);
  return new Map(j.map((t) => [t.symbol, { symbol: t.symbol, price: +t.lastPrice, chgPct: +t.priceChangePercent, quoteVol: +t.quoteVolume, high: +t.highPrice, low: +t.lowPrice }]));
}

/** index: giá chỉ số – trung bình giá giao ngay trên nhiều sàn, Binance dùng để tính funding. */
export type Premium = { funding: number | null; mark: number | null; index: number | null; nextFunding: number | null };

export async function fetchPremium(): Promise<Map<string, Premium>> {
  type P = { symbol: string; markPrice: string; indexPrice: string; lastFundingRate: string; nextFundingTime: number };
  const j = await getJson<P[]>("Binance", `${FAPI}/fapi/v1/premiumIndex`);
  return new Map(j.map((p) => [p.symbol, { funding: num(p.lastFundingRate), mark: num(p.markPrice), index: num(p.indexPrice) || null, nextFunding: p.nextFundingTime || null }]));
}

/* ------------------------------------------------------------------ Binance giao ngay */
const SAPI = "https://api.binance.com";

/** Giá giao ngay mới nhất của mọi cặp USDT (một lượt gọi, khoảng 160 KB) – cũng cho biết coin nào có giao ngay trên Binance. */
export async function fetchSpotPrices(): Promise<Map<string, number>> {
  const j = await getJson<{ symbol: string; price: string }[]>("Binance giao ngay", `${SAPI}/api/v3/ticker/price`);
  const out = new Map<string, number>();
  for (const t of j) if (t.symbol.endsWith("USDT") && +t.price > 0) out.set(t.symbol, +t.price);
  return out;
}

/** Nến kèm khối lượng mua chủ động (taker buy) để tính CVD. market: future hay giao ngay. */
export type FlowBar = { t: number; close: number; quote: number; takerBuyQuote: number };

export async function fetchFlowKlines(symbol: string, market: "fut" | "spot", interval: "15m" | "1h" | "4h" = "1h", limit = 168): Promise<FlowBar[]> {
  const url = market === "fut" ? `${FAPI}/fapi/v1/klines` : `${SAPI}/api/v3/klines`;
  const j = await getJson<(string | number)[][]>(market === "fut" ? "Binance" : "Binance giao ngay", `${url}?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`);
  return j.map((k) => ({ t: Number(k[0]), close: +k[4], quote: +k[7], takerBuyQuote: +k[10] }));
}

/** Nến giao ngay (dùng cho các chỉ báo chu kỳ dài hạn của Bitcoin). */
export async function fetchSpotKlines(symbol: string, interval: "1d" | "1w", limit = 1000, endTime?: number): Promise<Bar[]> {
  const j = await getJson<(string | number)[][]>("Binance giao ngay", `${SAPI}/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}${endTime ? `&endTime=${endTime}` : ""}`);
  return j.map((k) => [Number(k[0]), +k[1], +k[2], +k[3], +k[4], +k[5], +k[7]] as Bar);
}

export type DepthLevel = [price: number, qty: number];
export type Depth = { bids: DepthLevel[]; asks: DepthLevel[]; market: "fut" | "spot" };

/** Sổ lệnh: giao ngay trả tới 5.000 mức mỗi bên (phủ rộng hơn), future tối đa 1.000 mức. */
export async function fetchDepth(symbol: string, market: "fut" | "spot"): Promise<Depth> {
  const url = market === "fut" ? `${FAPI}/fapi/v1/depth?symbol=${encodeURIComponent(symbol)}&limit=1000` : `${SAPI}/api/v3/depth?symbol=${encodeURIComponent(symbol)}&limit=5000`;
  const j = await getJson<{ bids: [string, string][]; asks: [string, string][] }>(market === "fut" ? "Binance" : "Binance giao ngay", url);
  const conv = (rows: [string, string][]): DepthLevel[] => rows.map((r) => [+r[0], +r[1]]);
  return { bids: conv(j.bids), asks: conv(j.asks), market };
}

export type BigTrade = { id: number; t: number; price: number; usd: number; buy: boolean };

/** 1.000 lệnh khớp gần nhất của hợp đồng future (đã gộp theo lệnh chủ động). m = true nghĩa là bên bán chủ động. */
export async function fetchAggTrades(symbol: string): Promise<BigTrade[]> {
  type A = { a: number; p: string; q: string; T: number; m: boolean };
  const j = await getJson<A[]>("Binance", `${FAPI}/fapi/v1/aggTrades?symbol=${encodeURIComponent(symbol)}&limit=1000`);
  return j.map((a) => ({ id: a.a, t: a.T, price: +a.p, usd: +a.p * +a.q, buy: !a.m }));
}

export type Interval = "1h" | "4h" | "1d" | "1w";

export async function fetchKlines(symbol: string, interval: Interval = "1d", limit = 499): Promise<Bar[]> {
  const j = await getJson<(string | number)[][]>("Binance", `${FAPI}/fapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`);
  return j.map((k) => [Number(k[0]), +k[1], +k[2], +k[3], +k[4], +k[5], +k[7]] as Bar);
}

export type OiPoint = { t: number; usd: number };

/** Vị thế mở theo ngày (Binance chỉ giữ 30 ngày gần nhất). */
export async function fetchOiHist(symbol: string, limit = 30): Promise<OiPoint[]> {
  type O = { sumOpenInterestValue: string; timestamp: number };
  const j = await getJson<O[]>("Binance", `${FAPI}/futures/data/openInterestHist?symbol=${encodeURIComponent(symbol)}&period=1d&limit=${limit}`);
  return j.map((o) => ({ t: o.timestamp, usd: +o.sumOpenInterestValue }));
}

export type RatioPoint = { t: number; ratio: number; long: number | null };

/** global: tỷ lệ tài khoản long/short; top: vị thế của nhóm tài khoản lớn; taker: khối lượng mua chủ động / bán chủ động. */
export async function fetchRatio(symbol: string, kind: "global" | "top" | "taker", limit = 30): Promise<RatioPoint[]> {
  const path = kind === "global" ? "globalLongShortAccountRatio" : kind === "top" ? "topLongShortPositionRatio" : "takerlongshortRatio";
  type R = { longShortRatio?: string; buySellRatio?: string; longAccount?: string; timestamp: number };
  const j = await getJson<R[]>("Binance", `${FAPI}/futures/data/${path}?symbol=${encodeURIComponent(symbol)}&period=1d&limit=${limit}`);
  return j.map((r) => ({ t: r.timestamp, ratio: +(r.longShortRatio ?? r.buySellRatio ?? NaN), long: num(r.longAccount) }));
}

export async function fetchFundingHist(symbol: string, limit = 90): Promise<{ t: number; rate: number }[]> {
  type F = { fundingTime: number; fundingRate: string };
  const j = await getJson<F[]>("Binance", `${FAPI}/fapi/v1/fundingRate?symbol=${encodeURIComponent(symbol)}&limit=${limit}`);
  return j.map((f) => ({ t: f.fundingTime, rate: +f.fundingRate }));
}

/* ------------------------------------------------------------------ Sàn khác (để so sánh funding và vị thế mở) */
export type VenueRow = { funding: number | null; oiUsd: number | null };

/** Bybit: toàn bộ hợp đồng tuyến tính trong một lượt gọi. Khóa: BTCUSDT. */
export async function fetchBybit(): Promise<Map<string, VenueRow>> {
  type B = { symbol: string; fundingRate: string; openInterestValue: string };
  const j = await getJson<{ result: { list: B[] } }>("Bybit", "https://api.bybit.com/v5/market/tickers?category=linear");
  return new Map(j.result.list.map((b) => [b.symbol, { funding: num(b.fundingRate), oiUsd: num(b.openInterestValue) }]));
}

/** OKX: vị thế mở của mọi hợp đồng vĩnh cửu. Khóa: BTC (lấy hợp đồng ký quỹ USDT). */
export async function fetchOkxOi(): Promise<Map<string, number>> {
  type O = { instId: string; oiUsd: string };
  const j = await getJson<{ data: O[] }>("OKX", "https://www.okx.com/api/v5/public/open-interest?instType=SWAP");
  const out = new Map<string, number>();
  for (const o of j.data) if (o.instId.endsWith("-USDT-SWAP")) out.set(o.instId.split("-")[0], +o.oiUsd);
  return out;
}

export async function fetchOkxFunding(base: string): Promise<number | null> {
  const j = await getJson<{ data: { fundingRate: string }[] }>("OKX", `https://www.okx.com/api/v5/public/funding-rate?instId=${encodeURIComponent(base)}-USDT-SWAP`);
  return num(j.data?.[0]?.fundingRate);
}

/** Hyperliquid: funding trả theo giờ -> quy về kỳ 8 giờ để so với các sàn khác. Khóa: BTC. */
export async function fetchHyperliquid(): Promise<Map<string, VenueRow & { volUsd: number | null }>> {
  type Ctx = { funding: string; openInterest: string; markPx: string; dayNtlVlm: string };
  const j = await postJson<[{ universe: { name: string }[] }, Ctx[]]>("Hyperliquid", "https://api.hyperliquid.xyz/info", { type: "metaAndAssetCtxs" });
  const out = new Map<string, VenueRow & { volUsd: number | null }>();
  j[0].universe.forEach((u, i) => {
    const c = j[1][i];
    if (!c) return;
    const f = num(c.funding), oi = num(c.openInterest), px = num(c.markPx);
    out.set(u.name, { funding: f === null ? null : f * 8, oiUsd: oi !== null && px !== null ? oi * px : null, volUsd: num(c.dayNtlVlm) });
  });
  return out;
}

/** Chỉ số biến động kỳ vọng 30 ngày của Bitcoin (DVOL, Deribit). */
export async function fetchDvol(): Promise<number | null> {
  const j = await getJson<{ result: { index_price: number } }>("Deribit", "https://www.deribit.com/api/v2/public/get_index_price?index_name=btcdvol_usdc");
  return num(j.result?.index_price);
}

/* ------------------------------------------------------------------ Toàn thị trường, tâm lý, chu kỳ */
export type GlobalMarket = { capUsd: number; volUsd: number; btcDom: number; ethDom: number; capChg24h: number | null };

export async function fetchGlobal(): Promise<GlobalMarket> {
  type G = { data: { total_market_cap: { usd: number }; total_volume: { usd: number }; market_cap_percentage: Record<string, number>; market_cap_change_percentage_24h_usd?: number } };
  const d = (await getJson<G>("CoinGecko", "https://api.coingecko.com/api/v3/global")).data;
  return { capUsd: d.total_market_cap.usd, volUsd: d.total_volume.usd, btcDom: d.market_cap_percentage.btc, ethDom: d.market_cap_percentage.eth, capChg24h: num(d.market_cap_change_percentage_24h_usd) };
}

export type CgCoin = { symbol: string; name: string; cap: number | null; rank: number | null; athChg: number | null };

/** 250 coin vốn hóa lớn nhất: dùng để lấy tên, vốn hóa và khoảng cách tới đỉnh lịch sử. Khóa: BTC. */
export async function fetchCgMarkets(): Promise<Map<string, CgCoin>> {
  type C = { symbol: string; name: string; market_cap: number | null; market_cap_rank: number | null; ath_change_percentage: number | null };
  const j = await getJson<C[]>("CoinGecko", "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&per_page=250&page=1");
  const out = new Map<string, CgCoin>();
  for (const c of j) {
    const key = c.symbol.toUpperCase();
    if (!out.has(key)) out.set(key, { symbol: key, name: c.name, cap: c.market_cap, rank: c.market_cap_rank, athChg: c.ath_change_percentage });
  }
  return out;
}

export type FngPoint = { t: number; value: number; label: string };
const FNG_VI: Record<string, string> = { "Extreme Fear": "Sợ hãi cực độ", Fear: "Sợ hãi", Neutral: "Trung tính", Greed: "Tham lam", "Extreme Greed": "Tham lam cực độ" };

export async function fetchFng(limit = 30): Promise<FngPoint[]> {
  type F = { data: { value: string; value_classification: string; timestamp: string }[] };
  const j = await getJson<F>("alternative.me", `https://api.alternative.me/fng/?limit=${limit}`);
  return j.data.map((d) => ({ t: +d.timestamp * 1000, value: +d.value, label: FNG_VI[d.value_classification] ?? d.value_classification }));
}

/** MVRV của Bitcoin theo ngày từ 2020 (Coin Metrics, bản cộng đồng). */
export async function fetchMvrv(): Promise<{ t: number; v: number }[]> {
  type M = { data: { time: string; CapMVRVCur?: string }[] };
  const j = await getJson<M>("Coin Metrics", "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=CapMVRVCur&frequency=1d&page_size=10000&start_time=2020-01-01", undefined, 30_000);
  return j.data.filter((d) => d.CapMVRVCur).map((d) => ({ t: Date.parse(d.time), v: +(d.CapMVRVCur as string) }));
}

export type Pool = { name: string; network: string; priceUsd: number | null; chg24h: number | null; vol24h: number | null; liquidity: number | null; address: string };

/** Các pool DEX đang được chú ý (GeckoTerminal). */
export async function fetchTrendingPools(): Promise<Pool[]> {
  type P = { attributes: { name: string; address: string; base_token_price_usd: string; reserve_in_usd: string; price_change_percentage: { h24: string }; volume_usd: { h24: string } }; relationships: { network: { data: { id: string } } } };
  const j = await getJson<{ data: P[] }>("GeckoTerminal", "https://api.geckoterminal.com/api/v2/networks/trending_pools?page=1");
  return j.data.map((p) => ({ name: p.attributes.name, network: p.relationships.network.data.id, priceUsd: num(p.attributes.base_token_price_usd), chg24h: num(p.attributes.price_change_percentage?.h24), vol24h: num(p.attributes.volume_usd?.h24), liquidity: num(p.attributes.reserve_in_usd), address: p.attributes.address }));
}

/* ------------------------------------------------------------------ Ảnh chụp do GitHub tính sẵn theo lịch (phần quá nặng cho điện thoại) */
export type WhalePosition = { coin: string; side: "long" | "short"; usd: number; entry: number | null; leverage: number | null; pnl: number | null; liq: number | null };
/** accountUsd: vốn cả tài khoản kể cả ví con (cùng phạm vi với pnlMonth, pnlAll); perpUsd: riêng tiền trong tài khoản phái sinh của ví chính (ảnh chụp cũ chưa có). */
export type Whale = { address: string; name: string | null; accountUsd: number; perpUsd?: number; pnlMonth: number | null; pnlAll: number | null; positions: WhalePosition[] };
export type WhaleSnapshot = {
  asOf: number;
  /** Số tài khoản trong bảng xếp hạng và tiêu chí chọn. */
  scanned: number;
  rule: string;
  whales: Whale[];
  /** Tổng hợp theo coin: giá trị long, short và số ví mỗi phía. */
  byCoin: { coin: string; longUsd: number; shortUsd: number; longs: number; shorts: number }[];
  /** Thay đổi vị thế đáng kể giữa các lần chụp, mới nhất trước (giữ 7 ngày). Ảnh chụp cũ chưa có trường này. */
  changes?: WhaleChange[];
};
/** kind: mở mới, đóng hết, tăng thêm, giảm bớt, đảo chiều. usd là giá trị vị thế sau thay đổi, movedUsd là phần đã thay đổi. */
export type WhaleChange = { t: number; since: number; address: string; name: string | null; coin: string; kind: "open" | "close" | "add" | "cut" | "flip"; side: "long" | "short"; usd: number; movedUsd: number };
export type ProtocolRow = { name: string; slug: string; category: string | null; chains: string[]; fees24h: number | null; fees30d: number | null; fees1y: number | null; rev24h: number | null; rev30d: number | null; rev1y: number | null; chg30d: number | null };
/** Phí và doanh thu gộp theo dự án mẹ (ví dụ Uniswap = V2 + V3 + V4) hoặc theo chuỗi – dùng để định giá so với vốn hóa token. */
export type ProtocolGroup = { key: string; name: string; kind: "chain" | "protocol"; category: string | null; fees30d: number; rev30d: number; parts: number };
export type ProtocolSnapshot = { asOf: number; protocols: ProtocolRow[]; groups?: ProtocolGroup[] };
export type StableSnapshot = { asOf: number; series: [t: number, usd: number][] };

const snapshot = <T>(name: string) => getJson<T>("Ảnh chụp dữ liệu", `${DATA_URL}/${name}.json`);
export const fetchWhales = () => snapshot<WhaleSnapshot>("whales");
export const fetchProtocols = () => snapshot<ProtocolSnapshot>("protocols");
export const fetchStable = () => snapshot<StableSnapshot>("stablecoins");

/** Vị thế của một trader nhỏ; size có dấu (dương = long) để ứng dụng tự so với lần đọc sau. */
export type TraderPosition = WhalePosition & { size: number };
/**
 * Một trader trong nhóm vốn nhỏ lãi đều. since: lúc vào nhóm; sinceUsd: lãi lỗ từ lúc đó (không tính nạp rút);
 * ddMonth: mức sụt giảm lớn nhất 30 ngày (0–1, ước tính); lev: tổng giá trị vị thế chia cho tài khoản.
 * roiMonth, pnlMonth, pnlAll lấy từ bảng xếp hạng (tính cả coin giao ngay); perpMonth, perpAll là lãi lỗ riêng phần phái sinh.
 */
export type SmallTrader = {
  address: string; name: string | null; since: number; joinAccountUsd: number; accountUsd: number;
  roiMonth: number | null; pnlMonth: number | null; pnlWeek: number | null; pnlAll: number | null; volMonth: number | null;
  perpMonth: number | null; perpAll: number | null;
  ddMonth: number | null; bornAt: number | null; lev: number; upnl: number; sinceUsd: number; offBoard?: boolean; positions: TraderPosition[];
};
export type TraderSnapshot = {
  asOf: number;
  /** Số tài khoản trong bảng xếp hạng, số ứng viên qua vòng lọc thô, và tiêu chí chọn. */
  scanned: number; pool: number; rule: string;
  traders: SmallTrader[];
  byCoin: WhaleSnapshot["byCoin"];
  /** Thay đổi vị thế giữa các lần chụp (giữ 3 ngày). */
  changes: WhaleChange[];
  /** Người đã rời nhóm (giữ 60 ngày) – để kết quả chung không tự đẹp lên nhờ bỏ người thua. */
  left: { address: string; name: string | null; since: number; leftAt: number; joinAccountUsd: number; sinceUsd: number }[];
  /** Kết quả từ lúc theo dõi của mọi người từng vào nhóm, kể cả đã rời. */
  track: { members: number; up: number; down: number; sumUsd: number; medianPct: number | null; since: number };
};
export const fetchTraders = () => snapshot<TraderSnapshot>("traders");
