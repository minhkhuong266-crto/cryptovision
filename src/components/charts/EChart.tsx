"use client";

import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import { useUI } from "@/store/ui";

export type EChartsOption = echarts.EChartsOption;
type Theme = "dark" | "light";

/** Wrapper ECharts: tự resize, tự đổi màu chữ theo theme, hỗ trợ sự kiện click. */
export function EChart({ option, height = 300, className, onClick, notMerge = true }: { option: EChartsOption; height?: number | string; className?: string; onClick?: (params: echarts.ECElementEvent) => void; notMerge?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const theme = useUI((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    inst.current = echarts.init(ref.current, undefined, { renderer: "canvas" });
    const ro = new ResizeObserver(() => inst.current?.resize());
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      inst.current?.dispose();
      inst.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = inst.current;
    if (!chart) return;
    const dark = theme === "dark";
    const tooltip = { backgroundColor: dark ? "#121829" : "#fff", borderColor: dark ? "#242E48" : "#DDE3EE", textStyle: { color: dark ? "#F1F5F9" : "#0F172A", fontSize: 12 }, confine: true };
    chart.setOption({
      backgroundColor: "transparent",
      textStyle: { color: dark ? "#94A3B8" : "#64748B", fontFamily: "inherit" },
      animationDuration: 300,
      ...option,
      tooltip: { ...tooltip, ...(option.tooltip as object | undefined) },
    }, notMerge);
    chart.off("click");
    if (onClick) chart.on("click", onClick);
  }, [option, theme, onClick, notMerge]);

  return <div ref={ref} className={className} style={{ height, width: "100%" }} />;
}

export const axisStyle = (theme: Theme) => ({
  axisLine: { lineStyle: { color: theme === "dark" ? "#242E48" : "#DDE3EE" } },
  splitLine: { lineStyle: { color: theme === "dark" ? "#1A2238" : "#EEF2F8" } },
  axisLabel: { color: theme === "dark" ? "#94A3B8" : "#64748B", fontSize: 11 },
});

export const dateVi = (t: number, year = true) => new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", ...(year ? { year: "numeric" } : {}) });

type TipParam = { axisValue: number | string; marker: string; seriesName: string; value: [number, number | null] | number | null };

/** Khung chung cho biểu đồ theo thời gian: trục ngày kiểu Việt Nam, chú giải khi rê/chạm. */
export function timeChart(theme: Theme, fmtValue: (v: number) => string, opts?: { yearOnAxis?: boolean; legend?: boolean }): EChartsOption {
  const ax = axisStyle(theme);
  return {
    grid: { left: 4, right: 10, top: opts?.legend ? 30 : 12, bottom: 2, containLabel: true },
    legend: opts?.legend ? { top: 0, left: 0, textStyle: { color: ax.axisLabel.color, fontSize: 11 }, itemWidth: 14, itemHeight: 8 } : undefined,
    tooltip: {
      trigger: "axis",
      formatter: (raw: unknown) => {
        const ps = raw as TipParam[];
        if (!ps.length) return "";
        const head = dateVi(Number(ps[0].axisValue));
        const lines = ps.map((p) => {
          const v = Array.isArray(p.value) ? p.value[1] : p.value;
          return `${p.marker} ${p.seriesName}: <b>${v === null || v === undefined ? "–" : fmtValue(v)}</b>`;
        });
        return [head, ...lines].join("<br/>");
      },
    },
    xAxis: { type: "time", ...ax, splitLine: { show: false }, axisLabel: { ...ax.axisLabel, hideOverlap: true, formatter: (v: number) => { const d = new Date(v), p = (n: number) => String(n).padStart(2, "0"); return opts?.yearOnAxis ? `${p(d.getMonth() + 1)}/${d.getFullYear()}` : `${p(d.getDate())}/${p(d.getMonth() + 1)}`; } } },
    yAxis: { type: "value", scale: true, ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtValue(v) } },
  };
}
