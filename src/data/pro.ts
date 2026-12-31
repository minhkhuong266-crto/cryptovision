/**
 * Nguồn dữ liệu cho các công cụ nâng cao – tất cả đều công khai, không cần khóa, gọi thẳng từ trình duyệt:
 * Deribit (quyền chọn, hợp đồng kỳ hạn), Coinbase và Upbit (giá khu vực), Coin Metrics bản cộng đồng (on-chain),
 * Hyperliquid (hồ sơ một ví).
 */
import { parseDeribitExpiry, parseDeribitOption, type ChainDay, type OptionRow } from "@/core/pro";
import { getJson, num, postJson } from "./http";

const DERIBIT = "https://www.deribit.com/api/v2/public";
export type OptCurrency = "BTC" | "ETH";

/** Toàn bộ bảng quyền chọn của một đồng trên Deribit (khoảng 0,4–0,5 MB) kèm giá chỉ số hiện tại. */
export async function fetchOptions(currency: OptCurrency): Promise<{ rows: OptionRow[]; spot: number; asOf: number }> {
  type R = { instrument_name: string; open_interest: number | null; mark_iv: number | null; volume: number | null };
  const [book, idx] = await Promise.all([
    getJson<{ result: R[] }>("Deribit", `${DERIBIT}/get_book_summary_by_currency?currency=${currency}&kind=option`, undefined, 30_000),
    getJson<{ result: { index_price: number } }>("Deribit", `${DERIBIT}/get_index_price?index_name=${currency.toLowerCase()}_usd`),
  ]);
  const rows: OptionRow[] = [];
  for (const r of book.result) {
    const p = parseDeribitOption(r.instrument_name);
    if (p) rows.push({ ...p, oi: r.open_interest ?? 0, iv: r.mark_iv && r.mark_iv > 0 ? r.mark_iv : null, vol: r.volume ?? 0 });
  }
  return { rows, spot: idx.result.index_price, asOf: Date.now() };
}

export type TermPoint = { name: string; expiry: number; price: number; oiUsd: number | null };

/** Các hợp đồng future có ngày đáo hạn trên Deribit (bỏ hợp đồng vĩnh cửu) và giá chỉ số – để vẽ đường cong kỳ hạn. */
export async function fetchTerm(currency: OptCurrency): Promise<{ points: TermPoint[]; spot: number }> {
  type R = { instrument_name: string; mark_price: number | null; open_interest: number | null };
  const [book, idx] = await Promise.all([
    getJson<{ result: R[] }>("Deribit", `${DERIBIT}/get_book_summary_by_currency?currency=${currency}&kind=future`),
    getJson<{ result: { index_price: number } }>("Deribit", `${DERIBIT}/get_index_price?index_name=${currency.toLowerCase()}_usd`),
  ]);
  const points: TermPoint[] = [];
  for (const r of book.result) {
    const expiry = parseDeribitExpiry(r.instrument_name.split("-")[1] ?? "");
    if (expiry !== null && r.mark_price && r.mark_price > 0) points.push({ name: r.instrument_name, expiry, price: r.mark_price, oiUsd: r.open_interest });
  }
  return { points: points.sort((a, b) => a.expiry - b.expiry), spot: idx.result.index_price };
}

export type RegionalPrices = { coinbaseBtc: number | null; coinbaseEth: number | null; upbitBtcKrw: number | null; upbitEthKrw: number | null; upbitUsdtKrw: number | null; usdKrw: number | null; fxDate: string | null };

/**
 * Giá Bitcoin/Ethereum trên Coinbase (USD) và Upbit (KRW) để so với Binance, kèm tỷ giá USD/KRW tham chiếu
 * (Frankfurter – tỷ giá ngân hàng trung ương, cập nhật mỗi ngày làm việc). Nguồn nào lỗi thì để trống nguồn đó.
 */
export async function fetchRegional(): Promise<RegionalPrices> {
  const cb = (pair: string) => getJson<{ price: string }>("Coinbase", `https://api.exchange.coinbase.com/products/${pair}/ticker`).then((j) => num(j.price)).catch(() => null);
  const up = getJson<{ market: string; trade_price: number }[]>("Upbit", "https://api.upbit.com/v1/ticker?markets=KRW-BTC,KRW-ETH,KRW-USDT").catch(() => null);
  const fx = getJson<{ date: string; rates: { KRW?: number } }>("Frankfurter", "https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW").catch(() => null);
  const [coinbaseBtc, coinbaseEth, u, f] = await Promise.all([cb("BTC-USD"), cb("ETH-USD"), up, fx]);
  const pick = (m: string) => u?.find((x) => x.market === m)?.trade_price ?? null;
  if (coinbaseBtc === null && !u) throw new Error("Không gọi được Coinbase lẫn Upbit");
  return { coinbaseBtc, coinbaseEth, upbitBtcKrw: pick("KRW-BTC"), upbitEthKrw: pick("KRW-ETH"), upbitUsdtKrw: pick("KRW-USDT"), usdKrw: f?.rates.KRW ?? null, fxDate: f?.date ?? null };
}

