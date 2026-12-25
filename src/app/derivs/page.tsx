"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Badge, Card, Chg, CoinLink, DataTable, Empty, ErrorBox, Explain, Loading, PageHeader, StatTile, type Column } from "@/components/ui";
import { EChart, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { hlName } from "@/components/coin/DerivsPanel";
import { useRows, type LiveRow } from "@/data/market";
import { fetchBybit, fetchDvol, fetchHyperliquid, fetchRatio } from "@/data/sources";
import { changeClass, fmt, fmtFunding, fmtPct, fmtUsd, fundingApr } from "@/lib/format";
import { coinHref } from "@/lib/routes";
import { useUI } from "@/store/ui";

type Row = LiveRow & { bybit: number | null; hl: number | null; spread: number | null; read: { text: string; color: string } | null };

/** Đọc quan hệ giá – vị thế mở trong 7 ngày. */
function readOi(chg7d: number | null, oi7d: number | null): Row["read"] {
  if (chg7d === null || oi7d === null) return null;
  if (chg7d >= 0 && oi7d >= 0) return { text: "Tiền mới theo chiều tăng", color: "var(--up)" };
  if (chg7d >= 0) return { text: "Tăng do đóng lệnh short", color: "var(--ref)" };
  if (oi7d >= 0) return { text: "Thêm lệnh short hoặc long bị kẹt", color: "var(--down)" };
  return { text: "Đòn bẩy đang được xả", color: "var(--blue)" };
}

function MiniList({ title, rows, value }: { title: React.ReactNode; rows: Row[]; value: (r: Row) => React.ReactNode }) {
  return (
    <Card title={title}>
      {rows.length ? rows.map((r) => (
        <div key={r.symbol} className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
          <CoinLink base={r.base} />
          <span className="num shrink-0 text-right">{value(r)}</span>
        </div>
      )) : <Empty text="Không có coin nào." />}
    </Card>
  );
}

export default function DerivsPage() {
  const router = useRouter();
  const theme = useUI((s) => s.theme);
  const { rows, universe, state } = useRows();
  const bybit = useQuery({ queryKey: ["bybit"], queryFn: fetchBybit, staleTime: 60_000, retry: 0 });
  const hl = useQuery({ queryKey: ["hl"], queryFn: fetchHyperliquid, staleTime: 60_000, retry: 0 });
  const dvol = useQuery({ queryKey: ["dvol"], queryFn: fetchDvol, staleTime: 5 * 60_000 });
  const btcLs = useQuery({ queryKey: ["ratio", "BTCUSDT", "global"], queryFn: () => fetchRatio("BTCUSDT", "global"), staleTime: 10 * 60_000 });
  const btcTop = useQuery({ queryKey: ["ratio", "BTCUSDT", "top"], queryFn: () => fetchRatio("BTCUSDT", "top"), staleTime: 10 * 60_000 });

  const table = useMemo<Row[]>(() => rows.map((r) => {
    const b = bybit.data?.get(r.symbol)?.funding ?? null, h = hl.data?.get(hlName(r.base))?.funding ?? null;
    const all = [r.d.funding, b, h].filter((x): x is number => x !== null);
    return { ...r, bybit: b, hl: h, spread: all.length >= 2 ? Math.max(...all) - Math.min(...all) : null, read: readOi(r.f.chg7d, r.d.oiChg7d) };
  }), [rows, bybit.data, hl.data]);

  const withFunding = table.filter((r) => r.d.funding !== null);
  const hottest = [...withFunding].sort((a, b) => (b.d.funding as number) - (a.d.funding as number)).slice(0, 5);
  const coldest = [...withFunding].filter((r) => (r.d.funding as number) < 0).sort((a, b) => (a.d.funding as number) - (b.d.funding as number)).slice(0, 5);
  const oiUp = [...table].filter((r) => r.d.oiChg7d !== null).sort((a, b) => (b.d.oiChg7d as number) - (a.d.oiChg7d as number)).slice(0, 5);
  const lsNow = btcLs.data?.length ? btcLs.data[btcLs.data.length - 1] : null;

  const lsOption = useMemo<EChartsOption | null>(() => {
    if (!btcLs.data?.length) return null;
    return {
      ...timeChart(theme, (v) => fmt(v, 2), { legend: true }),
      series: [
        { name: "Tài khoản long/short", type: "line", showSymbol: false, data: btcLs.data.map((p) => [p.t, p.ratio]), lineStyle: { color: "#388BFF", width: 1.5 }, itemStyle: { color: "#388BFF" }, markLine: { silent: true, symbol: "none", lineStyle: { color: "#94A3B8", type: "dashed", width: 1 }, label: { show: false }, data: [{ yAxis: 1 }] } },
        { name: "Vị thế của nhóm tài khoản lớn", type: "line", showSymbol: false, data: (btcTop.data ?? []).map((p) => [p.t, p.ratio]), lineStyle: { color: "#F5C542", width: 1.5 }, itemStyle: { color: "#F5C542" } },
      ],
    };
  }, [btcLs.data, btcTop.data, theme]);

  const f = (v: number | null) => <span className={changeClass(v)}>{fmtFunding(v)}</span>;
  const columns: Column<Row>[] = [
    { key: "coin", label: "Coin", sortValue: (r) => r.base, render: (r) => <CoinLink base={r.base} name={r.name} /> },
    { key: "binance", label: <Explain term="Funding">Funding Binance</Explain>, align: "right", sortValue: (r) => r.d.funding, render: (r) => f(r.d.funding) },
    { key: "bybit", label: "Bybit", align: "right", sortValue: (r) => r.bybit, render: (r) => f(r.bybit) },
    { key: "hl", label: "Hyperliquid", align: "right", sortValue: (r) => r.hl, render: (r) => f(r.hl) },
    { key: "spread", label: "Chênh giữa các sàn", align: "right", sortValue: (r) => r.spread, render: (r) => (r.spread === null ? "–" : `${fmt(r.spread * 100, 4)}%`) },
    { key: "oi", label: <Explain term="Vị thế mở" />, align: "right", sortValue: (r) => r.d.oiUsd, render: (r) => fmtUsd(r.d.oiUsd) },
    { key: "oi1", label: "1 ngày", align: "right", sortValue: (r) => r.d.oiChg1d, render: (r) => <Chg value={r.d.oiChg1d} digits={1} /> },
    { key: "oi7", label: "7 ngày", align: "right", sortValue: (r) => r.d.oiChg7d, render: (r) => <Chg value={r.d.oiChg7d} digits={1} /> },
    { key: "p7", label: "Giá 7 ngày", align: "right", sortValue: (r) => r.f.chg7d, render: (r) => <Chg value={r.f.chg7d} digits={1} /> },
    { key: "read", label: "Giá và vị thế mở nói gì", sortValue: (r) => r.read?.text ?? null, render: (r) => (r.read ? <Badge color={r.read.color}>{r.read.text}</Badge> : "–") },
  ];

  return (
    <>
      <PageHeader title="Phái sinh" desc="Funding, vị thế mở và tỷ lệ long/short – nơi đòn bẩy của thị trường lộ ra" />
      {state.error && <div className="mb-3"><ErrorBox error={state.error} onRetry={() => void state.refetch()} /></div>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label={<Explain term="Funding">Funding bình quân</Explain>} value={fmtFunding(universe?.avgFunding)} valueClass={changeClass(universe?.avgFunding)} sub={universe?.avgFunding !== null && universe ? `≈ ${fmtPct(fundingApr(universe.avgFunding), 1)} mỗi năm · theo tỷ trọng vị thế mở` : null} />
        <StatTile label={<Explain term="Vị thế mở">Tổng vị thế mở</Explain>} value={fmtUsd(universe?.totalOi || null)} sub={universe ? `${universe.rows.length} coin trên Binance` : null} />
        <StatTile label={<Explain term="Long/Short">Long/Short của BTC</Explain>} value={lsNow ? fmt(lsNow.ratio, 2) : "–"} sub={lsNow?.long ? `${fmt(lsNow.long * 100, 0)}% tài khoản đang long` : btcLs.isError ? "chưa lấy được" : null} />
        <StatTile label={<Explain term="DVOL">Biến động kỳ vọng BTC</Explain>} value={dvol.data ? `${fmt(dvol.data, 1)}%` : "–"} sub="DVOL 30 ngày, Deribit" />
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-3">
        <MiniList title="Funding cao nhất" rows={hottest} value={(r) => <>{f(r.d.funding)} <span className="text-xs text-muted">≈ {fmtPct(fundingApr(r.d.funding), 0)}/năm</span></>} />
        <MiniList title="Funding âm sâu nhất" rows={coldest} value={(r) => <>{f(r.d.funding)} <span className="text-xs text-muted">≈ {fmtPct(fundingApr(r.d.funding), 0)}/năm</span></>} />
        <MiniList title="Vị thế mở tăng mạnh nhất 7 ngày" rows={oiUp} value={(r) => <><Chg value={r.d.oiChg7d} digits={1} /> <span className="text-xs text-muted">giá <Chg value={r.f.chg7d} digits={1} /></span></>} />
      </div>

      <Card className="mt-3" title={<Explain term="Long/Short">Long/Short của Bitcoin 30 ngày</Explain>} subtitle="Binance – trên 1 là số tài khoản mua nhiều hơn bán">
        {btcLs.isError ? <ErrorBox error={btcLs.error} onRetry={() => void btcLs.refetch()} /> : lsOption ? <EChart option={lsOption} height={220} /> : <Loading />}
      </Card>

      <Card className="mt-3" padded={false} title="Bảng phái sinh" subtitle="Bấm tiêu đề cột để sắp xếp. Funding Hyperliquid đã nhân 8 để so cùng kỳ 8 giờ.">
        {universe ? <DataTable rows={table} columns={columns} rowKey={(r) => r.symbol} defaultSort="binance" pageSize={70} compact onRowClick={(r) => router.push(coinHref(r.base))} /> : <div className="p-4"><Loading rows={8} /></div>}
      </Card>
      {(bybit.isError || hl.isError) && <p className="mt-2 text-xs text-muted">Chưa lấy được số liệu từ {[bybit.isError && "Bybit", hl.isError && "Hyperliquid"].filter(Boolean).join(" và ")} – các cột đó để trống.</p>}
    </>
  );
}
