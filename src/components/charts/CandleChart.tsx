"use client";

import { useEffect, useRef } from "react";
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, type IChartApi, type ISeriesApi, type Time, type UTCTimestamp } from "lightweight-charts";
import { useUI } from "@/store/ui";
import { fmtPrice } from "@/lib/format";

export type Candle = { time: string | number; open: number; high: number; low: number; close: number; volume: number };
export type Overlay = { name: string; color: string; values: (number | null)[]; lineWidth?: 1 | 2 | 3; dashed?: boolean };
export type PriceLine = { price: number; color: string; title: string; dashed?: boolean };

function toTime(t: string | number): Time {
  return typeof t === "number" ? (t as UTCTimestamp) : (t as Time);
}

/** Biểu đồ nến Lightweight Charts v5 với khối lượng, các đường overlay (MA, BB...) và đường giá ngang (hỗ trợ/kháng cự, vùng mua, dừng lỗ). */
export function CandleChart({ candles, overlays = [], priceLines = [], height = 420, intraday = false, markers = [] }: { candles: Candle[]; overlays?: Overlay[]; priceLines?: PriceLine[]; height?: number; intraday?: boolean; markers?: { time: string | number; text: string; color: string; position: "aboveBar" | "belowBar" }[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const theme = useUI((s) => s.theme);

  useEffect(() => {
    if (!ref.current) return;
    const dark = theme === "dark";
    const chart = createChart(ref.current, {
      height,
      layout: { background: { color: "transparent" }, textColor: dark ? "#94A3B8" : "#64748B", fontFamily: "inherit", attributionLogo: false },
      grid: { vertLines: { color: dark ? "#16243A" : "#EEF2F8" }, horzLines: { color: dark ? "#16243A" : "#EEF2F8" } },
      rightPriceScale: { borderColor: dark ? "#1F2D44" : "#DDE3EE" },
      timeScale: { borderColor: dark ? "#1F2D44" : "#DDE3EE", timeVisible: intraday, secondsVisible: false },
      crosshair: { mode: 0 },
      // Vuốt dọc và lăn chuột để cuộn trang chứ không bị biểu đồ giữ lại; kéo ngang để xem quá khứ, chụm hai ngón để phóng to.
      handleScroll: { vertTouchDrag: false, mouseWheel: false, horzTouchDrag: true, pressedMouseMove: true },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      localization: { locale: "vi-VN", priceFormatter: (p: number) => fmtPrice(p) },
    });
    chartRef.current = chart;
    const candleSeries = chart.addSeries(CandlestickSeries, { upColor: "#00C878", downColor: "#FF4560", borderVisible: false, wickUpColor: "#00C878", wickDownColor: "#FF4560" });
    candleSeries.setData(candles.map((c) => ({ time: toTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close })));
    const volSeries = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "vol" });
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    volSeries.setData(candles.map((c) => ({ time: toTime(c.time), value: c.volume, color: c.close >= c.open ? "rgba(0,200,120,0.45)" : "rgba(255,69,96,0.45)" })));
    const lines: ISeriesApi<"Line">[] = [];
    for (const o of overlays) {
      const s = chart.addSeries(LineSeries, { color: o.color, lineWidth: o.lineWidth ?? 1, lineStyle: o.dashed ? 2 : 0, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      s.setData(candles.map((c, i) => ({ time: toTime(c.time), value: o.values[i] as number })).filter((d) => d.value !== null && d.value !== undefined && !Number.isNaN(d.value)));
      lines.push(s);
    }
    for (const pl of priceLines) {
      candleSeries.createPriceLine({ price: pl.price, color: pl.color, lineWidth: 1, lineStyle: pl.dashed ? 2 : 0, axisLabelVisible: true, title: pl.title });
    }
    if (markers.length) {
      import("lightweight-charts").then((lw) => {
        const createSeriesMarkers = (lw as unknown as { createSeriesMarkers?: (s: ISeriesApi<"Candlestick">, m: unknown[]) => void }).createSeriesMarkers;
        if (createSeriesMarkers) createSeriesMarkers(candleSeries, markers.map((m) => ({ time: toTime(m.time), position: m.position, color: m.color, shape: m.position === "belowBar" ? "arrowUp" : "arrowDown", text: m.text })));
      });
    }
    chart.timeScale().fitContent();
    const ro = new ResizeObserver(() => chart.applyOptions({ width: ref.current?.clientWidth ?? 600 }));
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, overlays, priceLines, height, theme, intraday, markers]);

  return <div ref={ref} style={{ height, width: "100%" }} />;
}
