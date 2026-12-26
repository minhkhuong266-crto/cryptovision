"use client";

import clsx from "clsx";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { HelpCircle, X } from "lucide-react";
import { changeClass, fmt, fmtPct, GRADE_COLORS, scoreColor, SIDE_COLORS } from "@/lib/format";
import { coinHref } from "@/lib/routes";
import type { Signal } from "@/core/signals";

/* ---------------------------------------------------------------- Card */
export function Card({ title, subtitle, right, children, className, padded = true }: { title?: ReactNode; subtitle?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={clsx("card", className)}>
      {(title || right) && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-3 pb-2">
          <div className="min-w-[10rem] flex-1">
            {title && <h3 className="text-sm font-semibold">{title}</h3>}
            {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
          </div>
          {right && <div className="min-w-0 max-w-full">{right}</div>}
        </header>
      )}
      <div className={clsx(padded && "px-4 pb-4", !title && padded && "pt-4")}>{children}</div>
    </section>
  );
}

/* ---------------------------------------------------------------- PageHeader */
export function PageHeader({ title, desc, right }: { title: string; desc?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
      <div className="min-w-0">
        <h1 className="text-xl md:text-2xl font-bold">{title}</h1>
        {desc && <p className="text-sm text-muted mt-1">{desc}</p>}
      </div>
      {right}
    </div>
  );
}

/* ---------------------------------------------------------------- Badge */
export function Badge({ children, color, className, title }: { children: ReactNode; color?: string; className?: string; title?: string }) {
  return (
    <span title={title} className={clsx("pill whitespace-nowrap", className)} style={color ? { background: `color-mix(in oklab, ${color} 18%, transparent)`, color } : undefined}>
      {children}
    </span>
  );
}

export function SignalBadge({ signal }: { signal: Signal | null | undefined }) {
  if (!signal) return <span className="text-muted">–</span>;
  return <Badge color={SIDE_COLORS[signal.side]} title={signal.reasons.join(" · ")}>{signal.label}</Badge>;
}

export function GradePill({ score, grade }: { score: number; grade: string }) {
  const c = GRADE_COLORS[grade] ?? scoreColor(score);
  return (
    <span className="pill num font-semibold whitespace-nowrap" style={{ background: `color-mix(in oklab, ${c} 20%, transparent)`, color: c }}>
      {fmt(score, 0)} · {grade}
    </span>
  );
}

export function Chg({ value, digits = 2 }: { value: number | null | undefined; digits?: number }) {
  return <span className={clsx("num", changeClass(value))}>{fmtPct(value, digits)}</span>;
}

