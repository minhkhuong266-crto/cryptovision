"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Star } from "lucide-react";
import clsx from "clsx";
import { Card, Chg, CoinLink, DataTable, ErrorBox, Explain, GradePill, Loading, PageHeader, SignalBadge, type Column } from "@/components/ui";
import { Sparkline } from "@/components/charts/Gauge";
import { useRows, type LiveRow } from "@/data/market";
import { LiveBasis, LiveChg, LivePrice, LiveSpot } from "@/components/live";
import { changeClass, fmt, fmtAgo, fmtFunding, fmtUsd, scoreColor } from "@/lib/format";
import { coinHref } from "@/lib/routes";
import { useLocal } from "@/store/local";
import { ClientOnly } from "@/lib/useMounted";

type PresetKey = "all" | "top" | "radar" | "rs" | "signals" | "oversold" | "negfund" | "hot" | "watch";
type Preset = { key: PresetKey; label: string; desc: string; sort: string; desc_?: boolean; test: (r: LiveRow, watch: string[]) => boolean };

const PRESETS: Preset[] = [
  { key: "all", label: "Tất cả", desc: "Mọi coin trong nhóm được chấm điểm.", sort: "score", test: () => true },
  { key: "top", label: "Điểm cao", desc: "Điểm từ 65 trở lên (hạng B+ đến A+).", sort: "score", test: (r) => r.rating.score >= 65 },
  { key: "radar", label: "Sắp bùng nổ", desc: "Điểm Radar từ 65: nền giá chặt, biến động co hẹp, sát đỉnh nền.", sort: "radar", test: (r) => r.radar >= 65 },
  { key: "rs", label: "Mạnh hơn BTC", desc: "Lợi suất cao hơn Bitcoin cả 30 ngày lẫn 90 ngày.", sort: "rs30", test: (r) => (r.f.rs30 ?? -1) > 0 && (r.f.rs90 ?? -1) > 0 },
  { key: "signals", label: "Có tín hiệu", desc: "Coin đang khớp một luật tín hiệu (vượt nền, điều chỉnh trong xu hướng, quá bán, gãy hỗ trợ, đòn bẩy nóng).", sort: "score", test: (r) => !!r.signal },
  { key: "oversold", label: "Quá bán", desc: "RSI 14 ngày dưới 35.", sort: "rsi", desc_: false, test: (r) => r.f.rsi !== null && r.f.rsi < 35 },
  { key: "negfund", label: "Funding âm", desc: "Bên bán đang trả phí cho bên mua – đám đông nghiêng về phía short.", sort: "funding", desc_: false, test: (r) => r.d.funding !== null && r.d.funding < 0 },
  { key: "hot", label: "Đòn bẩy nóng", desc: "Funding từ 0,03% mỗi kỳ hoặc vị thế mở tăng từ 20% trong 7 ngày.", sort: "oi7", test: (r) => (r.d.funding ?? 0) >= 0.0003 || (r.d.oiChg7d ?? 0) >= 20 },
  { key: "watch", label: "Đang theo dõi", desc: "Các coin bạn đã gắn sao (lưu trên máy này).", sort: "score", test: (r, w) => w.includes(r.base) },
];

function RadarInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { rows, universe, state } = useRows();
  const watch = useLocal((s) => s.watch);
  const toggleWatch = useLocal((s) => s.toggleWatch);
  const initial = PRESETS.find((p) => p.key === params.get("preset"))?.key ?? "all";
  const [preset, setPreset] = useState<PresetKey>(initial);
  const [sector, setSector] = useState("");
  const active = PRESETS.find((p) => p.key === preset)!;
  const sectors = useMemo(() => [...new Set(rows.map((r) => r.sector))].sort(), [rows]);
  const shown = useMemo(() => rows.filter((r) => active.test(r, watch) && (!sector || r.sector === sector)), [rows, active, watch, sector]);

  const columns: Column<LiveRow>[] = [
    { key: "watch", label: "", className: "!px-1 w-6", render: (r) => (
      <button onClick={(e) => { e.stopPropagation(); toggleWatch(r.base); }} aria-label={watch.includes(r.base) ? `Bỏ theo dõi ${r.base}` : `Theo dõi ${r.base}`} className={clsx("p-1", watch.includes(r.base) ? "text-ref" : "text-muted/50 hover:text-muted")}>
        <Star size={14} fill={watch.includes(r.base) ? "currentColor" : "none"} />
      </button>
    ) },
    { key: "coin", label: "Coin", sortValue: (r) => r.base, render: (r) => <div><CoinLink base={r.base} name={r.name} /><div className="text-[11px] text-muted">{r.sector}{r.rank ? ` · hạng ${r.rank}` : ""}</div></div> },
    { key: "price", label: "Giá future", align: "right", sortValue: (r) => r.price, render: (r) => <LivePrice symbol={r.symbol} fallback={r.price} className="font-semibold" /> },
    { key: "spot", label: <Explain term="Giao ngay">Giá giao ngay</Explain>, align: "right", sortValue: (r) => r.spot, render: (r) => <LiveSpot row={r} /> },
    { key: "basis", label: <Explain term="Chênh lệch future">Chênh future</Explain>, align: "right", sortValue: (r) => r.basis, render: (r) => <LiveBasis row={r} /> },
    { key: "d1", label: "24 giờ", align: "right", sortValue: (r) => r.chg24h, render: (r) => <LiveChg symbol={r.symbol} fallback={r.chg24h} /> },
    { key: "d7", label: "7 ngày", align: "right", sortValue: (r) => r.f.chg7d, render: (r) => <Chg value={r.f.chg7d} digits={1} /> },
    { key: "d30", label: "30 ngày", align: "right", sortValue: (r) => r.f.chg30d, render: (r) => <Chg value={r.f.chg30d} digits={1} /> },
    { key: "score", label: <Explain term="Điểm" />, align: "right", sortValue: (r) => r.rating.score, render: (r) => <GradePill score={r.rating.score} grade={r.rating.grade} /> },
    { key: "radar", label: <Explain term="Radar" />, align: "right", sortValue: (r) => r.radar, render: (r) => <span style={{ color: scoreColor(r.radar) }}>{r.radar}</span> },
    { key: "rs30", label: <Explain term="So với BTC">So với BTC 30 ngày</Explain>, align: "right", sortValue: (r) => r.f.rs30, render: (r) => <Chg value={r.f.rs30} digits={1} /> },
    { key: "rsi", label: <Explain term="RSI" />, align: "right", sortValue: (r) => r.f.rsi, render: (r) => fmt(r.f.rsi, 0) },
    { key: "funding", label: <Explain term="Funding" />, align: "right", sortValue: (r) => r.d.funding, render: (r) => <span className={changeClass(r.d.funding)}>{fmtFunding(r.d.funding)}</span> },
    { key: "oi7", label: <Explain term="Vị thế mở">Vị thế mở 7 ngày</Explain>, align: "right", sortValue: (r) => r.d.oiChg7d, render: (r) => <Chg value={r.d.oiChg7d} digits={1} /> },
    { key: "vol", label: "Giao dịch 24 giờ", align: "right", sortValue: (r) => r.vol24h, render: (r) => fmtUsd(r.vol24h) },
    { key: "signal", label: "Tín hiệu", sortValue: (r) => r.signal?.label ?? null, render: (r) => <SignalBadge signal={r.signal} /> },
    { key: "spark", label: "30 ngày", render: (r) => <Sparkline data={r.spark} width={80} height={24} /> },
  ];

  return (
    <>
      <PageHeader title="Radar coin" desc={universe ? `${universe.rows.length} coin phái sinh có giá trị giao dịch lớn nhất trên Binance · bảng điểm tính ${fmtAgo(universe.asOf)}. Coin khác: gõ tên vào ô tìm phía trên.` : "Chấm điểm và lọc coin"} />
      {state.error && <div className="mb-3"><ErrorBox error={state.error} onRetry={() => void state.refetch()} /></div>}
      <Card padded={false}>
        <div className="flex gap-1.5 overflow-x-auto px-3 pt-3">
          {PRESETS.map((p) => (
            <button key={p.key} onClick={() => setPreset(p.key)} className={clsx("pill !px-3 !py-1.5 whitespace-nowrap border", preset === p.key ? "border-brand bg-brand/15 text-brand" : "border-border text-muted hover:text-text")}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-muted">
          <span>{active.desc} <b className="text-text">{shown.length}</b> coin.</span>
          <label className="flex items-center gap-2">Nhóm
            <select value={sector} onChange={(e) => setSector(e.target.value)} className="input !w-auto !py-1">
              <option value="">Tất cả</option>
              {sectors.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
        </div>
        {universe ? (
          <DataTable key={preset} rows={shown} columns={columns} rowKey={(r) => r.symbol} defaultSort={active.sort} defaultDesc={active.desc_ ?? true} pageSize={70} compact onRowClick={(r) => router.push(coinHref(r.base))} />
        ) : <div className="p-4"><Loading rows={8} /></div>}
      </Card>
      {universe && universe.failed.length > 0 && <p className="mt-2 text-xs text-muted">Chưa tải được: {universe.failed.join(", ")} (coin mới niêm yết dưới 15 ngày hoặc nguồn tạm lỗi).</p>}
      <p className="mt-2 text-xs text-muted">Điểm và tín hiệu theo luật cố định trên nến ngày; nến hôm nay chưa đóng nên con số còn thay đổi trong ngày. Không phải khuyến nghị đầu tư.</p>
    </>
  );
}

export default function RadarPage() {
  return (
    <Suspense fallback={<Loading rows={8} />}>
      <ClientOnly fallback={<Loading rows={8} />}><RadarInner /></ClientOnly>
    </Suspense>
  );
}
