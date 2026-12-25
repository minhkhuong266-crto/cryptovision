"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, RotateCcw, Trash2, Upload } from "lucide-react";
import { Badge, Card, Chg, CoinLink, Empty, GradePill, Loading, PageHeader, SignalBadge, StatTile, Tabs } from "@/components/ui";
import { alertValueText } from "@/components/layout/AppShell";
import { useLive, useRows, useSymbols } from "@/data/market";
import { fmt, fmtFunding, fmtPct, fmtPrice, fmtTime, fmtUsd } from "@/lib/format";
import { ALERT_LABELS, useLocal, type AlertKind } from "@/store/local";
import { ClientOnly } from "@/lib/useMounted";

type TabKey = "holdings" | "watch" | "alerts" | "backup";
const TABS: { key: TabKey; label: string }[] = [{ key: "holdings", label: "Danh mục" }, { key: "watch", label: "Theo dõi" }, { key: "alerts", label: "Cảnh báo" }, { key: "backup", label: "Sao lưu" }];
const parseNum = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

function CoinInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const symbols = useSymbols();
  return (
    <>
      <input className="input" list="cv-coins" value={value} onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="Mã coin, ví dụ BTC" aria-label="Mã coin" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
      <datalist id="cv-coins">{(symbols.data ?? []).map((b) => <option key={b} value={b} />)}</datalist>
    </>
  );
}

function usePrices() {
  const { rows } = useRows();
  const { tickers } = useLive();
  const byBase = useMemo(() => new Map(rows.map((r) => [r.base, r])), [rows]);
  const price = (base: string) => byBase.get(base)?.price ?? tickers?.get(`${base}USDT`)?.price ?? null;
  return { byBase, price, known: (base: string) => byBase.has(base) || !!tickers?.has(`${base}USDT`), ready: !!tickers || rows.length > 0 };
}

