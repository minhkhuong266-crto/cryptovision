"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Empty, ErrorBox, Loading, Modal, StatTile } from "@/components/ui";
import { EChart, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { fetchWallet } from "@/data/pro";
import type { WhaleChange } from "@/data/sources";
import { changeClass, fmt, fmtPrice, fmtUsd } from "@/lib/format";
import { useUI } from "@/store/ui";
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const signed = (v: number | null) => (v === null ? "–" : `${v >= 0 ? "+" : "−"}${fmtUsd(Math.abs(v))}`);
const dayTime = (t: number) => new Date(t).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const DIR_VI: Record<string, string> = { "Open Long": "Mở long", "Open Short": "Mở short", "Close Long": "Đóng long", "Close Short": "Đóng short", "Long > Short": "Đảo long sang short", "Short > Long": "Đảo short sang long", Buy: "Mua", Sell: "Bán" };
const spanText = (days: number) => (days < 1 / 24 ? `${fmt(Math.max(1, days * 1440), 0)} phút` : days < 1 ? `${fmt(days * 24, 0)} giờ` : `${fmt(days, 0)} ngày`);
export const CHANGE_LABEL: Record<WhaleChange["kind"], string> = { open: "Mở mới", close: "Đóng hết", add: "Tăng thêm", cut: "Giảm bớt", flip: "Đảo chiều sang" };

/** Hồ sơ một ví Hyperliquid bất kỳ: vị thế, đường tài sản, lãi lỗ, các lệnh gần nhất – đọc thẳng từ chuỗi công khai. */
export function WalletModal({ address, name, onClose }: { address: string; name?: string | null; onClose: () => void }) {
  const theme = useUI((s) => s.theme);
  const q = useQuery({ queryKey: ["wallet", address.toLowerCase()], queryFn: () => fetchWallet(address), staleTime: 60_000, retry: 0 });
  const p = q.data;
  const option = useMemo<EChartsOption | null>(() => {
    if (!p || p.equity.length < 2) return null;
    const line = (n: string, data: [number, number][], color: string) => ({ name: n, type: "line" as const, showSymbol: false, data, lineStyle: { color, width: 1.6 }, itemStyle: { color } });
    return { ...timeChart(theme, (v) => fmtUsd(v), { legend: true, yearOnAxis: true }), series: [line("Giá trị tài khoản", p.equity, "#388BFF"), line("Lãi lỗ lũy kế", p.pnlSeries, "#F5C542")] };
  }, [p, theme]);
  return (
    <Modal open onClose={onClose} wide title={<span>{name ?? "Hồ sơ ví"} <span className="num ml-1 text-xs font-normal text-muted">{short(address)}</span></span>}>
      {q.isError ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : !p ? <Loading rows={8} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="Vốn cả tài khoản" value={fmtUsd(p.accountUsd)} sub={`phần phái sinh ${fmtUsd(p.perpUsd)} · đang mở ${fmtUsd(p.notionalUsd)} vị thế${p.subCount ? ` · chưa gồm ${p.subCount} ví con` : ""}`} />
            <StatTile label="Lãi lỗ 30 ngày" value={signed(p.pnlMonth)} valueClass={changeClass(p.pnlMonth)} sub={p.volMonth ? `giao dịch ${fmtUsd(p.volMonth)}` : null} />
            <StatTile label="Lãi lỗ lũy kế" value={signed(p.pnlAll)} valueClass={changeClass(p.pnlAll)} />
            <StatTile label="Lệnh đóng có lãi" value={p.winRate === null ? "–" : `${fmt(p.winRate, 0)}%`} sub={p.fillCount ? `trong ${fmt(p.fillCount)} lệnh khớp gần nhất${p.fillSpanDays ? ` (${spanText(p.fillSpanDays)})` : ""} · đã chốt ${signed(p.realized)}` : "chưa có lệnh khớp nào"} />
          </div>
          {option && <div className="mt-3"><EChart option={option} height={220} /></div>}
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Vị thế đang mở</div>
              {p.positions.length === 0 ? <Empty text="Ví này không có vị thế phái sinh nào đang mở." /> : p.positions.slice(0, 12).map((x) => (
                <div key={x.coin} className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
                  <span><span className={clsx("font-semibold", x.side === "long" ? "t-up" : "t-down")}>{x.side === "long" ? "Long" : "Short"}</span> {x.coin}{x.leverage ? <span className="text-xs text-muted"> · {fmt(x.leverage, 0)}x</span> : null}<div className="num text-[11px] text-muted">vào {x.entry ? `$${fmtPrice(x.entry)}` : "?"}{x.liq ? ` · thanh lý $${fmtPrice(x.liq)}` : ""}</div></span>
                  <span className="num text-right font-semibold">{fmtUsd(x.usd)}<div className={clsx("text-[11px] font-normal", changeClass(x.pnl))}>{signed(x.pnl)}</div></span>
                </div>
              ))}
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Hay giao dịch coin nào</div>
              {p.topCoins.length === 0 ? <Empty text="Chưa có lệnh khớp nào." /> : p.topCoins.map((c) => (
                <div key={c.coin} className="flex justify-between border-b border-border/60 py-1.5 text-sm last:border-0">
                  <span className="font-semibold">{c.coin} <span className="num text-xs font-normal text-muted">{fmtUsd(c.usd)} đã khớp</span></span>
                  <span className={clsx("num", changeClass(c.pnl))}>{signed(c.pnl)}</span>
                </div>
              ))}
              <div className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Lệnh gần nhất</div>
              <div className="max-h-48 overflow-y-auto">
                {p.fills.slice(0, 20).map((f, i) => (
                  <div key={`${f.t}${f.coin}${i}`} className="grid grid-cols-[5.6rem_1fr_auto] gap-2 border-b border-border/60 py-1 text-xs last:border-0">
                    <span className="num text-muted">{dayTime(f.t)}</span>
                    <span>{DIR_VI[f.dir] ?? f.dir} <span className="font-semibold">{f.coin}</span> <span className="num text-muted">${fmtPrice(f.price)}</span></span>
                    <span className="num">{fmtUsd(f.usd)}{f.closedPnl !== 0 && <span className={clsx("ml-1", changeClass(f.closedPnl))}>{signed(f.closedPnl)}</span>}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-muted">Hyperliquid chỉ trả 2.000 lệnh khớp gần nhất (không tính lệnh giao ngay), nên tỷ lệ có lãi và phần đã chốt chỉ tính trên khoảng đó – với ví giao dịch tự động, khoảng đó có khi chỉ là vài phút. Vốn tính cả phái sinh, coin giao ngay và HYPE đang khóa của đúng địa chỉ này; lãi lỗ thì chỉ của phần phái sinh. Danh sách ví lớn bên ngoài gộp thêm các ví con nên số có thể lớn hơn. Ví có thể còn tài sản ở nơi khác mà ứng dụng không thấy.</p>
        </>
      )}
    </Modal>
  );
}
