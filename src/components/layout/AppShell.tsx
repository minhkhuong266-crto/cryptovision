"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Bell, ChevronLeft, ChevronRight, Moon, RefreshCw, Search, Smartphone, Sun, X } from "lucide-react";
import { NAV } from "@/lib/nav";
import { BARE_ROUTES, cleanPath, coinHref } from "@/lib/routes";
import { APP_NAME, withBase } from "@/lib/config";
import { fmtAgo, fmtFunding, fmtPrice } from "@/lib/format";
import { useUI } from "@/store/ui";
import { ALERT_LABELS, useLocal, type Alert } from "@/store/local";
import { useLoadProgress, useRows, useSymbols, type LiveRow } from "@/data/market";
import { useMounted } from "@/lib/useMounted";
import { InstallBanner, OfflineBar, PwaRegister } from "@/components/pwa/InstallBanner";
import { LiveBadge, UniverseStream } from "@/components/live";
import { liveTick, useLiveVersion } from "@/data/stream";

const isActive = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = cleanPath(usePathname());
  if (BARE_ROUTES.includes(path)) {
    return (
      <>
        <PwaRegister />
        {children}
      </>
    );
  }
  return <Shell path={path}>{children}</Shell>;
}

/** Thông báo của hệ điều hành (nếu người dùng đã cho phép). iOS chỉ nhận qua service worker; không được thì đã có chấm đỏ trong ứng dụng. */
async function notify(title: string, body: string) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const icon = withBase("/icons/icon-192.png");
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon });
    else new Notification(title, { body, icon });
  } catch {
    /* bỏ qua */
  }
}

/** So các cảnh báo đang chờ với số liệu mới nhất (giá lấy từ luồng trực tiếp nếu có); khớp thì đánh dấu và báo. Chỉ chạy khi ứng dụng đang mở. */
function AlertWatcher({ rows }: { rows: LiveRow[] }) {
  const tick = useLiveVersion();
  const alerts = useLocal((s) => s.alerts);
  const fire = useLocal((s) => s.fireAlert);
  useEffect(() => {
    if (!rows.length) return;
    const by = new Map(rows.map((r) => [r.base, r]));
    for (const a of alerts) {
      if (a.firedAt) continue;
      const r = by.get(a.base);
      if (!r) continue;
      const cur = a.kind.startsWith("price") ? liveTick("fut", r.symbol)?.c ?? r.price : a.kind.startsWith("funding") ? (r.d.funding === null ? null : r.d.funding * 100) : r.rating.score;
      if (cur === null) continue;
      if (a.kind.endsWith("above") ? cur >= a.value : cur <= a.value) {
        fire(a.id, cur);
        void notify(`${APP_NAME}: ${a.base}`, `${ALERT_LABELS[a.kind].replace(" (%)", "")} ${alertValueText(a, a.value)} – hiện tại ${alertValueText(a, cur)}`);
      }
    }
  }, [rows, alerts, fire, tick]);
  return null;
}

export const alertValueText = (a: Alert, v: number) => (a.kind.startsWith("price") ? `$${fmtPrice(v)}` : a.kind.startsWith("funding") ? fmtFunding(v / 100) : v.toFixed(0));

