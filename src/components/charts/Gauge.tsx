"use client";

import { scoreColor } from "@/lib/format";

/** Đồng hồ sức khỏe thị trường (SVG nửa vòng tròn, 6 dải màu). */
export function Gauge({ value, size = 220, label }: { value: number; size?: number; label?: string }) {
  const r = size / 2 - 14;
  const cx = size / 2, cy = size / 2;
  const bands = [[0, 20, "#8B0000"], [21, 40, "#FF4560"], [41, 55, "#F5C542"], [56, 70, "#7FDDB0"], [71, 85, "#00C878"], [86, 100, "#00835A"]] as const;
  const arc = (from: number, to: number) => {
    const a0 = Math.PI * (1 - from / 100), a1 = Math.PI * (1 - to / 100);
    const x0 = cx + r * Math.cos(a0), y0 = cy - r * Math.sin(a0), x1 = cx + r * Math.cos(a1), y1 = cy - r * Math.sin(a1);
    return `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`;
  };
  const a = Math.PI * (1 - Math.max(0, Math.min(100, value)) / 100);
  const nx = cx + (r - 18) * Math.cos(a), ny = cy - (r - 18) * Math.sin(a);
  return (
    <svg width={size} height={size / 2 + 30} viewBox={`0 0 ${size} ${size / 2 + 30}`} className="mx-auto block">
      {bands.map(([f, t, c]) => (
        <path key={f} d={arc(f, t + (t === 100 ? 0 : 1))} stroke={c} strokeWidth={14} fill="none" strokeLinecap="butt" opacity={0.9} />
      ))}
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={5} fill="currentColor" />
      <text x={cx} y={cy - 22} textAnchor="middle" fontSize={size / 6} fontWeight={700} fill={scoreColor(value)} className="num">
        {Math.round(value)}
      </text>
      {label && (
        <text x={cx} y={cy + 24} textAnchor="middle" fontSize={12} fill="currentColor" opacity={0.8}>
          {label}
        </text>
      )}
    </svg>
  );
}

/** Đường sparkline nhỏ */
export function Sparkline({ data, width = 110, height = 32, color }: { data: number[]; width?: number; height?: number; color?: string }) {
  if (!data?.length) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * width},${height - ((v - min) / (max - min || 1)) * (height - 4) - 2}`).join(" ");
  const c = color ?? (data[data.length - 1] >= data[0] ? "var(--up)" : "var(--down)");
  return (
    <svg width={width} height={height} className="shrink-0">
      <polyline points={pts} fill="none" stroke={c} strokeWidth={1.5} />
    </svg>
  );
}
