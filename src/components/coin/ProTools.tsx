"use client";

/**
 * Công cụ nâng cao cho một coin – những thứ các nền tảng trả phí thường khóa ở gói đắt, dựng lại từ dữ liệu công khai của Binance:
 * sổ lệnh (độ sâu, tường lệnh), CVD giao ngay so với future, lệnh lớn trực tiếp, và kiểm chứng tín hiệu trên quá khứ.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Card, Chg, Empty, ErrorBox, Explain, Loading, Tabs } from "@/components/ui";
import { EChart, dateVi, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { backtestSignals, bigTradeThreshold, cvdRead, cvdSeries, depthSummary, volumeProfile, type BtStat } from "@/core/pro";
import type { Bar } from "@/core/features";
import type { LiveRow } from "@/data/market";
import { fetchAggTrades, fetchDepth, fetchFlowKlines, fetchKlines, type BigTrade, type Depth, type Interval } from "@/data/sources";
import { useStream, type StreamMessage } from "@/data/stream";
import { fmt, fmtPct, fmtPrice, fmtUsd } from "@/lib/format";
import { useUI } from "@/store/ui";

type Tab = "depth" | "cvd" | "profile" | "tape" | "backtest";
const TABS: { key: Tab; label: string }[] = [{ key: "depth", label: "Sổ lệnh" }, { key: "cvd", label: "CVD" }, { key: "profile", label: "Vùng giá" }, { key: "tape", label: "Lệnh lớn" }, { key: "backtest", label: "Kiểm chứng tín hiệu" }];
const clock = (t: number) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function ProTools({ row, bars }: { row: LiveRow; bars: Bar[] }) {
  const [tab, setTab] = useState<Tab>("depth");
  return (
    <Card className="mt-3" title="Công cụ nâng cao" subtitle="Dựng lại từ dữ liệu công khai của Binance – các nền tảng khác thường bán ở gói trả phí" right={<Tabs className="!border-0" tabs={TABS} value={tab} onChange={setTab} />}>
      {tab === "depth" && <DepthTab row={row} />}
      {tab === "cvd" && <CvdTab row={row} />}
      {tab === "profile" && <ProfileTab row={row} />}
      {tab === "tape" && <TapeTab row={row} />}
      {tab === "backtest" && <BacktestTab row={row} bars={bars} />}
    </Card>
  );
}

/* ------------------------------------------------------------------ sổ lệnh */
/** Sổ lệnh giao ngay của coin có hợp đồng "1000…": đổi về cùng đơn vị giá với hợp đồng. */
function scale(d: Depth, mult: number): Depth {
  if (mult === 1) return d;
  const conv = (rows: Depth["bids"]) => rows.map(([p, q]) => [p * mult, q / mult] as [number, number]);
  return { ...d, bids: conv(d.bids), asks: conv(d.asks) };
}