/* ---------------------------------------------------------------- StatTile */
export function StatTile({ label, value, sub, valueClass, color, children }: { label: ReactNode; value: ReactNode; sub?: ReactNode; valueClass?: string; color?: string; children?: ReactNode }) {
  return (
    <div className="card px-4 py-3 min-w-0">
      <div className="text-xs text-muted leading-tight">{label}</div>
      <div className={clsx("text-lg xl:text-xl font-semibold num mt-0.5 leading-tight break-words", valueClass)} style={color ? { color } : undefined}>
        {value}
      </div>
      {sub && <div className="text-xs text-muted mt-0.5 leading-tight">{sub}</div>}
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- ScoreBar */
export function ScoreBar({ value, max = 100, color, height = 6 }: { value: number; max?: number; color?: string; height?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="w-full rounded-full bg-card-2" style={{ height }}>
      <div className="rounded-full" style={{ width: `${pct}%`, height, background: color ?? scoreColor(pct) }} />
    </div>
  );
}

/* ---------------------------------------------------------------- Tabs */
export function Tabs<T extends string>({ tabs, value, onChange, className }: { tabs: { key: T; label: ReactNode }[]; value: T; onChange: (k: T) => void; className?: string }) {
  return (
    <div className={clsx("flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border", className)}>
      {tabs.map((t) => (
        <button key={t.key} onClick={() => onChange(t.key)} className={clsx("px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors", value === t.key ? "border-brand text-text font-semibold" : "border-transparent text-muted hover:text-text")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- Skeleton / Empty / Error */
export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("skeleton", className ?? "h-5 w-full")} />;
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={clsx("h-5", i % 3 === 0 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}

export function Empty({ text = "Chưa có dữ liệu" }: { text?: ReactNode }) {
  return <div className="text-sm text-muted py-6 text-center">{text}</div>;
}

export function ErrorBox({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-down/40 bg-down/10 text-down text-sm px-3 py-2">
      <span>Không lấy được dữ liệu – {msg}</span>
      {onRetry && <button className="btn-ghost !py-1 text-xs" onClick={onRetry}>Thử lại</button>}
    </div>
  );
}

/* ---------------------------------------------------------------- Explain */
const TERMS: Record<string, string> = {
  "Sức khỏe thị trường": "Điểm 0–100 gộp từ xu hướng Bitcoin, độ rộng thị trường, dòng tiền, phái sinh, tâm lý và biến động. Tính theo luật cố định.",
  Funding: "Phí mà bên mua (long) trả cho bên bán (short) mỗi 8 giờ trên hợp đồng vĩnh cửu. Dương cao nghĩa là bên mua đang dùng đòn bẩy nhiều; âm nghĩa là bên bán đang trả phí.",
  "Vị thế mở": "Tổng giá trị các hợp đồng phái sinh chưa đóng (open interest). Tăng cùng giá là có tiền mới vào theo xu hướng.",
  "Giao ngay": "Giá mua bán coin thật (spot) trên Binance. Coin không có giao ngay trên Binance thì hiện giá chỉ số gộp từ nhiều sàn, chữ mờ hơn.",
  "Chênh lệch future": "Giá hợp đồng future so với giá giao ngay. Dương là future đắt hơn (người mua chấp nhận trả thêm để dùng đòn bẩy), âm là future rẻ hơn (bên bán khống đang lấn át).",
  CVD: "Cộng dồn (mua chủ động − bán chủ động). Đường đi lên là người mua chấp nhận khớp ngay giá chào bán nhiều hơn. So CVD giao ngay với CVD future để biết giá được đẩy bởi tiền thật hay bởi đòn bẩy.",
  POC: "Point of Control – mức giá có giá trị giao dịch lớn nhất trong khoảng đang xem. Giá hay quay lại mức này và thường chững lại khi chạm nó.",
  "Lệnh thanh lý": "Sàn tự đóng vị thế đòn bẩy khi tiền ký quỹ không còn đủ. Lệnh long bị thanh lý là sàn bán ra, lệnh short bị thanh lý là sàn mua vào – nên thanh lý dồn dập thường đẩy giá đi nhanh hơn.",
  "Biến động kỳ vọng": "Mức biến động một năm mà giá quyền chọn đang ngầm định (IV), tính bằng %. Chia cho 19 thì ra gần đúng mức dao động một ngày mà thị trường đang chờ đợi.",
  "Sổ lệnh": "Các lệnh mua và bán đang chờ khớp. Bên nào dày hơn ở gần giá hiện tại thì giá khó đi xuyên qua phía đó hơn; lệnh chờ có thể bị rút bất cứ lúc nào.",
  "Max pain": "Mức giá mà tại ngày đáo hạn tổng số tiền người mua quyền chọn nhận được là ít nhất. Giá hay bị hút về gần mức này khi sát ngày đáo hạn, nhưng không phải lúc nào cũng vậy.",
  "Put/Call": "Tỷ lệ quyền chọn bán so với quyền chọn mua. Trên 1 là thị trường mua bảo hiểm giảm giá nhiều hơn đặt cược tăng.",
  Gamma: "Ước tính lượng mua bán mà nhà tạo lập thị trường quyền chọn phải thực hiện khi giá đổi 1%. Vùng dương thường kìm biến động, vùng âm thường khuếch đại biến động. Giả định nhà tạo lập bán quyền chọn mua và mua quyền chọn bán cho khách.",
  "Kỳ hạn": "Giá hợp đồng future có ngày đáo hạn so với giá giao ngay, quy ra % mỗi năm. Dương cao là thị trường sẵn sàng trả nhiều để giữ vị thế mua.",
  "Coinbase premium": "Giá Bitcoin trên Coinbase (USD, nhà đầu tư Mỹ) so với Binance (USDT). Dương là phía Mỹ đang mua mạnh hơn.",
  "Kimchi premium": "Giá Bitcoin trên Upbit (Hàn Quốc) quy ra USDT so với Binance. Dương cao là nhà đầu tư nhỏ lẻ Hàn Quốc đang hưng phấn.",
  "Dòng tiền ra vào sàn": "Lượng coin nạp vào trừ lượng rút khỏi các sàn tập trung mỗi ngày (Coin Metrics). Nạp ròng lớn thường là chuẩn bị bán; rút ròng là mang về ví cất giữ.",
  "Dự trữ trên sàn": "Tổng số coin đang nằm trên các sàn tập trung. Giảm dần là nguồn cung sẵn sàng bán ít đi.",
  "Giá thực hiện": "Giá vốn bình quân của mọi đồng coin đang lưu hành, tính theo giá lúc mỗi đồng di chuyển lần cuối. Giá thị trường dưới mức này nghĩa là phần lớn người giữ đang lỗ.",
  Puell: "Doanh thu của thợ đào hôm nay chia cho trung bình 365 ngày. Dưới 0,5 trong lịch sử thường gần đáy (thợ đào kiệt sức), trên 4 thường gần đỉnh.",
  Mayer: "Giá Bitcoin chia cho đường trung bình 200 ngày. Dưới 0,8 là rẻ so với xu hướng dài hạn, trên 2,4 trong lịch sử là quá nóng.",
  "Pi Cycle": "So đường trung bình 111 ngày với 2 lần đường trung bình 350 ngày. Ba đỉnh chu kỳ trước, đường 111 ngày cắt lên trên đúng vài ngày quanh đỉnh.",
  "P/F": "Vốn hóa chia cho tổng phí người dùng trả trong một năm (quy từ 30 ngày gần nhất). Càng thấp là giá càng rẻ so với mức sử dụng thật.",
  "P/S": "Vốn hóa chia cho doanh thu giao thức giữ lại trong một năm (quy từ 30 ngày gần nhất). Giống P/S của cổ phiếu.",
  "Sụt giảm lớn nhất": "Cú lỗ sâu nhất tính từ một đỉnh lãi trước đó, so với giá trị tài khoản lúc ở đỉnh, trong 30 ngày qua. Ước tính từ vài chục điểm dữ liệu nên cú sụt chớp nhoáng có thể không thấy. Trader lãi nhiều mà từng sụt sâu là đang đánh liều.",
  "Đòn bẩy đang dùng": "Tổng giá trị các vị thế đang mở chia cho giá trị tài khoản. 3x nghĩa là giá đi ngược 33% thì hết tài khoản; 20x thì chỉ cần 5%.",
  "Từ lúc theo dõi": "Lãi lỗ của trader tính từ lúc ứng dụng đưa họ vào nhóm, không tính tiền nạp rút. Đây là con số duy nhất không bị chọn lọc: lúc vào nhóm ai cũng đang lãi, còn sau đó thì chưa biết.",
  "Long/Short": "Tỷ lệ số tài khoản đang mua so với đang bán trên Binance. Quá lệch một phía thường là dấu hiệu đám đông đã đặt cược xong.",
  MVRV: "Vốn hóa thị trường chia cho vốn hóa thực hiện (giá vốn bình quân của mọi đồng Bitcoin). Dưới 1 là giá thấp hơn giá vốn toàn mạng; trên 3,2 trong lịch sử thường gần đỉnh.",
  DVOL: "Chỉ số biến động kỳ vọng 30 ngày của Bitcoin tính từ giá quyền chọn trên Deribit, theo % mỗi năm.",
  Radar: "Điểm 0–100 đo mức sẵn sàng bùng nổ: nền giá chặt, biến động co hẹp, sát đỉnh nền, mạnh hơn Bitcoin.",
  "Điểm": "Điểm 0–100 từ 6 tiêu chí: xu hướng giá, động lượng so với Bitcoin, dòng tiền, phái sinh, thanh khoản, mức an toàn.",
  "So với BTC": "Lợi suất của coin trừ lợi suất của Bitcoin trong cùng khoảng thời gian, tính bằng điểm %.",
  "Thanh lý": "Khi giá chạm mức này, sàn tự đóng vị thế đòn bẩy. Vùng dày thanh lý dễ hút giá. Số ở đây là ước tính bằng mô hình, không phải lệnh thật.",
  RSI: "Chỉ báo động lượng 0–100; trên 70 là quá mua, dưới 30 là quá bán.",
  "Sợ hãi và Tham lam": "Chỉ số tâm lý 0–100 của alternative.me: thấp là sợ hãi, cao là tham lam.",
  "Độ thống trị BTC": "Tỷ trọng vốn hóa của Bitcoin trong toàn thị trường. Tăng thường là tiền rút khỏi coin nhỏ về Bitcoin.",
};

export function Explain({ term, children }: { term: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const text = TERMS[term];
  return (
    <span className="inline-flex items-center gap-1">
      {children ?? term}
      {text && (
        <span className="relative normal-case tracking-normal font-normal">
          <button type="button" className="text-muted hover:text-brand align-middle" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }} aria-label={`Giải thích ${term}`}>
            <HelpCircle size={13} />
          </button>
          {open && (
            <span className="absolute z-30 left-0 top-5 w-64 max-w-[70vw] whitespace-normal rounded-lg border border-border bg-card p-2 text-xs text-text shadow-xl" onClick={(e) => e.stopPropagation()}>
              <span className="flex justify-between gap-2">
                <b>{term}</b>
                <button onClick={() => setOpen(false)} aria-label="Đóng">
                  <X size={12} />
                </button>
              </span>
              <span className="block mt-1 text-muted">{text}</span>
            </span>
          )}
        </span>
      )}
    </span>
  );
}

/* ---------------------------------------------------------------- Modal */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className={clsx("card w-full max-h-[90vh] overflow-auto", wide ? "max-w-3xl" : "max-w-lg")} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <h3 className="font-semibold">{title}</h3>
          <button onClick={onClose} className="text-muted hover:text-text" aria-label="Đóng">
            <X size={18} />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- CoinLink */
export function CoinLink({ base, name, className }: { base: string; name?: string | null; className?: string }) {
  return (
    <Link href={coinHref(base)} className={clsx("inline-flex min-w-0 items-baseline gap-1.5 hover:underline", className)}>
      <span className="font-semibold text-brand">{base}</span>
      {name && <span className="truncate text-xs text-muted max-w-[9rem]">{name}</span>}
    </Link>
  );
}

/* ---------------------------------------------------------------- DataTable */
export type Column<T> = { key: string; label: ReactNode; render?: (row: T) => ReactNode; sortValue?: (row: T) => number | string | null | undefined; align?: "left" | "right"; className?: string };

export function DataTable<T>({ rows, columns, rowKey, defaultSort, defaultDesc = true, pageSize = 50, compact, onRowClick }: { rows: T[]; columns: Column<T>[]; rowKey: (r: T) => string; defaultSort?: string; defaultDesc?: boolean; pageSize?: number; compact?: boolean; onRowClick?: (r: T) => void }) {
  const [sort, setSort] = useState<string | undefined>(defaultSort);
  const [desc, setDesc] = useState(defaultDesc);
  const [page, setPage] = useState(0);
  const col = columns.find((c) => c.key === sort);
  const sorted = [...rows];
  if (col?.sortValue) {
    const sv = col.sortValue;
    sorted.sort((a, b) => {
      const va = sv(a), vb = sv(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb));
      return desc ? -c : c;
    });
  }
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const cur = Math.min(page, pages - 1);
  const slice = sorted.slice(cur * pageSize, (cur + 1) * pageSize);
  return (
    <div className="overflow-x-auto">
      <table className={clsx("table-base", compact && "[&_td]:py-1.5 [&_th]:py-1.5")}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={clsx(c.align === "right" && "text-right", c.sortValue && "cursor-pointer select-none", c.className)} onClick={c.sortValue ? () => { if (sort === c.key) setDesc(!desc); else { setSort(c.key); setDesc(true); } setPage(0); } : undefined}>
                {c.label}
                {sort === c.key && <span className="ml-1 text-brand">{desc ? "▼" : "▲"}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slice.map((r) => (
            <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? "cursor-pointer" : undefined}>
              {columns.map((c) => (
                <td key={c.key} className={clsx(c.align === "right" && "text-right num", c.className)}>
                  {c.render ? c.render(r) : "–"}
                </td>
              ))}
            </tr>
          ))}
          {slice.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="text-center text-muted py-6">Không có coin nào khớp</td>
            </tr>
          )}
        </tbody>
      </table>
      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 py-2 text-xs text-muted">
          <button className="btn-ghost !py-0.5" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Trước</button>
          <span>Trang {cur + 1}/{pages}</span>
          <button className="btn-ghost !py-0.5" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Sau</button>
        </div>
      )}
    </div>
  );
}
