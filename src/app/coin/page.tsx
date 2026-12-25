"use client";

import Link from "next/link";
import { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Bell, Briefcase, Star } from "lucide-react";
import clsx from "clsx";
import { Badge, Card, Chg, Empty, ErrorBox, Explain, GradePill, Loading, PageHeader, ScoreBar, StatTile, Tabs } from "@/components/ui";
import { CandleChart, type Candle, type Overlay, type PriceLine } from "@/components/charts/CandleChart";
import { DerivsPanel, LiquidationCard, hlName } from "@/components/coin/DerivsPanel";
import { sma } from "@/core/indicators";
import { overlayLive, useCoin, useLive, useSpotPrices } from "@/data/market";
import { CoinLivePrice } from "@/components/live";
import { ProTools } from "@/components/coin/ProTools";
import { fetchKlines, fetchProtocols, fetchWhales, type Interval } from "@/data/sources";
import { fmt, fmtAgo, fmtPct, fmtPrice, fmtUsd, SIDE_COLORS } from "@/lib/format";
import { useLocal } from "@/store/local";
import { ClientOnly } from "@/lib/useMounted";

const INTERVALS: { key: Interval; label: string }[] = [{ key: "1h", label: "1 giờ" }, { key: "4h", label: "4 giờ" }, { key: "1d", label: "Ngày" }, { key: "1w", label: "Tuần" }];

function Level({ label, value, price }: { label: string; value: number | null | undefined; price: number }) {
  if (value === null || value === undefined) return null;
  return (
    <div className="flex justify-between border-b border-border/60 py-1.5 text-sm last:border-0">
      <span className="text-muted">{label}</span>
      <span className="num">${fmtPrice(value)} <span className="text-xs text-muted">({fmtPct((value / price - 1) * 100, 1)})</span></span>
    </div>
  );
}