function HoldingsTab({ prefill }: { prefill: string }) {
  const { holdings, addHolding, removeHolding } = useLocal();
  const { byBase, price, known, ready } = usePrices();
  const [coin, setCoin] = useState(prefill), [qty, setQty] = useState(""), [cost, setCost] = useState(""), [err, setErr] = useState("");
  const add = () => {
    const q = parseNum(qty), c = parseNum(cost);
    if (!coin) return setErr("Chưa nhập mã coin.");
    if (ready && !known(coin)) return setErr(`Binance không có hợp đồng ${coin}USDT nên ứng dụng không lấy được giá coin này.`);
    if (!(q > 0)) return setErr("Số lượng phải lớn hơn 0.");
    if (!(c >= 0) || Number.isNaN(c)) return setErr("Giá vốn chưa hợp lệ.");
    addHolding({ base: coin, qty: q, cost: c });
    setCoin(""); setQty(""); setCost(""); setErr("");
  };
  const lines = holdings.map((h) => {
    const p = price(h.base), value = p === null ? null : p * h.qty, paid = h.cost * h.qty;
    return { ...h, p, value, paid, pnl: value === null ? null : value - paid, row: byBase.get(h.base) };
  });
  const total = lines.reduce((s, l) => s + (l.value ?? 0), 0), paid = lines.reduce((s, l) => s + (l.value === null ? 0 : l.paid), 0);
  const biggest = [...lines].sort((a, b) => (b.value ?? 0) - (a.value ?? 0))[0];
  const notes: string[] = [];
  if (biggest?.value && total > 0 && biggest.value / total > 0.4 && lines.length > 1) notes.push(`${biggest.base} chiếm ${fmt((biggest.value / total) * 100, 0)}% danh mục – tập trung cao.`);
  for (const l of lines) if (l.row?.signal?.side === "risk") notes.push(`${l.base}: ${l.row.signal.label.toLowerCase()} (${l.row.signal.reasons[0]}).`);
  const weak = lines.filter((l) => l.row && l.row.rating.score < 45);
  if (weak.length) notes.push(`Điểm dưới 45: ${weak.map((l) => l.base).join(", ")}.`);

  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Giá trị hiện tại" value={lines.length ? fmtUsd(total) : "–"} />
        <StatTile label="Tiền vốn" value={lines.length ? fmtUsd(paid) : "–"} />
        <StatTile label="Lãi/lỗ chưa chốt" value={lines.length ? fmtUsd(total - paid) : "–"} valueClass={total - paid >= 0 ? "t-up" : "t-down"} sub={paid > 0 ? fmtPct((total / paid - 1) * 100) : null} />
        <StatTile label="Số khoản" value={lines.length} />
      </div>
      <Card className="mt-3" title="Thêm khoản nắm giữ" subtitle="Chỉ lưu trên máy này. Ứng dụng không kết nối sàn hay ví, không đặt lệnh.">
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <CoinInput value={coin} onChange={setCoin} />
          <input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Số lượng" aria-label="Số lượng" />
          <input className="input" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="Giá vốn mỗi coin (USD)" aria-label="Giá vốn mỗi coin (USD)" />
          <button className="btn-primary" onClick={add}>Thêm</button>
        </div>
        {err && <p className="mt-2 text-sm t-down">{err}</p>}
      </Card>
      <Card className="mt-3" padded={false} title="Các khoản đang giữ">
        {lines.length === 0 ? <Empty text="Chưa có khoản nào. Nhập coin, số lượng và giá vốn ở trên để theo dõi lãi lỗ." /> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Coin</th><th className="text-right">Số lượng</th><th className="text-right">Giá vốn</th><th className="text-right">Giá hiện tại</th><th className="text-right">Giá trị</th><th className="text-right">Lãi/lỗ</th><th className="text-right">Tỷ trọng</th><th className="text-right">Điểm</th><th>Tín hiệu</th><th /></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <td><CoinLink base={l.base} name={l.row?.name} /></td>
                    <td className="text-right num">{fmt(l.qty, l.qty < 10 ? 4 : 2)}</td>
                    <td className="text-right num">${fmtPrice(l.cost)}</td>
                    <td className="text-right num">{l.p === null ? "–" : `$${fmtPrice(l.p)}`}</td>
                    <td className="text-right num">{fmtUsd(l.value)}</td>
                    <td className="text-right num">{l.pnl === null ? "–" : <span className={l.pnl >= 0 ? "t-up" : "t-down"}>{fmtUsd(l.pnl)} ({fmtPct(l.paid > 0 ? (l.pnl / l.paid) * 100 : null, 1)})</span>}</td>
                    <td className="text-right num">{l.value !== null && total > 0 ? `${fmt((l.value / total) * 100, 0)}%` : "–"}</td>
                    <td className="text-right">{l.row ? <GradePill score={l.row.rating.score} grade={l.row.rating.grade} /> : <span className="text-xs text-muted">chưa chấm</span>}</td>
                    <td><SignalBadge signal={l.row?.signal} /></td>
                    <td className="text-right"><button className="p-1 text-muted hover:text-down" onClick={() => removeHolding(l.id)} aria-label={`Xóa khoản ${l.base}`}><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {notes.length > 0 && (
        <Card className="mt-3" title="Điểm cần để ý">
          <ul className="space-y-1.5 text-sm">{notes.map((n) => <li key={n} className="flex gap-2"><span className="t-ref">•</span>{n}</li>)}</ul>
        </Card>
      )}
    </>
  );
}