function DepthTab({ row }: { row: LiveRow }) {
  const hasSpot = !!row.spotSymbol;
  const [market, setMarket] = useState<"spot" | "fut">(hasSpot ? "spot" : "fut");
  const q = useQuery({
    queryKey: ["depth", row.symbol, market],
    queryFn: async () => (market === "spot" && row.spotSymbol ? scale(await fetchDepth(row.spotSymbol, "spot"), row.spotMult) : fetchDepth(row.symbol, "fut")),
    refetchInterval: 15_000, staleTime: 10_000, retry: 1,
  });
  const s = useMemo(() => (q.data ? depthSummary(q.data.bids, q.data.asks) : null), [q.data]);
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  if (!s) return <Loading rows={6} />;
  const max = Math.max(...s.bands.filter((b) => b.covered).flatMap((b) => [b.bidUsd, b.askUsd]), 1);
  const lean = s.imbalance === null ? null : Math.abs(s.imbalance) < 0.1 ? "cân bằng" : s.imbalance > 0 ? "nghiêng về bên mua" : "nghiêng về bên bán";
  const bids = s.walls.filter((w) => w.side === "bid"), asks = s.walls.filter((w) => w.side === "ask");
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {hasSpot && <Tabs className="!border-0" tabs={[{ key: "spot", label: "Giao ngay" }, { key: "fut", label: "Future" }]} value={market} onChange={setMarket} />}
        <span className="text-muted">Giá giữa <span className="num text-text">${fmtPrice(s.mid)}</span></span>
        <span className="text-muted">Chênh mua–bán <span className="num text-text">{fmtPct(s.spreadPct, 3, false)}</span></span>
        {lean && s.imbalance !== null && <span className="text-muted">Trong ±{fmt(s.imbalancePct, 2)}%: <span className={clsx("font-semibold", Math.abs(s.imbalance) < 0.1 ? "text-text" : s.imbalance > 0 ? "text-up" : "text-down")}>{lean}</span> ({fmtPct(s.imbalance * 100, 0)})</span>}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted"><Explain term="Sổ lệnh">Lệnh đang chờ theo khoảng cách tới giá</Explain></div>
          {s.bands.map((b) => (
            <div key={b.pct} className="grid grid-cols-[3.2rem_1fr_1fr] items-center gap-2 border-b border-border/60 py-1.5 text-sm last:border-0">
              <span className="num text-muted">±{fmt(b.pct, 2)}%</span>
              {b.covered ? (
                <>
                  <div className="flex items-center justify-end gap-2"><span className="num whitespace-nowrap text-up">{fmtUsd(b.bidUsd)}</span><span className="h-2 rounded-sm bg-up/70" style={{ width: `${Math.max(2, (b.bidUsd / max) * 60)}%` }} /></div>
                  <div className="flex items-center gap-2"><span className="h-2 rounded-sm bg-down/70" style={{ width: `${Math.max(2, (b.askUsd / max) * 60)}%` }} /><span className="num whitespace-nowrap text-down">{fmtUsd(b.askUsd)}</span></div>
                </>
              ) : <span className="col-span-2 text-xs text-muted">ngoài phạm vi sàn trả về</span>}
            </div>
          ))}
          <p className="mt-2 text-xs text-muted">Bên trái là lệnh chờ mua, bên phải là lệnh chờ bán. Sàn trả về các mức giá trong khoảng ±{fmt(s.coverPct, 2)}% quanh giá hiện tại; cập nhật 15 giây một lần.</p>
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Các bức tường lệnh lớn nhất (gom theo nấc 0,1%)</div>
          {[{ label: "Tường bán (cản phía trên)", rows: asks, cls: "text-down" }, { label: "Tường mua (đỡ phía dưới)", rows: bids, cls: "text-up" }].map((g) => (
            <div key={g.label} className="mb-2">
              <div className="text-xs text-muted">{g.label}</div>
              {g.rows.length === 0 && <div className="py-1 text-sm text-muted">–</div>}
              {g.rows.map((w) => (
                <div key={w.price} className="flex justify-between border-b border-border/60 py-1.5 text-sm last:border-0">
                  <span className="num">${fmtPrice(w.price)} <span className="text-xs text-muted">({fmtPct(w.distPct, 2)})</span></span>
                  <span className={clsx("num font-semibold", g.cls)}>{fmtUsd(w.usd)}</span>
                </div>
              ))}
            </div>
          ))}
          <p className="text-xs text-muted">Lệnh chờ có thể bị rút bất cứ lúc nào, nên tường lệnh chỉ là gợi ý về vùng giá đáng chú ý, không phải cam kết.</p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ CVD */
type Win = "1h" | "4h" | "15m";
const WINS: { key: Win; label: string }[] = [{ key: "15m", label: "2 ngày" }, { key: "1h", label: "7 ngày" }, { key: "4h", label: "30 ngày" }];
const WIN_LIMIT: Record<Win, number> = { "15m": 192, "1h": 168, "4h": 180 };

function CvdTab({ row }: { row: LiveRow }) {
  const theme = useUI((s) => s.theme);
  const [win, setWin] = useState<Win>("1h");
  const opts = { staleTime: 60_000, refetchInterval: 120_000, retry: 1 } as const;
  const fut = useQuery({ queryKey: ["flow", row.symbol, "fut", win], queryFn: () => fetchFlowKlines(row.symbol, "fut", win, WIN_LIMIT[win]), ...opts });
  const spot = useQuery({ queryKey: ["flow", row.spotSymbol, "spot", win], queryFn: () => fetchFlowKlines(row.spotSymbol as string, "spot", win, WIN_LIMIT[win]), ...opts, enabled: !!row.spotSymbol });
  const view = useMemo(() => {
    if (!fut.data?.length) return null;
    const f = cvdSeries(fut.data), s = spot.data?.length ? cvdSeries(spot.data) : null;
    return { f, s, read: cvdRead(f, s) };
  }, [fut.data, spot.data]);
  const option = useMemo<EChartsOption | null>(() => {
    if (!view) return null;
    const line = (name: string, data: [number, number][], color: string) => ({ name, type: "line" as const, showSymbol: false, data, lineStyle: { color, width: 1.8 }, itemStyle: { color } });
    return {
      ...timeChart(theme, (v) => fmtUsd(v), { legend: true }),
      series: [
        line("CVD future", view.f.map((p) => [p.t, p.cvd]), "#9D8CFF"),
        ...(view.s ? [line("CVD giao ngay", view.s.map((p) => [p.t, p.cvd]), "#F5C542")] : []),
      ],
    };
  }, [view, theme]);
  if (fut.isError) return <ErrorBox error={fut.error} onRetry={() => void fut.refetch()} />;
  if (!view || !option) return <Loading rows={6} />;
  const r = view.read;
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Tabs className="!border-0" tabs={WINS} value={win} onChange={setWin} />
        {r && <span className="text-muted">Giá <Chg value={r.priceChg} digits={1} /> · future <span className={clsx("num font-semibold", r.fut >= 0 ? "text-up" : "text-down")}>{r.fut >= 0 ? "+" : "−"}{fmtUsd(Math.abs(r.fut))}</span>{r.spot !== null && <> · giao ngay <span className={clsx("num font-semibold", r.spot >= 0 ? "text-up" : "text-down")}>{r.spot >= 0 ? "+" : "−"}{fmtUsd(Math.abs(r.spot))}</span></>}</span>}
      </div>
      <EChart option={option} height={260} />
      {r && <p className={clsx("mt-2 text-sm", r.tone === "up" ? "text-up" : r.tone === "down" ? "text-down" : "text-muted")}>{r.text}</p>}
      <p className="mt-1 text-xs text-muted"><Explain term="CVD">CVD</Explain> tính từ khối lượng mua chủ động trong từng nến của Binance, cộng dồn từ đầu khoảng đang xem.{!row.spotSymbol && " Coin này không có giao ngay trên Binance nên chỉ có CVD future."}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ vùng giá theo khối lượng */
type PWin = "7" | "21" | "90";
const PWINS: { key: PWin; label: string }[] = [{ key: "7", label: "7 ngày" }, { key: "21", label: "21 ngày" }, { key: "90", label: "90 ngày" }];
const PWIN_REQ: Record<PWin, [interval: Interval, limit: number]> = { "7": ["1h", 168], "21": ["1h", 504], "90": ["4h", 540] };

function ProfileTab({ row }: { row: LiveRow }) {
  const [win, setWin] = useState<PWin>("21");
  const [iv, limit] = PWIN_REQ[win];
  const q = useQuery({ queryKey: ["klines", row.symbol, iv, limit], queryFn: () => fetchKlines(row.symbol, iv, limit), staleTime: 5 * 60_000, retry: 1 });
  const vp = useMemo(() => (q.data ? volumeProfile(q.data) : null), [q.data]);
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isLoading) return <Loading rows={6} />;
  if (!vp) return <Empty text="Chưa đủ dữ liệu nến để dựng vùng giá." />;
  const max = Math.max(...vp.rows.map((r) => r.usd)), price = row.price;
  const where = price > vp.vah ? "trên vùng giá trị – bên mua đang chấp nhận giá cao hơn; vùng giá trị phía dưới là hỗ trợ gần nhất" : price < vp.val ? "dưới vùng giá trị – bên bán đang thắng; vùng giá trị phía trên là kháng cự gần nhất" : "trong vùng giá trị – giá đang ở nơi phần lớn giao dịch đã diễn ra, dễ đi ngang quanh POC";
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Tabs className="!border-0" tabs={PWINS} value={win} onChange={setWin} />
        <span className="text-muted"><Explain term="POC">POC</Explain> <span className="num font-semibold text-text">${fmtPrice(vp.poc)}</span> <span className="text-xs">({fmtPct((vp.poc / price - 1) * 100, 1)})</span></span>
        <span className="text-muted">Vùng giá trị <span className="num text-text">${fmtPrice(vp.val)} – ${fmtPrice(vp.vah)}</span></span>
      </div>
      <div>
        {[...vp.rows].reverse().map((r) => {
          const here = price >= r.lo && price < r.hi, poc = r.mid === vp.poc;
          return (
            <div key={r.lo} className="grid grid-cols-[5.5rem_1fr_4.5rem] items-center gap-2 text-xs leading-[15px]">
              <span className={clsx("num text-right", here ? "font-semibold text-text" : "text-muted")}>{fmtPrice(r.mid)}</span>
              <div className="h-2.5"><div className="h-full rounded-sm" style={{ width: `${Math.max(0.5, (r.usd / max) * 100)}%`, background: poc ? "#F5C542" : r.inValue ? "#388BFF" : "var(--border)", outline: here ? "1.5px solid var(--text)" : undefined }} /></div>
              <span className="num text-muted">{here ? "◀ giá" : poc ? "POC" : ""}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-sm">Giá hiện tại <span className="num font-semibold">${fmtPrice(price)}</span> đang ở {where}.</p>
      <p className="mt-1 text-xs text-muted">Dựng từ nến {iv} của hợp đồng future Binance (tổng {fmtUsd(vp.total)} từ {dateVi(vp.from)}): giá trị giao dịch mỗi nến được rải đều trên khoảng cao–thấp của nến đó. Thanh vàng là POC, thanh xanh là vùng chứa 70% giá trị giao dịch.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ lệnh lớn trực tiếp */function TapeTab({ row }: { row: LiveRow }) {
  const min = bigTradeThreshold(row.vol24h);
  const seed = useQuery({ queryKey: ["agg", row.symbol], queryFn: () => fetchAggTrades(row.symbol), staleTime: 30_000, retry: 1 });
  const [live, setLive] = useState<BigTrade[]>([]);
  useStream("fut", [`${row.symbol.toLowerCase()}@aggTrade`], (m: StreamMessage) => {
    const price = Number(m.p), usd = price * Number(m.q);
    if (!(usd >= min)) return;
    const t: BigTrade = { id: Number(m.a), t: Number(m.T), price, usd, buy: m.m === false };
    setLive((prev) => (prev.some((x) => x.id === t.id) ? prev : [t, ...prev].slice(0, 80)));
  });
  const trades = useMemo(() => {
    const seen = new Set(live.map((t) => t.id));
    const old = (seed.data ?? []).filter((t) => t.usd >= min && !seen.has(t.id)).sort((a, b) => b.t - a.t);
    return [...live, ...old].slice(0, 80);
  }, [live, seed.data, min]);
  const buy = trades.filter((t) => t.buy), sell = trades.filter((t) => !t.buy);
  const sum = (xs: BigTrade[]) => xs.reduce((s, t) => s + t.usd, 0);
  const total = sum(buy) + sum(sell);
  return (
    <div>
      <p className="mb-2 text-sm text-muted">Các lệnh khớp từ <span className="num text-text">{fmtUsd(min)}</span> trở lên trên hợp đồng future – đang nghe trực tiếp, lệnh mới hiện lên đầu.</p>
      {total > 0 && (
        <div className="mb-3">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-card-2"><div className="bg-up" style={{ width: `${(sum(buy) / total) * 100}%` }} /><div className="flex-1 bg-down" /></div>
          <div className="mt-1 flex justify-between text-xs"><span className="text-up">Mua chủ động {fmtUsd(sum(buy))} · {buy.length} lệnh</span><span className="text-down">Bán chủ động {fmtUsd(sum(sell))} · {sell.length} lệnh</span></div>
        </div>
      )}
      {seed.isLoading && !trades.length ? <Loading rows={5} /> : trades.length === 0 ? <Empty text="Chưa có lệnh nào đạt ngưỡng trong 1.000 lệnh khớp gần nhất. Cứ để mở, lệnh lớn sẽ hiện ngay khi xuất hiện." /> : (
        <div className="max-h-80 overflow-y-auto">
          {trades.slice(0, 40).map((t) => (
            <div key={t.id} className="grid grid-cols-[5.5rem_1fr_auto_auto] items-center gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
              <span className="num text-xs text-muted">{clock(t.t)}</span>
              <span className={clsx("font-semibold", t.buy ? "text-up" : "text-down")}>{t.buy ? "Mua chủ động" : "Bán chủ động"}</span>
              <span className="num text-muted">${fmtPrice(t.price)}</span>
              <span className="num font-semibold">{fmtUsd(t.usd)}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-muted">Mua chủ động là người mua chấp nhận khớp ngay giá chào bán. Một lệnh lớn có thể là mở vị thế mới hoặc đóng vị thế cũ – bảng này không phân biệt được.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ kiểm chứng tín hiệu */
function BacktestTab({ row, bars }: { row: LiveRow; bars: Bar[] }) {
  const btc = useQuery({ queryKey: ["klines", "BTCUSDT", "1d"], queryFn: () => fetchKlines("BTCUSDT", "1d", 499), staleTime: 5 * 60_000, enabled: row.symbol !== "BTCUSDT" });
  const bt = useMemo(() => {
    if (row.symbol !== "BTCUSDT" && !btc.data && !btc.isError) return null;
    return backtestSignals(row.symbol, bars, btc.data?.map((b) => b[4]));
  }, [row.symbol, bars, btc.data, btc.isError]);
  if (!bt) return <Loading rows={5} />;
  if (bt.daysTested < 30) return <Empty text={`${row.base} mới có ${bars.length} ngày dữ liệu – chưa đủ để kiểm chứng (cần trên 150 ngày).`} />;
  const shown = bt.stats.filter((s) => s.type !== "overheat");
  const pct = (v: number | null, d = 1) => (v === null ? <span className="text-muted">–</span> : <Chg value={v} digits={d} />);
  const good = (s: BtStat) => (s.win10 === null || s.n < 3 ? "text-muted" : s.win10 >= 55 ? "text-up" : s.win10 < 45 ? "text-down" : "text-text");
  const recent = [...bt.trades].reverse().slice(0, 8);
  return (
    <div>
      <p className="mb-2 text-sm text-muted">Chạy lại các luật tín hiệu của ứng dụng trên từng ngày trong {bt.daysTested} ngày qua của {row.base} (từ {dateVi(bt.from)}), mỗi ngày chỉ dùng dữ liệu có tới ngày đó, rồi xem giá đi tiếp ra sao.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted">
            <th className="py-1.5 pr-2 font-semibold">Tín hiệu</th><th className="px-2 text-right font-semibold">Số lần</th><th className="px-2 text-right font-semibold">Đúng hướng sau 10 ngày</th>
            <th className="px-2 text-right font-semibold">TB 5 ngày</th><th className="px-2 text-right font-semibold">TB 10 ngày</th><th className="px-2 text-right font-semibold">TB 20 ngày</th><th className="pl-2 text-right font-semibold">Chạm mục tiêu trước cắt lỗ</th>
          </tr></thead>
          <tbody>
            {shown.map((s) => (
              <tr key={s.type} className="border-t border-border/60">
                <td className="py-2 pr-2"><span className="font-semibold">{s.label}</span> <span className="text-xs text-muted">{s.side === "risk" ? "cảnh báo giảm" : s.side === "watch" ? "theo dõi" : "mua"}</span></td>
                <td className="num px-2 text-right">{s.n}</td>
                <td className={clsx("num px-2 text-right font-semibold", good(s))}>{s.win10 === null ? "–" : `${fmt(s.win10, 0)}%`}</td>
                <td className="num px-2 text-right">{pct(s.avg5)}</td><td className="num px-2 text-right">{pct(s.avg10)}</td><td className="num px-2 text-right">{pct(s.avg20)}</td>
                <td className="num pl-2 text-right">{s.hitTarget === null ? <span className="text-muted">–</span> : `${fmt(s.hitTarget, 0)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {recent.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Các lần gần nhất</div>
          {recent.map((t) => (
            <div key={`${t.t}${t.type}`} className="grid grid-cols-[5.2rem_1fr_auto_auto] items-center gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
              <span className="num text-xs text-muted">{dateVi(t.t)}</span>
              <span>{bt.stats.find((s) => s.type === t.type)?.label} <span className="num text-xs text-muted">tại ${fmtPrice(t.entry)}</span></span>
              <span className="text-xs text-muted">{t.outcome === "target" ? "chạm mục tiêu 1" : t.outcome === "stop" ? "chạm cắt lỗ" : t.outcome === "open" ? "chưa chạm mức nào" : ""}</span>
              <span className="num w-16 text-right">{t.ret10 === null ? <span className="text-xs text-muted">chưa đủ 10 ngày</span> : <Chg value={t.ret10} digits={1} />}</span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-xs text-muted">“Đúng hướng” nghĩa là giá tăng sau tín hiệu mua, hoặc giảm sau cảnh báo giảm. Số lần dưới 10 thì chưa nói lên điều gì. Không có lịch sử funding từng ngày nên luật “đòn bẩy quá nóng” không kiểm chứng được. Kết quả quá khứ không bảo đảm tương lai.</p>
    </div>
  );
}