function Shell({ path, children }: { path: string; children: React.ReactNode }) {
  const { collapsed, toggleCollapsed, theme, toggleTheme } = useUI();
  const mounted = useMounted();
  const { rows, state } = useRows();
  const progress = useLoadProgress();
  const unseen = useLocal((s) => s.alerts.filter((a) => a.firedAt && !a.seen).length);

  return (
    <div className="flex min-h-[100dvh]">
      <PwaRegister />
      <UniverseStream rows={rows} />
      <AlertWatcher rows={rows} />
      {/* Sidebar (máy tính) */}
      <aside className={clsx("hidden md:flex flex-col bg-nav border-r border-border sticky top-0 h-screen transition-all", collapsed ? "w-16" : "w-60")}>
        <div className="flex items-center gap-2 px-3 h-14 border-b border-border">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={withBase("/icons/icon-192.png")} alt="" width={32} height={32} className="rounded-lg" />
          {!collapsed && (
            <div className="leading-tight">
              <div className="font-bold text-sm">{APP_NAME}</div>
              <div className="text-[10px] text-muted">Dữ liệu công khai · Tính trên máy bạn</div>
            </div>
          )}
        </div>
        <nav className="flex-1 overflow-y-auto py-2">
          {NAV.map((n) => {
            const Icon = n.icon;
            return (
              <Link key={n.href} href={n.href} title={`${n.label} – ${n.desc}`} className={clsx("flex items-center gap-3 mx-2 px-2.5 py-2 rounded-lg text-sm mb-0.5 transition-colors", isActive(n.href, path) ? "bg-brand/15 text-brand font-semibold" : "text-muted hover:text-text hover:bg-card-2")}>
                <Icon size={18} className="shrink-0" />
                {!collapsed && <span className="truncate">{n.label}</span>}
              </Link>
            );
          })}
          <Link href="/install" title="Cài lên điện thoại" className="flex items-center gap-3 mx-2 px-2.5 py-2 rounded-lg text-sm text-muted hover:text-text hover:bg-card-2">
            <Smartphone size={18} className="shrink-0" />
            {!collapsed && <span className="truncate">Cài lên điện thoại</span>}
          </Link>
        </nav>
        <button onClick={toggleCollapsed} className="h-10 border-t border-border text-muted hover:text-text grid place-items-center" aria-label={collapsed ? "Mở rộng menu" : "Thu gọn menu"}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Topbar: chừa phần tai thỏ / thanh trạng thái khi chạy toàn màn hình trên iPhone */}
        <header className="sticky top-0 z-40 bg-nav/90 backdrop-blur border-b border-border safe-top">
          <div className="h-14 flex items-center gap-2 px-3 md:px-4 safe-x">
            <Link href="/" className="md:hidden shrink-0" aria-label="Trang tổng quan">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={withBase("/icons/icon-192.png")} alt="" width={30} height={30} className="rounded-lg" />
            </Link>
            <CoinSearch className="min-w-0 flex-1" />
            <div className="ml-auto flex shrink-0 items-center gap-1.5 md:gap-2">
              {mounted && <LiveBadge />}
              {mounted && (
                <button className="btn-ghost !px-2 text-xs text-muted" onClick={() => void state.refetch()} disabled={state.isFetching} title={state.data ? `Bảng điểm tính lúc ${new Date(state.data.asOf).toLocaleTimeString("vi-VN")}. Bấm để tính lại.` : "Tải dữ liệu"}>
                  <RefreshCw size={14} className={clsx(state.isFetching && "animate-spin")} />
                  <span className="max-sm:hidden whitespace-nowrap">
                    {state.isFetching && progress.total ? `Đang tải ${progress.done}/${progress.total}` : state.data ? fmtAgo(state.data.asOf) : "Chưa có dữ liệu"}
                  </span>
                </button>
              )}
              <button className="btn-ghost !px-2" onClick={toggleTheme} title="Đổi giao diện sáng/tối" aria-label="Đổi giao diện sáng/tối">
                {mounted && theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <Link href="/portfolio?tab=alerts" className="btn-ghost !px-2 relative" title="Cảnh báo" aria-label="Cảnh báo">
                <Bell size={16} />
                {mounted && unseen > 0 && <span className="absolute -top-1 -right-1 h-4 min-w-4 px-1 rounded-full bg-down text-white text-[10px] grid place-items-center">{unseen}</span>}
              </Link>
            </div>
          </div>
          <OfflineBar />
          {mounted && state.isFetching && progress.total > 0 && (
            <div className="h-0.5 bg-card-2" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
              <div className="h-0.5 bg-brand transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
          )}
        </header>

        <main className="flex-1 p-3 md:p-5 max-w-[1600px] w-full mx-auto pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-5 safe-x">{children}</main>

        {/* Thanh dưới (điện thoại) */}
        <div className="md:hidden fixed bottom-0 inset-x-0 z-40">
          <InstallBanner />
          <nav className="bg-nav border-t border-border grid grid-cols-6 safe-bottom" aria-label="Điều hướng chính">
            {NAV.filter((n) => n.mobile).map((n) => {
              const Icon = n.icon;
              return (
                <Link key={n.href} href={n.href} className={clsx("flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] leading-tight whitespace-nowrap", isActive(n.href, path) ? "text-brand" : "text-muted")}>
                  <Icon size={20} />
                  {n.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="hidden md:block fixed bottom-4 right-4 z-40 w-96 max-w-[calc(100vw-2rem)]"><InstallBanner /></div>
      </div>
    </div>
  );
}

/** Ô tìm coin: gợi ý từ nhóm đã chấm điểm trước, rồi tới mọi hợp đồng crypto của Binance. */
export function CoinSearch({ onPick, placeholder = "Tìm coin (BTC, SOL...)", className }: { onPick?: (base: string) => void; placeholder?: string; className?: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const { rows } = useRows();
  const symbols = useSymbols();
  const hits = useMemo(() => {
    if (!q) return [];
    const scored = rows.filter((r) => r.base.includes(q) || (r.name ?? "").toUpperCase().includes(q)).map((r) => ({ base: r.base, name: r.name ?? r.sector }));
    const seen = new Set(scored.map((s) => s.base));
    const others = (symbols.data ?? []).filter((b) => b.includes(q) && !seen.has(b)).map((b) => ({ base: b, name: "chưa chấm điểm" }));
    const rank = (b: string) => (b === q ? 0 : b.startsWith(q) ? 1 : 2);
    return [...scored, ...others].sort((a, b) => rank(a.base) - rank(b.base)).slice(0, 8);
  }, [q, rows, symbols.data]);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);
  const pick = (base: string) => {
    setOpen(false);
    setQ("");
    if (onPick) onPick(base);
    else router.push(coinHref(base));
  };
  return (
    <div ref={box} className={clsx("relative w-full max-w-xs", className)}>
      <div className="flex items-center gap-2 input !py-1.5">
        <Search size={14} className="text-muted shrink-0" />
        <input value={q} onChange={(e) => { setQ(e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, "")); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) pick(hits[0].base); }} placeholder={placeholder} aria-label="Tìm coin" autoCapitalize="characters" autoCorrect="off" spellCheck={false} enterKeyHint="search" className="bg-transparent outline-none w-full min-w-0 text-sm" />
        {q && <button onClick={() => setQ("")} aria-label="Xóa ô tìm" className="text-muted"><X size={14} /></button>}
      </div>
      {open && q && (
        <div className="absolute top-full mt-1 w-full card overflow-hidden shadow-xl z-50">
          {hits.map((it) => (
            <button key={it.base} onClick={() => pick(it.base)} className="w-full text-left px-3 py-2 text-sm hover:bg-card-2 flex justify-between gap-2">
              <span className="font-semibold">{it.base}</span>
              <span className="text-muted truncate">{it.name}</span>
            </button>
          ))}
          {hits.length === 0 && <div className="px-3 py-2 text-sm text-muted">Binance không có hợp đồng crypto nào khớp “{q}”.</div>}
        </div>
      )}
    </div>
  );
}
