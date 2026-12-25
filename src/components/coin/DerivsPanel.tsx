"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, Explain, Loading, Tabs, Empty } from "@/components/ui";
import { EChart, axisStyle, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { estimateLiquidations } from "@/core/signals";
import type { Bar } from "@/core/features";
import { cgKey, type CoinRow } from "@/data/market";
import { fetchBybit, fetchFundingHist, fetchHyperliquid, fetchOkxFunding, fetchOkxOi, fetchRatio, type OiPoint } from "@/data/sources";
import { changeClass, fmt, fmtFunding, fmtPct, fmtPrice, fmtUsd, fundingApr } from "@/lib/format";
import { useUI } from "@/store/ui";

/** Tên coin trên Hyperliquid: 1000PEPE (Binance) -> kPEPE. */
export const hlName = (base: string) => (base.startsWith("1000") ? `k${cgKey(base)}` : base);

type ChartKey = "oi" | "ls" | "taker" | "funding";

export function DerivsPanel({ row, oi, price }: { row: CoinRow; oi: OiPoint[] | null; price: number }) {
  const theme = useUI((s) => s.theme);
  const [tab, setTab] = useState<ChartKey>("oi");
  const { symbol, base } = row;
  const opts = { staleTime: 60_000, retry: 0 } as const;
  const bybit = useQuery({ queryKey: ["bybit"], queryFn: fetchBybit, ...opts });
  const okxOi = useQuery({ queryKey: ["okx-oi"], queryFn: fetchOkxOi, ...opts });
  const okxF = useQuery({ queryKey: ["okx-funding", base], queryFn: () => fetchOkxFunding(cgKey(base)), ...opts });
  const hl = useQuery({ queryKey: ["hl"], queryFn: fetchHyperliquid, ...opts });
  const global = useQuery({ queryKey: ["ratio", symbol, "global"], queryFn: () => fetchRatio(symbol, "global"), ...opts, enabled: tab === "ls" });
  const topPos = useQuery({ queryKey: ["ratio", symbol, "top"], queryFn: () => fetchRatio(symbol, "top"), ...opts, enabled: tab === "ls" });
  const taker = useQuery({ queryKey: ["ratio", symbol, "taker"], queryFn: () => fetchRatio(symbol, "taker"), ...opts, enabled: tab === "taker" });
  const fundHist = useQuery({ queryKey: ["funding-hist", symbol], queryFn: () => fetchFundingHist(symbol, 90), ...opts, enabled: tab === "funding" });

  const venues = [
    { name: "Binance", funding: row.d.funding, oi: row.d.oiUsd, note: null as string | null },
    { name: "Bybit", funding: bybit.data?.get(symbol)?.funding ?? null, oi: bybit.data?.get(symbol)?.oiUsd ?? null, note: bybit.isError ? "chưa lấy được" : bybit.data && !bybit.data.has(symbol) ? "không niêm yết" : null },
    { name: "OKX", funding: okxF.data ?? null, oi: okxOi.data?.get(cgKey(base)) ?? null, note: okxOi.isError ? "chưa lấy được" : okxOi.data && !okxOi.data.has(cgKey(base)) ? "không niêm yết" : null },
    { name: "Hyperliquid", funding: hl.data?.get(hlName(base))?.funding ?? null, oi: hl.data?.get(hlName(base))?.oiUsd ?? null, note: hl.isError ? "chưa lấy được" : hl.data && !hl.data.has(hlName(base)) ? "không niêm yết" : null },
  ];
  const totalOi = venues.reduce((s, v) => s + (v.oi ?? 0), 0);

  const option = useMemo<EChartsOption | null>(() => {
    const ratio = (v: number) => fmt(v, 2);
    if (tab === "oi") {
      if (!oi?.length) return null;
      return { ...timeChart(theme, (v) => fmtUsd(v)), series: [{ name: "Vị thế mở (Binance)", type: "bar", data: oi.map((p) => [p.t, p.usd]), itemStyle: { color: "#9D8CFF" }, barMaxWidth: 14 }] };
    }
    if (tab === "ls") {
      if (!global.data?.length) return null;
      return {
        ...timeChart(theme, ratio, { legend: true }),
        series: [
          { name: "Tài khoản long/short", type: "line", showSymbol: false, data: global.data.map((p) => [p.t, p.ratio]), lineStyle: { color: "#388BFF", width: 1.5 }, itemStyle: { color: "#388BFF" }, markLine: { silent: true, symbol: "none", lineStyle: { color: "#94A3B8", type: "dashed", width: 1 }, label: { show: false }, data: [{ yAxis: 1 }] } },
          { name: "Vị thế của nhóm tài khoản lớn", type: "line", showSymbol: false, data: (topPos.data ?? []).map((p) => [p.t, p.ratio]), lineStyle: { color: "#F5C542", width: 1.5 }, itemStyle: { color: "#F5C542" } },
        ],
      };
    }
    if (tab === "taker") {
      if (!taker.data?.length) return null;
      return { ...timeChart(theme, ratio), series: [{ name: "Mua chủ động / bán chủ động", type: "bar", barMaxWidth: 14, data: taker.data.map((p) => ({ value: [p.t, p.ratio], itemStyle: { color: p.ratio >= 1 ? "#00C878" : "#FF4560" } })), markLine: { silent: true, symbol: "none", lineStyle: { color: "#94A3B8", type: "dashed", width: 1 }, label: { show: false }, data: [{ yAxis: 1 }] } }] };
    }
    if (!fundHist.data?.length) return null;
    return { ...timeChart(theme, (v) => `${fmt(v, 3)}%`), series: [{ name: "Funding mỗi kỳ", type: "bar", barMaxWidth: 6, data: fundHist.data.map((p) => ({ value: [p.t, p.rate * 100], itemStyle: { color: p.rate >= 0 ? "#00C878" : "#FF4560" } })) }] };
  }, [tab, oi, global.data, topPos.data, taker.data, fundHist.data, theme]);
  const loading = (tab === "ls" && global.isLoading) || (tab === "taker" && taker.isLoading) || (tab === "funding" && fundHist.isLoading);

  return (
    <Card title="Phái sinh" subtitle={`Tổng vị thế mở trên 4 sàn: ${fmtUsd(totalOi || null)}`}>
      <div className="overflow-x-auto -mx-4 px-4">
        <table className="table-base">
          <thead><tr><th>Sàn</th><th className="text-right"><Explain term="Funding">Funding mỗi kỳ</Explain></th><th className="text-right">Quy ra năm</th><th className="text-right"><Explain term="Vị thế mở" /></th></tr></thead>
          <tbody>
            {venues.map((v) => (
              <tr key={v.name}>
                <td>{v.name}{v.note && <span className="ml-2 text-xs text-muted">{v.note}</span>}</td>
                <td className={`text-right num ${changeClass(v.funding)}`}>{fmtFunding(v.funding)}</td>
                <td className="text-right num text-muted">{fmtPct(fundingApr(v.funding), 1)}</td>
                <td className="text-right num">{fmtUsd(v.oi)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[11px] text-muted">Vị thế mở Binance: 7 ngày {fmtPct(row.d.oiChg7d, 1)}, 1 ngày {fmtPct(row.d.oiChg1d, 1)}. Hyperliquid trả funding theo giờ, ở đây đã nhân 8 để so cùng kỳ 8 giờ; vài coin trên Binance và Bybit có kỳ 4 giờ nên con số mỗi kỳ không hoàn toàn cùng thước đo.</p>

      <Tabs className="mt-3" value={tab} onChange={setTab} tabs={[{ key: "oi", label: "Vị thế mở 30 ngày" }, { key: "ls", label: "Long/Short" }, { key: "taker", label: "Mua/bán chủ động" }, { key: "funding", label: "Funding 30 ngày" }]} />
      <div className="mt-3">{option ? <EChart option={option} height={220} /> : loading ? <Loading rows={5} /> : <Empty text="Binance không có chuỗi số liệu này cho coin đang xem." />}</div>
      {tab === "ls" && <p className="mt-1 text-[11px] text-muted">Trên 1 là số tài khoản mua nhiều hơn bán. Nhóm tài khoản lớn là 20% tài khoản có ký quỹ cao nhất trên Binance.</p>}
      <span className="sr-only">Giá hiện tại {fmtPrice(price)}</span>
    </Card>
  );
}

/** Ước tính vùng thanh lý quanh giá hiện tại (mô hình, không phải sổ lệnh thật). */
export function LiquidationCard({ bars, oiUsd, price }: { bars: Bar[]; oiUsd: number | null; price: number }) {
  const theme = useUI((s) => s.theme);
  const buckets = useMemo(() => (oiUsd ? estimateLiquidations(bars.slice(-120), oiUsd) : []), [bars, oiUsd]);
  const option = useMemo<EChartsOption | null>(() => {
    if (!buckets.length) return null;
    const ax = axisStyle(theme);
    return {
      grid: { left: 4, right: 12, top: 50, bottom: 2, containLabel: true },
      legend: { top: 0, left: 0, orient: "vertical", textStyle: { color: ax.axisLabel.color, fontSize: 11 }, itemWidth: 14, itemHeight: 8, itemGap: 6 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => fmtUsd(Number(v)) },
      xAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtUsd(v).replace("$", "") } },
      yAxis: { type: "category", inverse: true, ...ax, splitLine: { show: false }, data: buckets.map((b) => `${fmtPrice(b.price)}  ${b.pct > 0 ? "+" : ""}${b.pct}%`), axisLabel: { ...ax.axisLabel, fontSize: 10 } },
      series: [
        { name: "Thanh lý lệnh short (giá tăng tới)", type: "bar", stack: "x", data: buckets.map((b) => Math.round(b.shortUsd)), itemStyle: { color: "#00C878" } },
        { name: "Thanh lý lệnh long (giá giảm tới)", type: "bar", stack: "x", data: buckets.map((b) => Math.round(b.longUsd)), itemStyle: { color: "#FF4560" } },
      ],
    };
  }, [buckets, theme]);
  const sum = (side: "longUsd" | "shortUsd", within: number) => buckets.filter((b) => Math.abs(b.pct) <= within).reduce((s, b) => s + b[side], 0);
  return (
    <Card title={<Explain term="Thanh lý">Vùng thanh lý ước tính</Explain>} subtitle="Mô hình từ khối lượng 120 ngày, đòn bẩy 5–100 lần và vị thế mở hiện tại – không phải lệnh thật trên sàn">
      {option ? (
        <>
          <div className="mb-2 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Nếu giá giảm 10%</div><div className="num font-semibold t-down">≈ {fmtUsd(sum("longUsd", 10))} lệnh long</div></div>
            <div className="rounded-lg bg-card-2 px-3 py-2"><div className="text-muted">Nếu giá tăng 10%</div><div className="num font-semibold t-up">≈ {fmtUsd(sum("shortUsd", 10))} lệnh short</div></div>
          </div>
          <EChart option={option} height={420} />
          <p className="mt-1 text-[11px] text-muted">Giá hiện tại ${fmtPrice(price)} nằm giữa hai nửa. Thanh dài là vùng có nhiều vị thế dễ bị đóng cưỡng bức, giá hay bị hút về đó.</p>
        </>
      ) : <Empty text="Chưa có số liệu vị thế mở nên chưa ước tính được." />}
    </Card>
  );
}
