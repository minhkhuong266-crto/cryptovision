"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Badge, Card, Chg, CoinLink, Empty, ErrorBox, Explain, GradePill, Loading, PageHeader, ScoreBar, SignalBadge, StatTile } from "@/components/ui";
import { Gauge, Sparkline } from "@/components/charts/Gauge";
import { EChart, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { useFng, useGlobal, useHealth, useLoadProgress, useRows, type LiveRow } from "@/data/market";
import { LiveBasis, LiveChg, LivePrice, LiveSpot } from "@/components/live";
import { fetchDvol, fetchMvrv, fetchStable } from "@/data/sources";
import { bulletin, cyclePhase } from "@/core/health";
import { changeClass, fmt, fmtAgo, fmtFunding, fmtPct, fmtPrice, fmtUsd, fundingApr, scoreColor } from "@/lib/format";
import { useUI } from "@/store/ui";

const SIDE_ORDER = { buy: 0, watch: 1, risk: 2 } as const;
const PHASE_COLORS = { bottom: "var(--blue)", recovery: "var(--up)", growth: "var(--ref)", euphoria: "var(--down)" } as const;

function fngColor(v: number) {
  return v < 25 ? "var(--down)" : v < 45 ? "#FF8C42" : v <= 55 ? "var(--ref)" : v <= 75 ? "#7FDDB0" : "var(--up)";
}

function CoinLine({ r, right }: { r: LiveRow; right: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 py-2 border-b border-border/60 last:border-0 text-sm">
      <div className="min-w-0 flex-1">
        <CoinLink base={r.base} />
        <div className="text-xs text-muted num whitespace-nowrap">${fmtPrice(r.price)} · <Chg value={r.chg24h} /></div>
      </div>
      <span className="hidden sm:block lg:hidden 2xl:block"><Sparkline data={r.spark} width={64} height={24} /></span>
      <div className="shrink-0 text-right">{right}</div>
    </div>
  );
}

export default function OverviewPage() {
  const { rows, universe, state } = useRows();
  const progress = useLoadProgress();
  const theme = useUI((s) => s.theme);
  const global = useGlobal();
  const fng = useFng();
  const mvrv = useQuery({ queryKey: ["mvrv"], queryFn: fetchMvrv, staleTime: 6 * 3600_000 });
  const dvol = useQuery({ queryKey: ["dvol"], queryFn: fetchDvol, staleTime: 5 * 60_000 });
  const stable = useQuery({ queryKey: ["stable"], queryFn: fetchStable, staleTime: 30 * 60_000, retry: 0 });

  const fngNow = fng.data?.[0] ?? null;
  const health = useHealth(universe, fngNow?.value ?? null);
  const mvrvNow = mvrv.data?.length ? mvrv.data[mvrv.data.length - 1] : null;
  const phase = mvrvNow ? cyclePhase(mvrvNow.v) : null;
  const btc = rows.find((r) => r.symbol === "BTCUSDT"), eth = rows.find((r) => r.symbol === "ETHUSDT");

  const lines = useMemo(() => {
    if (!health || !universe) return [];
    const btcRow = rows.find((r) => r.symbol === "BTCUSDT");
    const leaders = [...universe.rows].filter((r) => r.symbol !== "BTCUSDT" && r.f.rs30 !== null && r.f.rs30 > 0).sort((a, b) => (b.f.rs30 as number) - (a.f.rs30 as number)).slice(0, 5).map((r) => r.base);
    return bulletin(health, universe.rows.find((r) => r.symbol === "BTCUSDT")?.f, { fng: fngNow?.value ?? null, avgFunding: universe.avgFunding, mvrv: mvrvNow?.v ?? null, leaders, btcPrice: btcRow?.price, btcChg24h: btcRow?.chg24h });
  }, [health, universe, rows, fngNow, mvrvNow]);

  const signals = useMemo(() => rows.filter((r) => r.signal).sort((a, b) => SIDE_ORDER[a.signal!.side] - SIDE_ORDER[b.signal!.side] || b.rating.score - a.rating.score), [rows]);
  const top = useMemo(() => [...rows].sort((a, b) => b.rating.score - a.rating.score).slice(0, 6), [rows]);
  const sectors = useMemo(() => {
    const by = new Map<string, { n: number; d1: number; d7: number; k7: number }>();
    for (const r of rows) {
      const s = by.get(r.sector) ?? { n: 0, d1: 0, d7: 0, k7: 0 };
      s.n += 1;
      s.d1 += r.chg24h;
      if (r.f.chg7d !== null) { s.d7 += r.f.chg7d; s.k7 += 1; }
      by.set(r.sector, s);
    }
    return [...by.entries()].filter(([, s]) => s.n >= 2).map(([sector, s]) => ({ sector, n: s.n, d1: s.d1 / s.n, d7: s.k7 ? s.d7 / s.k7 : null })).sort((a, b) => (b.d7 ?? -99) - (a.d7 ?? -99));
  }, [rows]);

  const mvrvOption = useMemo<EChartsOption | null>(() => {
    if (!mvrv.data?.length) return null;
    const base = timeChart(theme, (v) => fmt(v, 2), { yearOnAxis: true });
    const line = (y: number, name: string, color: string) => ({ yAxis: y, name, lineStyle: { color, type: "dashed" as const, width: 1 }, label: { formatter: name, color, fontSize: 10, position: "insideEndTop" as const } });
    return {
      ...base,
      series: [{ name: "MVRV", type: "line", showSymbol: false, lineStyle: { width: 1.5, color: "#9D8CFF" }, areaStyle: { color: "rgba(157,140,255,0.10)" }, data: mvrv.data.map((d) => [d.t, d.v]),
        markLine: { silent: true, symbol: "none", data: [line(1, "Giá vốn toàn mạng", "#388BFF"), line(3.2, "Vùng hưng phấn", "#FF4560")] } }],
    };
  }, [mvrv.data, theme]);

  const stableNow = stable.data?.series.length ? stable.data.series[stable.data.series.length - 1][1] : null;
  const stable30 = stable.data && stable.data.series.length > 31 && stableNow ? (stableNow / stable.data.series[stable.data.series.length - 31][1] - 1) * 100 : null;

  if (!universe) {
    return (
      <>
        <PageHeader title="Tổng quan thị trường" />
        {state.error ? <ErrorBox error={state.error} onRetry={() => void state.refetch()} /> : (
          <Card title="Đang tải dữ liệu lần đầu" subtitle={progress.total ? `Đã tải ${progress.done}/${progress.total} coin từ Binance. Lần sau mở sẽ có ngay số liệu cũ trong lúc chờ.` : "Đang lấy danh sách hợp đồng và giá từ Binance…"}><Loading rows={6} /></Card>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader title="Tổng quan thị trường" desc={<>Chấm điểm {universe.rows.length} coin có giá trị giao dịch phái sinh lớn nhất trên Binance · bảng điểm tính {fmtAgo(universe.asOf)}{state.stale && state.isFetching ? " · đang tính lại" : ""}</>} />
      {state.error && <div className="mb-3"><ErrorBox error={state.error} onRetry={() => void state.refetch()} /></div>}

      <div className="grid gap-3 lg:grid-cols-3">
        <Card title={<Explain term="Sức khỏe thị trường" />} className="lg:col-span-1">
          {health ? (
            <>
              <Gauge value={health.score} label={health.label} />
              <div className="mt-2 space-y-2">
                {health.parts.map((p) => (
                  <div key={p.key}>
                    <div className="flex justify-between text-xs"><span>{p.label} <span className="text-muted">· {p.weight}%</span></span><span className="num font-semibold" style={{ color: scoreColor(p.score) }}>{p.score}</span></div>
                    <ScoreBar value={p.score} height={4} />
                    <div className="text-[11px] text-muted mt-0.5">{p.why}</div>
                  </div>
                ))}
              </div>
            </>
          ) : <Loading />}
        </Card>

        <div className="lg:col-span-2 space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-3">
            {[{ label: "Bitcoin", r: btc }, { label: "Ethereum", r: eth }].map(({ label, r }) => (
              <StatTile key={label} label={`${label} · future`} value={r ? <LivePrice symbol={r.symbol} fallback={r.price} /> : "–"} sub={r ? <><LiveChg symbol={r.symbol} fallback={r.chg24h} /> · giao ngay <LiveSpot row={r} className="text-text" /> (<LiveBasis row={r} />)</> : null} />
            ))}
            <StatTile label="Vốn hóa toàn thị trường" value={global.data ? fmtUsd(global.data.capUsd) : "–"} sub={global.data ? <Chg value={global.data.capChg24h} /> : global.isError ? "CoinGecko chưa trả lời" : null} />
            <StatTile label={<Explain term="Độ thống trị BTC" />} value={global.data ? `${fmt(global.data.btcDom, 1)}%` : "–"} sub={global.data ? `ETH ${fmt(global.data.ethDom, 1)}%` : null} />
            <StatTile label={<Explain term="Sợ hãi và Tham lam" />} value={fngNow ? fngNow.value : "–"} color={fngNow ? fngColor(fngNow.value) : undefined} sub={fngNow ? fngNow.label : fng.isError ? "chưa lấy được" : null} />
            <StatTile label={<Explain term="Funding">Funding bình quân</Explain>} value={fmtFunding(universe.avgFunding)} valueClass={changeClass(universe.avgFunding)} sub={universe.avgFunding !== null ? `≈ ${fmtPct(fundingApr(universe.avgFunding), 1)} mỗi năm` : null} />
            <StatTile label={<Explain term="DVOL">Biến động kỳ vọng BTC</Explain>} value={dvol.data ? `${fmt(dvol.data, 1)}%` : "–"} sub="DVOL 30 ngày, Deribit" />
            <StatTile label="Tổng cung stablecoin" value={stableNow ? fmtUsd(stableNow) : "–"} sub={stable30 !== null ? <>30 ngày <Chg value={stable30} /></> : stable.isError ? "chưa có ảnh chụp" : null} />
          </div>

          <Card title="Bản tin tự động" subtitle="Viết từ số liệu theo mẫu cố định, không dùng mô hình ngôn ngữ">
            {lines.length ? <ul className="space-y-1.5 text-sm">{lines.map((l, i) => <li key={i} className="flex gap-2"><span className="text-brand">•</span><span>{l}</span></li>)}</ul> : <Loading rows={3} />}
          </Card>

          {health && (
            <Card title="Độ rộng thị trường">
              <div className="flex h-3 overflow-hidden rounded-full bg-card-2" role="img" aria-label={`${health.breadth.up} tăng, ${health.breadth.flat} đứng, ${health.breadth.down} giảm`}>
                <div style={{ width: `${(health.breadth.up / health.breadth.total) * 100}%`, background: "var(--up)" }} />
                <div style={{ width: `${(health.breadth.flat / health.breadth.total) * 100}%`, background: "var(--ref)" }} />
                <div style={{ width: `${(health.breadth.down / health.breadth.total) * 100}%`, background: "var(--down)" }} />
              </div>
              <div className="mt-1.5 flex justify-between text-xs"><span className="t-up">{health.breadth.up} tăng</span><span className="t-ref">{health.breadth.flat} đứng giá</span><span className="t-down">{health.breadth.down} giảm</span></div>
              <div className="mt-3 grid grid-cols-3 gap-3 text-center text-xs">
                {([["MA20", health.breadth.above20], ["MA50", health.breadth.above50], ["MA200", health.breadth.above200]] as const).map(([k, v]) => (
                  <div key={k}><div className="text-lg font-semibold num" style={{ color: scoreColor(v) }}>{fmt(v, 0)}%</div><div className="text-muted">trên {k}</div></div>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card title="Tín hiệu đang có" subtitle="Theo luật cố định trên nến ngày – không phải khuyến nghị" right={<Link href="/radar?preset=signals" className="text-xs text-brand inline-flex items-center gap-1">Tất cả <ArrowRight size={12} /></Link>}>
          {signals.length ? signals.slice(0, 6).map((r) => <CoinLine key={r.symbol} r={r} right={<SignalBadge signal={r.signal} />} />) : <Empty text="Hôm nay chưa coin nào khớp luật tín hiệu." />}
        </Card>
        <Card title={<Explain term="Điểm">Điểm cao nhất</Explain>} right={<Link href="/radar" className="text-xs text-brand inline-flex items-center gap-1">Bảng đầy đủ <ArrowRight size={12} /></Link>}>
          {top.map((r) => <CoinLine key={r.symbol} r={r} right={<GradePill score={r.rating.score} grade={r.rating.grade} />} />)}
        </Card>
        <Card title="Nhóm ngành" subtitle="Trung bình các coin trong nhóm được chấm điểm">
          {sectors.length ? (
            <div className="space-y-2 text-sm">
              <div className="flex text-[11px] uppercase tracking-wide text-muted"><span className="flex-1">Nhóm</span><span className="w-16 text-right">24 giờ</span><span className="w-16 text-right">7 ngày</span></div>
              {sectors.map((s) => (
                <div key={s.sector} className="flex items-center">
                  <span className="flex-1 truncate">{s.sector} <span className="text-xs text-muted">· {s.n}</span></span>
                  <span className="w-16 text-right"><Chg value={s.d1} digits={1} /></span>
                  <span className="w-16 text-right"><Chg value={s.d7} digits={1} /></span>
                </div>
              ))}
            </div>
          ) : <Empty />}
        </Card>
      </div>

      <Card className="mt-3" title={<Explain term="MVRV">Chu kỳ Bitcoin (MVRV)</Explain>} subtitle="Coin Metrics, bản cộng đồng – cập nhật mỗi ngày, trễ khoảng một ngày" right={phase && mvrvNow ? <Badge color={PHASE_COLORS[phase.key]}>{fmt(mvrvNow.v, 2)} · {phase.label}</Badge> : null}>
        {mvrv.isError ? <ErrorBox error={mvrv.error} onRetry={() => void mvrv.refetch()} /> : mvrvOption ? (
          <>
            {phase && <p className="text-sm text-muted mb-2">{phase.desc}</p>}
            <EChart option={mvrvOption} height={240} />
          </>
        ) : <Loading />}
      </Card>

      <p className="mt-4 text-xs text-muted">
        Mọi con số lấy từ nguồn công khai và tính ngay trên máy bạn; điểm và tín hiệu theo luật cố định, có thể sai. Đây không phải khuyến nghị đầu tư. <Link href="/sources" className="text-brand hover:underline">Nguồn dữ liệu và giới hạn</Link> · <Link href="/install" className="text-brand hover:underline">Cài lên điện thoại</Link>
      </p>
    </>
  );
}