const CM = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics";
const CHAIN_METRICS = ["CapMVRVCur", "CapMrktCurUSD", "SplyCur", "AdrActCnt", "FlowInExUSD", "FlowOutExUSD", "SplyExNtv", "IssTotUSD"];

/** Chuỗi ngày các chỉ số on-chain miễn phí của Coin Metrics (số liệu trễ khoảng một ngày). HashRate chỉ có ý nghĩa với Bitcoin. */
export async function fetchChain(asset: "btc" | "eth", days = 760): Promise<ChainDay[]> {
  const metrics = asset === "btc" ? [...CHAIN_METRICS, "HashRate"] : CHAIN_METRICS;
  const j = await getJson<{ data: Record<string, string>[] }>("Coin Metrics", `${CM}?assets=${asset}&metrics=${metrics.join(",")}&frequency=1d&page_size=${days}&paging_from=end`, undefined, 40_000);
  return j.data.map((d) => ({
    t: Date.parse(d.time), mvrv: num(d.CapMVRVCur), mcap: num(d.CapMrktCurUSD), supply: num(d.SplyCur), active: num(d.AdrActCnt),
    flowIn: num(d.FlowInExUSD), flowOut: num(d.FlowOutExUSD), exSupply: num(d.SplyExNtv), issUsd: num(d.IssTotUSD), hash: num(d.HashRate),
  })).sort((a, b) => a.t - b.t);
}

/* ------------------------------------------------------------------ hồ sơ một ví Hyperliquid */
const HL = "https://api.hyperliquid.xyz/info";
export const isAddress = (s: string) => /^0x[0-9a-fA-F]{40}$/.test(s.trim());

export type WalletPosition = { coin: string; side: "long" | "short"; usd: number; entry: number | null; pnl: number | null; leverage: number | null; liq: number | null };
export type WalletFill = { t: number; coin: string; dir: string; price: number; usd: number; closedPnl: number };
/** accountUsd: giá trị cả tài khoản của đúng địa chỉ này (phái sinh, giao ngay, HYPE đang khóa); perpUsd: riêng phần phái sinh; subCount: số ví con, không tính vào các số trên. */
export type WalletProfile = {
  address: string; accountUsd: number | null; perpUsd: number | null; subCount: number; notionalUsd: number; positions: WalletPosition[];
  equity: [t: number, usd: number][]; pnlSeries: [t: number, usd: number][]; pnlMonth: number | null; pnlAll: number | null; volMonth: number | null;
  fills: WalletFill[]; fillCount: number; fillSpanDays: number | null; realized: number; winRate: number | null; topCoins: { coin: string; usd: number; pnl: number }[];
};

/** Vị thế phái sinh đang mở của một ví ở dạng gọn (mã coin -> số lượng có dấu và giá trị) – một lượt hỏi nhẹ, dùng để so với lần đọc trước. */
export async function fetchPerpPositions(address: string): Promise<{ accountUsd: number; positions: Record<string, { size: number; usd: number }> }> {
  type St = { marginSummary?: { accountValue?: string }; assetPositions?: { position: { coin: string; szi: string; positionValue?: string } }[] };
  const st = await postJson<St>("Hyperliquid", HL, { type: "clearinghouseState", user: address.trim().toLowerCase() });
  const positions: Record<string, { size: number; usd: number }> = {};
  for (const { position: p } of st.assetPositions ?? []) {
    const size = Number(p.szi), usd = Math.abs(num(p.positionValue) ?? 0);
    if (Number.isFinite(size) && size !== 0 && usd > 0) positions[p.coin] = { size, usd };
  }
  return { accountUsd: num(st.marginSummary?.accountValue) ?? 0, positions };
}