function CoinInner() {
  const params = useSearchParams();
  const base = (params.get("s") || "BTC").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  const symbol = `${base}USDT`;
  const coin = useCoin(base);
  const { tickers, premium } = useLive();
  const spotMap = useSpotPrices().data;
  const [iv, setIv] = useState<Interval>("1d");
  const kl = useQuery({ queryKey: ["klines", symbol, iv], queryFn: () => fetchKlines(symbol, iv, 499), staleTime: 60_000, refetchInterval: 120_000, enabled: !!coin.data });
  const whales = useQuery({ queryKey: ["whales"], queryFn: fetchWhales, staleTime: 10 * 60_000, retry: 0 });
  const protocols = useQuery({ queryKey: ["protocols"], queryFn: fetchProtocols, staleTime: 30 * 60_000, retry: 0 });
  const watch = useLocal((s) => s.watch);
  const toggleWatch = useLocal((s) => s.toggleWatch);

  const row = coin.data?.row;
  const signal = row?.signal ?? null;
  const intraday = iv === "1h" || iv === "4h";

  // Các mảng dưới đây phải giữ nguyên tham chiếu giữa những lần cập nhật giá, nếu không biểu đồ sẽ bị dựng lại liên tục.
  const shift = intraday ? -new Date().getTimezoneOffset() * 60 : 0; // nến trong ngày hiển thị theo giờ máy
  const liveCandle = useMemo(() => ({ stream: `${symbol.toLowerCase()}@kline_${iv}`, shift }), [symbol, iv, shift]);
  const candles = useMemo<Candle[]>(() => {
    return (kl.data ?? []).map((b) => ({ time: Math.floor(b[0] / 1000) + shift, open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] }));
  }, [kl.data, shift]);
  const overlays = useMemo<Overlay[]>(() => {
    const close = (kl.data ?? []).map((b) => b[4]);
    return [{ name: "MA20", color: "#F5C542", values: sma(close, 20) }, { name: "MA50", color: "#388BFF", values: sma(close, 50) }, { name: "MA200", color: "#D946EF", values: sma(close, 200) }];
  }, [kl.data]);
  const priceLines = useMemo<PriceLine[]>(() => {
    if (iv !== "1d" || !signal?.entry) return [];
    const out: PriceLine[] = [{ price: signal.entry, color: "#94A3B8", title: "Vào", dashed: true }];
    if (signal.stop) out.push({ price: signal.stop, color: "#FF4560", title: "Cắt lỗ", dashed: true });
    if (signal.target1) out.push({ price: signal.target1, color: "#00C878", title: "Mục tiêu 1", dashed: true });
    if (signal.target2) out.push({ price: signal.target2, color: "#00C878", title: "Mục tiêu 2", dashed: true });
    return out;
  }, [signal, iv]);

  const whaleView = useMemo(() => {
    if (!whales.data) return null;
    const name = hlName(base);
    const agg = whales.data.byCoin.find((c) => c.coin === name) ?? null;
    const positions = whales.data.whales.flatMap((w) => w.positions.filter((p) => p.coin === name).map((p) => ({ ...p, address: w.address, who: w.name }))).sort((a, b) => b.usd - a.usd).slice(0, 6);
    return { agg, positions, asOf: whales.data.asOf };
  }, [whales.data, base]);
  const protoHits = useMemo(() => {
    const n = row?.name?.toLowerCase();
    if (!n || !protocols.data) return [];
    return protocols.data.protocols.filter((p) => p.name.toLowerCase() === n || p.name.toLowerCase().startsWith(`${n} `));
  }, [protocols.data, row?.name]);

  if (coin.isError) return (<><PageHeader title={base} /><ErrorBox error={coin.error} onRetry={() => void coin.refetch()} /><p className="mt-3 text-sm text-muted">Ứng dụng phân tích các coin có hợp đồng vĩnh cửu USDT trên Binance. Thử gõ tên khác vào ô tìm phía trên, hoặc xem <Link href="/radar" className="text-brand hover:underline">bảng Radar</Link>.</p></>);
  if (!row || !coin.data) return (<><PageHeader title={base} desc="Đang tải nến ngày và số liệu phái sinh…" /><Card><Loading rows={8} /></Card></>);

  const live = tickers?.get(symbol);
  const lr = overlayLive(row, live, premium?.get(symbol), spotMap);
  const price = lr.price;
  const f = row.f, watched = watch.includes(base);
  const risk = signal?.entry && signal.stop ? (1 - signal.stop / signal.entry) * 100 : null;
  const whaleTotal = whaleView?.agg ? whaleView.agg.longUsd + whaleView.agg.shortUsd : 0;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl md:text-2xl font-bold">{base}</h1>
            {row.name && <span className="text-muted">{row.name}</span>}
            <Badge className="bg-card-2 text-muted">{row.sector}</Badge>
            {row.rank && <Badge className="bg-card-2 text-muted">Vốn hóa hạng {row.rank}</Badge>}
          </div>
          <CoinLivePrice row={lr} />
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={clsx("btn-ghost", watched && "!border-ref text-ref")} onClick={() => toggleWatch(base)}><Star size={15} fill={watched ? "currentColor" : "none"} /> {watched ? "Đang theo dõi" : "Theo dõi"}</button>
          <Link className="btn-ghost" href={`/portfolio?tab=holdings&coin=${base}`}><Briefcase size={15} /> Thêm vào danh mục</Link>
          <Link className="btn-ghost" href={`/portfolio?tab=alerts&coin=${base}`}><Bell size={15} /> Đặt cảnh báo</Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3">
        <StatTile label={<Explain term="Điểm" />} value={<GradePill score={row.rating.score} grade={row.rating.grade} />} />
        <StatTile label={<Explain term="Radar" />} value={row.radar} sub="sẵn sàng bùng nổ" />
        <StatTile label="7 ngày" value={<Chg value={f.chg7d} digits={1} />} sub={<>30 ngày <Chg value={f.chg30d} digits={1} /></>} />
        <StatTile label={<Explain term="So với BTC">So với BTC 30 ngày</Explain>} value={<Chg value={f.rs30} digits={1} />} sub={<>90 ngày <Chg value={f.rs90} digits={1} /></>} />
        <StatTile label="Vốn hóa" value={fmtUsd(row.cap)} sub={row.cap === null ? "CoinGecko chưa có" : "CoinGecko"} />
        <StatTile label="Giao dịch 24 giờ" value={fmtUsd(live?.quoteVol ?? row.vol24h)} sub="phái sinh Binance" />
        <StatTile label="Cách đỉnh lịch sử" value={row.athChg !== null ? <Chg value={row.athChg} digits={0} /> : <Chg value={f.drawdown} digits={0} />} sub={row.athChg !== null ? "CoinGecko" : `đỉnh trong ${f.days} ngày`} />
        <StatTile label={<Explain term="RSI" />} value={fmt(f.rsi, 0)} sub={`Biến động ${fmt(f.atrPct, 1)}% mỗi ngày`} />
      </div>

      <Card className="mt-3" title="Biểu đồ giá future" subtitle="Nến cuối chạy trực tiếp · MA20 vàng · MA50 xanh · MA200 tím" right={<Tabs className="!border-0" tabs={INTERVALS} value={iv} onChange={setIv} />}>
        {kl.isError ? <ErrorBox error={kl.error} onRetry={() => void kl.refetch()} /> : candles.length ? <CandleChart candles={candles} overlays={overlays} priceLines={priceLines} intraday={intraday} height={380} live={liveCandle} /> : <Loading rows={8} />}
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card title="Chấm điểm 6 tiêu chí" subtitle="Luật cố định, tính trên nến ngày" right={<GradePill score={row.rating.score} grade={row.rating.grade} />}>
          <div className="space-y-2.5">
            {row.rating.parts.map((p) => (
              <div key={p.key}>
                <div className="flex justify-between text-sm"><span>{p.label}</span><span className="num font-semibold">{fmt(p.points, 1)}<span className="text-muted font-normal">/{p.max}</span></span></div>
                <ScoreBar value={p.points} max={p.max} height={5} />
                <div className="mt-0.5 text-xs text-muted">{p.why}</div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Tín hiệu và các mốc giá" subtitle="Kế hoạch tham khảo do máy sinh ra – không phải khuyến nghị đầu tư" right={signal ? <Badge color={SIDE_COLORS[signal.side]}>{signal.label}</Badge> : <Badge className="bg-card-2 text-muted">Chưa khớp luật nào</Badge>}>
          {signal && (
            <>
              <ul className="mb-3 space-y-1 text-sm">{signal.reasons.map((r) => <li key={r} className="flex gap-2"><span style={{ color: SIDE_COLORS[signal.side] }}>•</span>{r}</li>)}</ul>
              {signal.entry && signal.stop && (
                <div className="mb-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                  <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-xs text-muted">Vào tham khảo</div><div className="num font-semibold">${fmtPrice(signal.entry)}</div></div>
                  <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-xs text-muted">Cắt lỗ</div><div className="num font-semibold t-down">${fmtPrice(signal.stop)}</div><div className="text-[11px] text-muted">rủi ro {fmt(risk, 1)}%</div></div>
                  {signal.target1 && <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-xs text-muted">Mục tiêu 1</div><div className="num font-semibold t-up">${fmtPrice(signal.target1)}</div><div className="text-[11px] text-muted">lãi gấp 2 rủi ro</div></div>}
                  {signal.target2 && <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-xs text-muted">Mục tiêu 2</div><div className="num font-semibold t-up">${fmtPrice(signal.target2)}</div><div className="text-[11px] text-muted">lãi gấp 3 rủi ro</div></div>}
                </div>
              )}
            </>
          )}
          {!signal && <p className="mb-3 text-sm text-muted">Coin này hiện không thỏa luật nào trong 5 luật (vượt nền, điều chỉnh trong xu hướng tăng, quá bán có nến hồi, gãy hỗ trợ, đòn bẩy quá nóng).</p>}
          <Level label="Đỉnh 20 ngày" value={f.hi20} price={price} />
          <Level label="MA20" value={f.ma20} price={price} />
          <Level label="MA50" value={f.ma50} price={price} />
          <Level label="MA200" value={f.ma200} price={price} />
          <Level label="Đáy 20 ngày" value={f.lo20} price={price} />
          <div className="mt-2 text-xs text-muted">Nền giá: {f.baseDays} ngày đi trong biên 20%. Xu hướng: {f.trend === "up" ? "tăng" : f.trend === "down" ? "giảm" : "đi ngang"}.</div>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <DerivsPanel row={row} oi={coin.data.oi} price={price} />
        <LiquidationCard bars={coin.data.bars} oiUsd={row.d.oiUsd} price={price} />
      </div>

      <ProTools row={lr} bars={coin.data.bars} />

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card title="Ví lớn Hyperliquid đang cầm gì" subtitle={whaleView ? `Ảnh chụp ${fmtAgo(whaleView.asOf)} · 50 ví lãi lũy kế cao nhất` : undefined}>
          {whales.isError ? <Empty text="Chưa có ảnh chụp ví lớn (GitHub tính theo lịch mỗi giờ)." /> : !whaleView ? <Loading /> : !whaleView.agg ? <Empty text={`Không ví nào trong nhóm đang có vị thế ${base} trên Hyperliquid.`} /> : (
            <>
              <div className="flex h-3 overflow-hidden rounded-full bg-card-2">
                <div style={{ width: `${(whaleView.agg.longUsd / whaleTotal) * 100}%`, background: "var(--up)" }} />
                <div style={{ width: `${(whaleView.agg.shortUsd / whaleTotal) * 100}%`, background: "var(--down)" }} />
              </div>
              <div className="mt-1.5 flex justify-between text-xs"><span className="t-up">Long {fmtUsd(whaleView.agg.longUsd)} · {whaleView.agg.longs} ví</span><span className="t-down">Short {fmtUsd(whaleView.agg.shortUsd)} · {whaleView.agg.shorts} ví</span></div>
              <div className="mt-3 space-y-1.5 text-sm">
                {whaleView.positions.map((p) => (
                  <div key={p.address} className="flex items-center justify-between gap-2 border-b border-border/60 pb-1.5 last:border-0">
                    <span className="min-w-0 truncate text-muted">{p.who ?? `${p.address.slice(0, 6)}…${p.address.slice(-4)}`}</span>
                    <span className="shrink-0 num"><span className={p.side === "long" ? "t-up" : "t-down"}>{p.side === "long" ? "Long" : "Short"}</span> {fmtUsd(p.usd)}{p.leverage ? ` · ${fmt(p.leverage, 0)}x` : ""}{p.entry ? ` · vào $${fmtPrice(p.entry)}` : ""}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card title="Doanh thu giao thức" subtitle="DefiLlama – chỉ hiện khi tìm thấy giao thức trùng tên với coin">
          {protocols.isError ? <Empty text="Chưa có ảnh chụp doanh thu giao thức." /> : !protocols.data ? <Loading /> : protoHits.length === 0 ? <Empty text={`Không thấy giao thức nào trùng tên ${row.name ?? base} trong 100 giao thức thu phí nhiều nhất.`} /> : (
            <div className="overflow-x-auto -mx-4 px-4">
              <table className="table-base">
                <thead><tr><th>Giao thức</th><th className="text-right">Phí 30 ngày</th><th className="text-right">Doanh thu 30 ngày</th><th className="text-right">Phí 1 năm</th></tr></thead>
                <tbody>{protoHits.map((p) => <tr key={p.slug}><td>{p.name}<div className="text-[11px] text-muted">{p.category}</div></td><td className="text-right num">{fmtUsd(p.fees30d)}</td><td className="text-right num">{fmtUsd(p.rev30d)}</td><td className="text-right num">{fmtUsd(p.fees1y)}</td></tr>)}</tbody>
              </table>
              {row.cap !== null && protoHits[0].fees1y ? <p className="mt-2 text-xs text-muted">Vốn hóa gấp khoảng {fmt(row.cap / protoHits.reduce((s, p) => s + (p.fees1y ?? 0), 0), 1)} lần tổng phí một năm của các giao thức trên. Ghép theo tên nên có thể không đúng với mọi coin.</p> : null}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

export default function CoinPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <ClientOnly fallback={<Loading rows={8} />}><CoinInner /></ClientOnly>
    </Suspense>
  );
}
