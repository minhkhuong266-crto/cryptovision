"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Chg, DataTable, ErrorBox, Loading, PageHeader, StatTile, Tabs, type Column } from "@/components/ui";
import { EChart, axisStyle, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { fetchProtocols, fetchStable, fetchTrendingPools, fetchWhales, type Pool, type ProtocolRow, type Whale } from "@/data/sources";
import { fmt, fmtAgo, fmtPrice, fmtUsd } from "@/lib/format";
import { useUI } from "@/store/ui";

type TabKey = "whales" | "stable" | "dex" | "protocols";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function NoSnapshot({ what, error, retry }: { what: string; error: unknown; retry: () => void }) {
  return (
    <Card>
      <ErrorBox error={error} onRetry={retry} />
      <p className="mt-2 text-sm text-muted">{what} do GitHub tính sẵn theo lịch mỗi giờ rồi ứng dụng mới đọc. Nếu vừa cài đặt xong, lượt tính đầu tiên có thể chưa chạy.</p>
    </Card>
  );
}

function WhalesTab() {
  const theme = useUI((s) => s.theme);
  const q = useQuery({ queryKey: ["whales"], queryFn: fetchWhales, staleTime: 10 * 60_000, retry: 0 });
  const option = useMemo<EChartsOption | null>(() => {
    if (!q.data) return null;
    const top = q.data.byCoin.slice(0, 12);
    const ax = axisStyle(theme);
    return {
      grid: { left: 4, right: 12, top: 28, bottom: 2, containLabel: true },
      legend: { top: 0, left: 0, textStyle: { color: ax.axisLabel.color, fontSize: 11 }, itemWidth: 14, itemHeight: 8 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => fmtUsd(Math.abs(Number(v))) },
      xAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtUsd(Math.abs(v)).replace("$", "") } },
      yAxis: { type: "category", inverse: true, ...ax, splitLine: { show: false }, data: top.map((c) => c.coin) },
      series: [
        { name: "Long", type: "bar", stack: "x", data: top.map((c) => c.longUsd), itemStyle: { color: "#00C878" } },
        { name: "Short", type: "bar", stack: "x", data: top.map((c) => -c.shortUsd), itemStyle: { color: "#FF4560" } },
      ],
    };
  }, [q.data, theme]);
  if (q.isError) return <NoSnapshot what="Vị thế của ví lớn" error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Card><Loading rows={8} /></Card>;
  const d = q.data;
  const long = d.byCoin.reduce((s, c) => s + c.longUsd, 0), shortUsd = d.byCoin.reduce((s, c) => s + c.shortUsd, 0);
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Số ví theo dõi" value={d.whales.length} sub={`chọn từ ${fmt(d.scanned)} tài khoản`} />
        <StatTile label="Tổng lệnh long" value={fmtUsd(long)} valueClass="t-up" />
        <StatTile label="Tổng lệnh short" value={fmtUsd(shortUsd)} valueClass="t-down" />
        <StatTile label="Nghiêng về" value={long >= shortUsd ? "Long" : "Short"} valueClass={long >= shortUsd ? "t-up" : "t-down"} sub={`${fmt((Math.max(long, shortUsd) / (long + shortUsd || 1)) * 100, 0)}% giá trị vị thế`} />
      </div>
      <Card className="mt-3" title="Ví lớn đang đặt cược vào đâu" subtitle={`Ảnh chụp ${fmtAgo(d.asOf)} · ${d.rule}`}>
        {option && <EChart option={option} height={360} />}
        <p className="mt-1 text-[11px] text-muted">Thanh xanh bên phải là giá trị lệnh long, thanh đỏ bên trái là lệnh short. Trong nhóm có cả quỹ tạo lập thị trường và ví phòng hộ, nên lệnh short lớn chưa chắc là đặt cược giá giảm.</p>
      </Card>
      <Card className="mt-3" title="Từng ví" subtitle="Địa chỉ ví là dữ liệu công khai trên chuỗi của Hyperliquid">
        <div className="space-y-3">
          {d.whales.map((w: Whale) => (
            <div key={w.address} className="border-b border-border/60 pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-medium">{w.name ?? short(w.address)}{w.name && <span className="ml-2 text-xs text-muted">{short(w.address)}</span>}</span>
                <span className="text-xs text-muted num">Tài khoản {fmtUsd(w.accountUsd)} · lãi tháng <span className={(w.pnlMonth ?? 0) >= 0 ? "t-up" : "t-down"}>{fmtUsd(w.pnlMonth)}</span> · lũy kế {fmtUsd(w.pnlAll)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {w.positions.map((p) => (
                  <span key={`${p.coin}-${p.side}`} className="pill num border border-border" title={`Vào ${p.entry ? `$${fmtPrice(p.entry)}` : "?"}${p.liq ? ` · thanh lý $${fmtPrice(p.liq)}` : ""}${p.pnl !== null ? ` · lãi/lỗ chưa chốt ${fmtUsd(p.pnl)}` : ""}`}>
                    <span className={p.side === "long" ? "t-up" : "t-down"}>{p.side === "long" ? "Long" : "Short"}</span> {p.coin} {fmtUsd(p.usd)}{p.leverage ? ` · ${fmt(p.leverage, 0)}x` : ""}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function StableTab() {
  const theme = useUI((s) => s.theme);
  const q = useQuery({ queryKey: ["stable"], queryFn: fetchStable, staleTime: 30 * 60_000, retry: 0 });
  const option = useMemo<EChartsOption | null>(() => {
    if (!q.data) return null;
    return { ...timeChart(theme, (v) => fmtUsd(v), { yearOnAxis: true }), series: [{ name: "Tổng cung stablecoin neo USD", type: "line", showSymbol: false, data: q.data.series, lineStyle: { color: "#00C878", width: 1.5 }, areaStyle: { color: "rgba(0,200,120,0.10)" } }] };
  }, [q.data, theme]);
  if (q.isError) return <NoSnapshot what="Chuỗi tổng cung stablecoin" error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Card><Loading rows={8} /></Card>;
  const s = q.data.series, now = s[s.length - 1][1];
  const chg = (days: number) => (s.length > days ? (now / s[s.length - 1 - days][1] - 1) * 100 : null);
  const delta = (days: number) => (s.length > days ? now - s[s.length - 1 - days][1] : null);
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Tổng cung hiện tại" value={fmtUsd(now)} sub="stablecoin neo USD" />
        <StatTile label="7 ngày" value={<Chg value={chg(7)} />} sub={fmtUsd(delta(7))} />
        <StatTile label="30 ngày" value={<Chg value={chg(30)} />} sub={fmtUsd(delta(30))} />
        <StatTile label="90 ngày" value={<Chg value={chg(90)} />} sub={fmtUsd(delta(90))} />
      </div>
      <Card className="mt-3" title="Tổng cung stablecoin" subtitle={`DefiLlama · ảnh chụp ${fmtAgo(q.data.asOf)}`}>
        {option && <EChart option={option} height={300} />}
        <p className="mt-1 text-[11px] text-muted">Cung stablecoin tăng nghĩa là có thêm USD được đưa lên chuỗi – sức mua tiềm năng. Giảm nghĩa là tiền đang rút khỏi thị trường crypto.</p>
      </Card>
    </>
  );
}

function DexTab() {
  const q = useQuery({ queryKey: ["dex-trending"], queryFn: fetchTrendingPools, staleTime: 2 * 60_000 });
  const columns: Column<Pool>[] = [
    { key: "name", label: "Cặp giao dịch", sortValue: (p) => p.name, render: (p) => <div><span className="font-semibold">{p.name}</span><div className="text-[11px] text-muted">{p.network}</div></div> },
    { key: "price", label: "Giá (USD)", align: "right", sortValue: (p) => p.priceUsd, render: (p) => fmtPrice(p.priceUsd) },
    { key: "chg", label: "24 giờ", align: "right", sortValue: (p) => p.chg24h, render: (p) => <Chg value={p.chg24h} digits={1} /> },
    { key: "vol", label: "Giao dịch 24 giờ", align: "right", sortValue: (p) => p.vol24h, render: (p) => fmtUsd(p.vol24h) },
    { key: "liq", label: "Thanh khoản", align: "right", sortValue: (p) => p.liquidity, render: (p) => fmtUsd(p.liquidity) },
  ];
  if (q.isError) return <Card><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></Card>;
  return (
    <Card padded={false} title="Pool DEX đang được chú ý" subtitle="GeckoTerminal – xếp theo mức quan tâm, trên mọi chuỗi">
      {q.data ? <DataTable rows={q.data} columns={columns} rowKey={(p) => `${p.network}-${p.address}`} pageSize={20} compact /> : <div className="p-4"><Loading rows={8} /></div>}
      <p className="px-4 pb-3 pt-1 text-[11px] text-muted">Phần lớn là token mới, thanh khoản mỏng, rủi ro mất trắng rất cao. Bảng này chỉ cho biết đám đông đang nhìn vào đâu.</p>
    </Card>
  );
}

function ProtocolsTab() {
  const q = useQuery({ queryKey: ["protocols"], queryFn: fetchProtocols, staleTime: 30 * 60_000, retry: 0 });
  const columns: Column<ProtocolRow>[] = [
    { key: "name", label: "Giao thức", sortValue: (p) => p.name, render: (p) => <div><span className="font-semibold">{p.name}</span><div className="text-[11px] text-muted">{p.category ?? "–"}</div></div> },
    { key: "f30", label: "Phí 30 ngày", align: "right", sortValue: (p) => p.fees30d, render: (p) => fmtUsd(p.fees30d) },
    { key: "r30", label: "Doanh thu 30 ngày", align: "right", sortValue: (p) => p.rev30d, render: (p) => fmtUsd(p.rev30d) },
    { key: "keep", label: "Giữ lại", align: "right", sortValue: (p) => (p.fees30d && p.rev30d !== null ? p.rev30d / p.fees30d : null), render: (p) => (p.fees30d && p.rev30d !== null ? `${fmt((p.rev30d / p.fees30d) * 100, 0)}%` : "–") },
    { key: "chg", label: "So với 30 ngày trước", align: "right", sortValue: (p) => p.chg30d, render: (p) => <Chg value={p.chg30d} digits={0} /> },
    { key: "f1y", label: "Phí 1 năm", align: "right", sortValue: (p) => p.fees1y, render: (p) => fmtUsd(p.fees1y) },
    { key: "f24", label: "Phí 24 giờ", align: "right", sortValue: (p) => p.fees24h, render: (p) => fmtUsd(p.fees24h) },
  ];
  if (q.isError) return <NoSnapshot what="Bảng phí và doanh thu giao thức" error={q.error} retry={() => void q.refetch()} />;
  return (
    <Card padded={false} title="Giao thức thu phí nhiều nhất" subtitle={q.data ? `DefiLlama · ảnh chụp ${fmtAgo(q.data.asOf)} · phí là tiền người dùng trả, doanh thu là phần giao thức giữ lại` : undefined}>
      {q.data ? <DataTable rows={q.data.protocols} columns={columns} rowKey={(p) => p.slug} defaultSort="f30" pageSize={25} compact /> : <div className="p-4"><Loading rows={8} /></div>}
    </Card>
  );
}

export default function WhalesPage() {
  const [tab, setTab] = useState<TabKey>("whales");
  return (
    <>
      <PageHeader title="Ví lớn và dòng tiền trên chuỗi" desc="Những thứ biểu đồ giá không cho thấy: ai đang cầm vị thế, tiền mới có vào không, giao thức nào thật sự có doanh thu" />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ key: "whales", label: "Ví lớn Hyperliquid" }, { key: "stable", label: "Stablecoin" }, { key: "dex", label: "Pool DEX" }, { key: "protocols", label: "Doanh thu giao thức" }]} />
      {tab === "whales" ? <WhalesTab /> : tab === "stable" ? <StableTab /> : tab === "dex" ? <DexTab /> : <ProtocolsTab />}
    </>
  );
}