/** Vị thế đang mở, lịch sử tài sản và các lệnh khớp gần nhất (tối đa 2.000) của một địa chỉ – mọi thứ đều công khai trên chuỗi Hyperliquid. */
export async function fetchWallet(address: string): Promise<WalletProfile> {
  const user = address.trim().toLowerCase();
  type St = { marginSummary?: { accountValue?: string; totalNtlPos?: string }; assetPositions?: { position: { coin: string; szi: string; entryPx?: string; positionValue?: string; unrealizedPnl?: string; leverage?: { value?: number }; liquidationPx?: string | null } }[] };
  type Pf = [string, { accountValueHistory: [number, string][]; pnlHistory: [number, string][]; vlm: string }][];
  type Fill = { coin: string; px: string; sz: string; time: number; dir: string; closedPnl: string };
  const [st, pf, fl, subs] = await Promise.all([
    postJson<St>("Hyperliquid", HL, { type: "clearinghouseState", user }),
    postJson<Pf>("Hyperliquid", HL, { type: "portfolio", user }).catch(() => [] as Pf),
    postJson<Fill[]>("Hyperliquid", HL, { type: "userFills", user, aggregateByTime: true }).catch(() => [] as Fill[]),
    postJson<unknown[] | null>("Hyperliquid", HL, { type: "subAccounts", user }).catch(() => null),
  ]);
  const positions: WalletPosition[] = (st.assetPositions ?? []).map(({ position: p }) => {
    const sz = Number(p.szi);
    return { coin: p.coin, side: sz >= 0 ? "long" as const : "short" as const, usd: Math.abs(num(p.positionValue) ?? 0), entry: num(p.entryPx), pnl: num(p.unrealizedPnl), leverage: p.leverage?.value ?? null, liq: num(p.liquidationPx) };
  }).filter((p) => p.usd > 0).sort((a, b) => b.usd - a.usd);
  const win = (k: string) => pf.find((x) => x[0] === k)?.[1];
  const series = (h: [number, string][] | undefined): [number, number][] => (h ?? []).map(([t, v]) => [t, Number(v)] as [number, number]).filter((x) => Number.isFinite(x[1]));
  const lastOf = (h: [number, string][] | undefined) => (h && h.length ? Number(h[h.length - 1][1]) : null);
  // Giá trị tài khoản lấy của CẢ tài khoản: nhiều ví để tiền ký quỹ ở phần giao ngay nên phần phái sinh chỉ là một mẩu. Lãi lỗ thì lấy riêng phần phái sinh.
  const whole = win("allTime") ?? win("perpAllTime"), perpUsd = num(st.marginSummary?.accountValue);
  const accountUsd = lastOf(win("day")?.accountValueHistory) ?? lastOf(whole?.accountValueHistory) ?? perpUsd;
  const all = win("perpAllTime") ?? win("allTime"), month = win("perpMonth") ?? win("month");
  // Bỏ lệnh giao ngay (mã dạng "@142") – hồ sơ này chỉ nói về tài khoản phái sinh.
  const fills: WalletFill[] = fl.filter((f) => !f.coin.startsWith("@")).map((f) => ({ t: f.time, coin: f.coin, dir: f.dir, price: Number(f.px), usd: Number(f.px) * Number(f.sz), closedPnl: Number(f.closedPnl) || 0 })).sort((a, b) => b.t - a.t);
  const closed = fills.filter((f) => f.closedPnl !== 0);
  const by = new Map<string, { coin: string; usd: number; pnl: number }>();
  for (const f of fills) {
    const c = by.get(f.coin) ?? { coin: f.coin, usd: 0, pnl: 0 };
    c.usd += f.usd;
    c.pnl += f.closedPnl;
    by.set(f.coin, c);
  }
  return {
    address: user, accountUsd, perpUsd, subCount: Array.isArray(subs) ? subs.length : 0, notionalUsd: num(st.marginSummary?.totalNtlPos) ?? 0, positions,
    equity: series(whole?.accountValueHistory), pnlSeries: series(all?.pnlHistory), pnlMonth: lastOf(month?.pnlHistory), pnlAll: lastOf(all?.pnlHistory), volMonth: month ? num(month.vlm) : null,
    fills: fills.slice(0, 25), fillCount: fills.length, fillSpanDays: fills.length > 1 ? (fills[0].t - fills[fills.length - 1].t) / 86_400_000 : null,
    realized: closed.reduce((s, f) => s + f.closedPnl, 0), winRate: closed.length ? (closed.filter((f) => f.closedPnl > 0).length / closed.length) * 100 : null,
    topCoins: [...by.values()].sort((a, b) => b.usd - a.usd).slice(0, 6),
  };
}