function WatchTab() {
  const { watch, toggleWatch } = useLocal();
  const { byBase, price } = usePrices();
  if (!watch.length) return <Card><Empty text="Chưa theo dõi coin nào. Bấm ngôi sao trong bảng Radar hoặc nút Theo dõi ở trang coin." /></Card>;
  return (
    <Card padded={false} title="Coin đang theo dõi">
      <div className="overflow-x-auto">
        <table className="table-base">
          <thead><tr><th>Coin</th><th className="text-right">Giá</th><th className="text-right">24 giờ</th><th className="text-right">7 ngày</th><th className="text-right">Điểm</th><th className="text-right">Funding</th><th>Tín hiệu</th><th /></tr></thead>
          <tbody>
            {watch.map((b) => {
              const r = byBase.get(b), p = price(b);
              return (
                <tr key={b}>
                  <td><CoinLink base={b} name={r?.name} /></td>
                  <td className="text-right num">{p === null ? "–" : `$${fmtPrice(p)}`}</td>
                  <td className="text-right"><Chg value={r?.chg24h} /></td>
                  <td className="text-right"><Chg value={r?.f.chg7d} digits={1} /></td>
                  <td className="text-right">{r ? <GradePill score={r.rating.score} grade={r.rating.grade} /> : <span className="text-xs text-muted">ngoài nhóm chấm điểm</span>}</td>
                  <td className="text-right num">{fmtFunding(r?.d.funding)}</td>
                  <td><SignalBadge signal={r?.signal} /></td>
                  <td className="text-right"><button className="p-1 text-muted hover:text-down" onClick={() => toggleWatch(b)} aria-label={`Bỏ theo dõi ${b}`}><Trash2 size={15} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function AlertsTab({ prefill }: { prefill: string }) {
  const { alerts, addAlert, removeAlert, rearmAlert, markSeen } = useLocal();
  const { byBase, price, known, ready } = usePrices();
  const [coin, setCoin] = useState(prefill), [kind, setKind] = useState<AlertKind>("price_above"), [value, setValue] = useState(""), [err, setErr] = useState("");
  const [perm, setPerm] = useState<string>(() => (typeof Notification === "undefined" ? "unsupported" : Notification.permission));
  useEffect(() => {
    markSeen();
  }, [markSeen, alerts.length]);
  const add = () => {
    const v = parseNum(value);
    if (!coin) return setErr("Chưa nhập mã coin.");
    if (ready && !known(coin)) return setErr(`Binance không có hợp đồng ${coin}USDT.`);
    if (!kind.startsWith("price") && ready && !byBase.has(coin)) return setErr("Cảnh báo theo funding hoặc điểm chỉ dùng được cho coin trong nhóm được chấm điểm (xem bảng Radar).");
    if (Number.isNaN(v) || (kind.startsWith("price") && !(v > 0))) return setErr("Giá trị chưa hợp lệ.");
    addAlert({ base: coin, kind, value: v });
    setValue(""); setErr("");
  };
  const cur = price(coin);
  return (
    <>
      <Card title="Tạo cảnh báo" subtitle="Cảnh báo được so với số liệu mới mỗi 30 giây, chỉ khi ứng dụng đang mở. Ứng dụng không có máy chủ nên không báo được khi đã tắt.">
        <div className="grid gap-2 sm:grid-cols-[1fr_1.3fr_1fr_auto]">
          <CoinInput value={coin} onChange={setCoin} />
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as AlertKind)} aria-label="Loại cảnh báo">
            {(Object.keys(ALERT_LABELS) as AlertKind[]).map((k) => <option key={k} value={k}>{ALERT_LABELS[k]}</option>)}
          </select>
          <input className="input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder={kind.startsWith("price") ? "Mức giá (USD)" : kind.startsWith("funding") ? "Ví dụ 0,05" : "Ví dụ 70"} aria-label="Giá trị" />
          <button className="btn-primary" onClick={add}>Tạo</button>
        </div>
        {coin && cur !== null && kind.startsWith("price") && <p className="mt-2 text-xs text-muted">Giá {coin} hiện tại: ${fmtPrice(cur)}</p>}
        {err && <p className="mt-2 text-sm t-down">{err}</p>}
        {perm === "default" && (
          <button className="btn-ghost mt-3 text-xs" onClick={() => void Notification.requestPermission().then(setPerm)}>Cho phép hiện thông báo của hệ điều hành khi ứng dụng đang mở</button>
        )}
      </Card>
      <Card className="mt-3" padded={false} title="Danh sách cảnh báo">
        {alerts.length === 0 ? <Empty text="Chưa có cảnh báo nào." /> : (
          <div className="divide-y divide-border/60">
            {alerts.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <div className="min-w-0">
                  <CoinLink base={a.base} /> <span className="text-muted">{ALERT_LABELS[a.kind].replace(" (%)", "").toLowerCase()}</span> <b className="num">{alertValueText(a, a.value)}</b>
                  <div className="text-xs text-muted">{a.firedAt ? `Đã khớp lúc ${fmtTime(a.firedAt)} tại ${alertValueText(a, a.firedValue ?? a.value)}` : `Đang chờ · tạo lúc ${fmtTime(a.createdAt)}`}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.firedAt ? <Badge color="var(--up)">Đã khớp</Badge> : <Badge color="var(--blue)">Đang chờ</Badge>}
                  {a.firedAt && <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => rearmAlert(a.id)}><RotateCcw size={13} /> Bật lại</button>}
                  <button className="p-1 text-muted hover:text-down" onClick={() => removeAlert(a.id)} aria-label="Xóa cảnh báo"><Trash2 size={15} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </>
  );
}

function BackupTab() {
  const { holdings, watch, alerts, exportBackup, importBackup } = useLocal();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<unknown>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const download = () => {
    const blob = new Blob([JSON.stringify(exportBackup(), null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `cryptovision-sao-luu-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const pick = async (f: File | undefined) => {
    setMsg(null);
    if (!f) return;
    try {
      setPending(JSON.parse(await f.text()));
    } catch {
      setMsg({ ok: false, text: "Không đọc được tệp – tệp không phải JSON hợp lệ." });
    }
    if (file.current) file.current.value = "";
  };
  const apply = () => {
    const r = importBackup(pending);
    setMsg(r.ok ? { ok: true, text: `Đã khôi phục: ${r.counts}.` } : { ok: false, text: r.reason });
    setPending(null);
  };
  return (
    <Card title="Sao lưu và chuyển máy" subtitle="Dữ liệu cá nhân chỉ nằm trong bộ nhớ trình duyệt của máy này. Xóa ứng dụng hoặc xóa dữ liệu duyệt web là mất.">
      <p className="text-sm text-muted">Đang lưu: {holdings.length} khoản nắm giữ, {watch.length} coin theo dõi, {alerts.length} cảnh báo.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className="btn-primary" onClick={download}><Download size={15} /> Tải tệp sao lưu</button>
        <button className="btn-ghost" onClick={() => file.current?.click()}><Upload size={15} /> Khôi phục từ tệp</button>
        <input ref={file} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
      </div>
      {pending !== null && (
        <div className="mt-3 rounded-lg border border-ref/40 bg-ref/10 p-3 text-sm">
          Khôi phục sẽ <b>thay toàn bộ</b> danh mục, danh sách theo dõi và cảnh báo đang có trên máy này bằng nội dung trong tệp.
          <div className="mt-2 flex gap-2"><button className="btn-primary" onClick={apply}>Thay bằng tệp này</button><button className="btn-ghost" onClick={() => setPending(null)}>Thôi</button></div>
        </div>
      )}
      {msg && <p className={`mt-3 text-sm ${msg.ok ? "t-up" : "t-down"}`}>{msg.text}</p>}
    </Card>
  );
}

function PortfolioInner() {
  const params = useSearchParams();
  const initial = TABS.find((t) => t.key === params.get("tab"))?.key ?? "holdings";
  const prefill = (params.get("coin") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  const [tab, setTab] = useState<TabKey>(initial);
  return (
    <>
      <PageHeader title="Danh mục và cảnh báo" desc="Không cần tài khoản – mọi thứ ở đây lưu ngay trên máy bạn" />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={TABS} />
      {tab === "holdings" ? <HoldingsTab prefill={prefill} /> : tab === "watch" ? <WatchTab /> : tab === "alerts" ? <AlertsTab prefill={prefill} /> : <BackupTab />}
    </>
  );
}

export default function PortfolioPage() {
  return (
    <Suspense fallback={<Loading rows={6} />}>
      <ClientOnly fallback={<Loading rows={6} />}><PortfolioInner /></ClientOnly>
    </Suspense>
  );
}
