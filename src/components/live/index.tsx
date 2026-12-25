"use client";

/**
 * Các ô hiển thị giá nhảy theo luồng trực tiếp. Mỗi ô tự vẽ lại mỗi giây, nên bảng và trang chứa nó không phải vẽ lại theo.
 */
import clsx from "clsx";
import { Chg } from "@/components/ui";
import { fmtPct, fmtPrice } from "@/lib/format";
import type { LiveRow } from "@/data/market";
import { liveTick, setLiveEnabled, useLiveStatus, useLiveVersion, useStream, type Venue } from "@/data/stream";

const flash = (d: number | undefined) => (d === 1 ? "tick-up" : d === -1 ? "tick-down" : undefined);

/** Giá mới nhất của một mã trên luồng trực tiếp; chưa có luồng thì hiện số dự phòng. */
export function LivePrice({ symbol, fallback, venue = "fut", mult = 1, className }: { symbol: string | null; fallback: number | null | undefined; venue?: Venue; mult?: number; className?: string }) {
  useLiveVersion();
  const t = symbol ? liveTick(venue, symbol) : undefined;
  const v = t ? t.c * mult : fallback;
  if (v === null || v === undefined) return <span className={clsx("text-muted", className)}>–</span>;
  return <span key={t ? t.c : "tĩnh"} className={clsx("num", flash(t?.d), className)}>${fmtPrice(v)}</span>;
}

/** Thay đổi 24 giờ tính từ luồng trực tiếp của hợp đồng future. */
export function LiveChg({ symbol, fallback, digits = 2 }: { symbol: string; fallback: number | null | undefined; digits?: number }) {
  useLiveVersion();
  const t = liveTick("fut", symbol);
  return <Chg value={t && t.o > 0 ? (t.c / t.o - 1) * 100 : fallback} digits={digits} />;
}

/** Cặp giá future – giao ngay mới nhất của một coin (vẽ lại mỗi giây). */
export function useLivePair(row: LiveRow) {
  useLiveVersion();
  const lf = liveTick("fut", row.symbol);
  const ls = row.spotSymbol ? liveTick("spot", row.spotSymbol) : undefined;
  const price = lf?.c ?? row.price;
  const spot = ls ? ls.c * row.spotMult : row.spot;
  return {
    price, spot, dir: lf?.d ?? 0, spotDir: ls?.d ?? 0, isLive: !!lf,
    chg24h: lf && lf.o > 0 ? (lf.c / lf.o - 1) * 100 : row.chg24h,
    vol24h: lf?.q ?? row.vol24h,
    basis: spot ? (price / spot - 1) * 100 : null,
  };
}

export function LiveSpot({ row, className }: { row: LiveRow; className?: string }) {
  const p = useLivePair(row);
  if (p.spot === null) return <span className="text-muted">–</span>;
  return <span key={p.spot} className={clsx("num", flash(p.spotDir), row.spotSrc === "index" && "text-muted", className)} title={row.spotSrc === "index" ? "Coin này không có giao ngay trên Binance – đây là giá chỉ số gộp từ nhiều sàn" : "Giá giao ngay trên Binance"}>${fmtPrice(p.spot)}</span>;
}

/** Chênh lệch future so với giao ngay. Dưới 0,05% coi như bằng nhau. */
export function LiveBasis({ row }: { row: LiveRow }) {
  const p = useLivePair(row);
  if (p.basis === null) return <span className="text-muted">–</span>;
  return <span className={clsx("num", Math.abs(p.basis) < 0.05 ? "text-muted" : p.basis > 0 ? "text-up" : "text-down")}>{fmtPct(p.basis, 2)}</span>;
}

/** Dòng giá lớn ở đầu trang coin: giá future, % 24 giờ, giá giao ngay và chênh lệch. */
export function CoinLivePrice({ row }: { row: LiveRow }) {
  const p = useLivePair(row);
  useStream("fut", [`${row.symbol.toLowerCase()}@miniTicker`]);
  useStream("spot", row.spotSymbol ? [`${row.spotSymbol.toLowerCase()}@miniTicker`] : []);
  const st = useLiveStatus();
  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span key={p.price} className={clsx("text-2xl md:text-3xl font-semibold num", flash(p.dir))}>${fmtPrice(p.price)}</span>
        <span className="text-base"><Chg value={p.chg24h} /></span>
        <span className="text-xs text-muted">future (hợp đồng vĩnh cửu Binance) · 24 giờ{p.isLive ? " · trực tiếp" : st.enabled ? "" : " · cập nhật 30 giây một lần"}</span>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
        <span className="text-muted">{row.spotSrc === "index" ? "Giá chỉ số (nhiều sàn)" : "Giao ngay"}</span>
        {p.spot !== null ? <span key={p.spot} className={clsx("font-semibold num", flash(p.spotDir))}>${fmtPrice(p.spot)}</span> : <span className="text-muted">–</span>}
        {p.basis !== null && (
          <span className="text-xs text-muted">
            future {Math.abs(p.basis) < 0.005 ? "bằng giao ngay" : p.basis > 0 ? "đắt hơn" : "rẻ hơn"}{" "}
            {Math.abs(p.basis) >= 0.005 && <span className={clsx("num", p.basis > 0 ? "text-up" : "text-down")}>{fmtPct(Math.abs(p.basis), 2).replace("+", "")}</span>}
          </span>
        )}
        {row.spotMult > 1 && row.spotSrc === "binance" && <span className="text-xs text-muted">· 1 hợp đồng = {row.spotMult.toLocaleString("vi-VN")} coin, giá giao ngay đã nhân tương ứng</span>}
      </div>
    </div>
  );
}

/** Đăng ký luồng giá cho cả nhóm coin đang được chấm điểm (không vẽ gì). */
export function UniverseStream({ rows }: { rows: LiveRow[] }) {
  useStream("fut", rows.map((r) => `${r.symbol.toLowerCase()}@miniTicker`));
  useStream("spot", rows.filter((r) => r.spotSymbol).map((r) => `${(r.spotSymbol as string).toLowerCase()}@miniTicker`));
  return null;
}

/** Nút trạng thái luồng trực tiếp trên thanh trên cùng; bấm để bật/tắt. */
export function LiveBadge() {
  const s = useLiveStatus();
  const live = s.enabled && s.fut === "live";
  const connecting = s.enabled && !live && (s.fut === "connecting" || s.spot === "connecting");
  const label = !s.enabled ? "Trực tiếp: tắt" : live ? "Trực tiếp" : connecting ? "Đang nối…" : "Trực tiếp";
  const title = !s.enabled
    ? "Giá đang cập nhật 30 giây một lần. Bấm để bật giá trực tiếp từng giây."
    : `Giá future ${s.fut === "live" ? "đang nhảy trực tiếp" : "đang nối"}, giá giao ngay ${s.spot === "live" ? "đang nhảy trực tiếp" : s.spot === "connecting" ? "đang nối" : "chưa nối"} (luồng công khai của Binance). Bấm để tắt nếu muốn tiết kiệm dữ liệu di động.`;
  return (
    <button className="btn-ghost !px-2 text-xs" onClick={() => setLiveEnabled(!s.enabled)} title={title} aria-label={title} aria-pressed={s.enabled}>
      <span className={clsx("inline-block h-2 w-2 rounded-full", live ? "bg-up animate-pulse" : connecting ? "bg-ref" : "bg-muted")} />
      <span className={clsx("max-sm:hidden whitespace-nowrap", live ? "text-up" : "text-muted")}>{label}</span>
    </button>
  );
}
