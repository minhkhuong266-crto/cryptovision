"use client";

/**
 * Trang "Cao cấp": các công cụ mà những nền tảng phân tích crypto thường bán ở gói đắt nhất,
 * dựng lại từ dữ liệu công khai không cần khóa – quyền chọn (Deribit), kỳ hạn và chênh lệch khu vực,
 * on-chain và chu kỳ (Coin Metrics bản cộng đồng, Binance), thanh lý trực tiếp (Binance).
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Card, Chg, CoinLink, Empty, ErrorBox, Explain, Loading, PageHeader, StatTile, Tabs } from "@/components/ui";
import { EChart, axisStyle, dateVi, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { annualizedBasis, cycleIndicators, onchain, optionsSummary } from "@/core/pro";
import { useSpotPrices } from "@/data/market";
import { fetchChain, fetchOptions, fetchRegional, fetchTerm, type OptCurrency } from "@/data/pro";
import { fetchSpotKlines } from "@/data/sources";
import { liveTick, useLiveStatus, useLiveVersion, useStream, type StreamMessage } from "@/data/stream";
import { changeClass, fmt, fmtPct, fmtPrice, fmtUsd } from "@/lib/format";
import { ClientOnly, useNow } from "@/lib/useMounted";
import { useUI } from "@/store/ui";

type TabKey = "options" | "term" | "chain" | "liq";
const TABS: { key: TabKey; label: string }[] = [{ key: "options", label: "Quyền chọn" }, { key: "term", label: "Kỳ hạn và khu vực" }, { key: "chain", label: "On-chain và chu kỳ" }, { key: "liq", label: "Thanh lý trực tiếp" }];
const COINS: { key: OptCurrency; label: string }[] = [{ key: "BTC", label: "Bitcoin" }, { key: "ETH", label: "Ethereum" }];
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${fmtUsd(Math.abs(v))}`;
const clock = (t: number) => new Date(t).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/* ------------------------------------------------------------------ thanh lý trực tiếp */
type Liq = { id: string; t: number; symbol: string; base: string; long: boolean; usd: number; price: number };
type LiqState = { list: Liq[]; longUsd: number; shortUsd: number; count: number; since: number; byCoin: Record<string, { longUsd: number; shortUsd: number }> };
const LIQ_EMPTY = (): LiqState => ({ list: [], longUsd: 0, shortUsd: 0, count: 0, since: Date.now(), byCoin: {} });

/** Nghe luồng thanh lý của mọi hợp đồng trên Binance chừng nào trang này còn mở. */
function useLiquidations(): LiqState {
  const [st, setSt] = useState<LiqState>(LIQ_EMPTY);
  useStream("fut", ["!forceOrder@arr"], (m: StreamMessage) => {
    const o = m.o as { s?: string; S?: string; q?: string; ap?: string; p?: string; T?: number } | undefined;
    if (!o?.s || !o.s.endsWith("USDT")) return;
    const price = Number(o.ap) || Number(o.p), usd = price * Number(o.q);
    if (!(usd > 0)) return;
    const base = o.s.slice(0, -4), long = o.S === "SELL"; // sàn BÁN ra nghĩa là một lệnh long bị thanh lý
    const item: Liq = { id: `${o.s}${o.T}${o.q}`, t: Number(o.T) || Date.now(), symbol: o.s, base, long, usd, price };
    setSt((p) => {
      const c = p.byCoin[base] ?? { longUsd: 0, shortUsd: 0 };
      return {
        ...p, list: [item, ...p.list].slice(0, 150), count: p.count + 1, longUsd: p.longUsd + (long ? usd : 0), shortUsd: p.shortUsd + (long ? 0 : usd),
        byCoin: { ...p.byCoin, [base]: { longUsd: c.longUsd + (long ? usd : 0), shortUsd: c.shortUsd + (long ? 0 : usd) } },
      };
    });
  });
  return st;
}

type MinKey = "0" | "10000" | "100000";
function LiqTab({ st }: { st: LiqState }) {
  const status = useLiveStatus();
  const [min, setMin] = useState<MinKey>("0");
  const now = useNow(15_000);
  const total = st.longUsd + st.shortUsd, mins = Math.max(1, Math.round((now - st.since) / 60_000));
  const shown = st.list.filter((l) => l.usd >= Number(min)).slice(0, 60);
  const top = Object.entries(st.byCoin).map(([base, v]) => ({ base, ...v, usd: v.longUsd + v.shortUsd })).sort((a, b) => b.usd - a.usd).slice(0, 8);
  if (!status.enabled) return <Empty text="Giá trực tiếp đang tắt nên không nghe được luồng thanh lý. Bật lại bằng nút “Trực tiếp” trên thanh trên cùng." />;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label={<Explain term="Lệnh thanh lý">Tổng thanh lý</Explain>} value={fmtUsd(total)} sub={`${st.count} lệnh trong ${mins} phút vừa nghe`} />
        <StatTile label="Long bị thanh lý" value={fmtUsd(st.longUsd)} valueClass="text-down" sub="sàn bán ra – đẩy giá xuống" />
        <StatTile label="Short bị thanh lý" value={fmtUsd(st.shortUsd)} valueClass="text-up" sub="sàn mua vào – đẩy giá lên" />
        <StatTile label="Bên đang bị ép" value={total === 0 ? "–" : st.longUsd > st.shortUsd * 1.5 ? "Bên long" : st.shortUsd > st.longUsd * 1.5 ? "Bên short" : "Cả hai"} sub={total > 0 ? `long chiếm ${fmt((st.longUsd / total) * 100, 0)}% giá trị` : "đang chờ lệnh đầu tiên"} />
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="Dòng thanh lý" subtitle="Lệnh mới hiện lên đầu" right={<Tabs className="!border-0" tabs={[{ key: "0", label: "Tất cả" }, { key: "10000", label: "Từ 10 nghìn" }, { key: "100000", label: "Từ 100 nghìn" }]} value={min} onChange={setMin} />}>
          {shown.length === 0 ? <Empty text={st.count === 0 ? (status.fut === "live" ? "Đã nối với Binance, đang chờ lệnh thanh lý đầu tiên. Lúc thị trường yên có thể vài phút mới có một lệnh." : "Đang nối với Binance…") : "Chưa có lệnh nào đạt ngưỡng đang chọn."} /> : (
            <div className="max-h-[28rem] overflow-y-auto">
              {shown.map((l) => (
                <div key={l.id} className="grid grid-cols-[5.2rem_1fr_auto_auto] items-center gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
                  <span className="num text-xs text-muted">{clock(l.t)}</span>
                  <span className="flex min-w-0 items-center gap-2"><CoinLink base={l.base} /><span className={clsx("truncate text-xs font-semibold", l.long ? "text-down" : "text-up")}>{l.long ? "long bị thanh lý" : "short bị thanh lý"}</span></span>
                  <span className="num text-muted">${fmtPrice(l.price)}</span>
                  <span className={clsx("num w-20 text-right font-semibold", l.usd >= 100_000 && (l.long ? "text-down" : "text-up"))}>{fmtUsd(l.usd)}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Coin bị thanh lý nhiều nhất" subtitle="Từ lúc mở trang này">
          {top.length === 0 ? <Empty text="Chưa có số liệu." /> : top.map((c) => (
            <div key={c.base} className="border-b border-border/60 py-1.5 text-sm last:border-0">
              <div className="flex justify-between"><CoinLink base={c.base} /><span className="num font-semibold">{fmtUsd(c.usd)}</span></div>
              <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-card-2"><div className="bg-down" style={{ width: `${(c.longUsd / c.usd) * 100}%` }} /><div className="flex-1 bg-up" /></div>
            </div>
          ))}
          <p className="mt-2 text-xs text-muted">Đỏ là long bị thanh lý, xanh là short bị thanh lý.</p>
        </Card>
      </div>
      <p className="mt-2 text-xs text-muted">Nguồn: luồng thanh lý công khai của Binance Futures. Binance chỉ phát nhiều nhất một lệnh mỗi giây cho mỗi coin, nên lúc thanh lý dồn dập con số thật còn lớn hơn. Số liệu chỉ tính từ lúc mở trang này và mất khi rời trang – các nền tảng trả phí lưu lại lịch sử, ứng dụng này thì không.</p>
    </>
  );
}

/* ------------------------------------------------------------------ quyền chọn */
function OptionsTab() {
  const theme = useUI((s) => s.theme);
  const [cur, setCur] = useState<OptCurrency>("BTC");
  const [exp, setExp] = useState<number | null>(null);
  const q = useQuery({ queryKey: ["options", cur], queryFn: () => fetchOptions(cur), staleTime: 5 * 60_000, refetchInterval: 10 * 60_000, retry: 1 });
  const all = useMemo(() => (q.data ? optionsSummary(q.data.rows, q.data.spot, q.data.asOf) : null), [q.data]);
  const expiry = all?.expiries.some((e) => e.expiry === exp) ? exp : null;
  const view = useMemo(() => (q.data && expiry !== null ? optionsSummary(q.data.rows, q.data.spot, q.data.asOf, expiry) : all), [q.data, expiry, all]);
  const sel = expiry === null ? null : all?.expiries.find((e) => e.expiry === expiry) ?? null;
  const ax = axisStyle(theme);

  const strikeOption = useMemo<EChartsOption | null>(() => {
    if (!view?.strikes.length) return null;
    const cats = view.strikes.map((s) => fmt(s.strike, 0));
    const near = (v: number) => cats[view.strikes.reduce((b, s, i) => (Math.abs(s.strike - v) < Math.abs(view.strikes[b].strike - v) ? i : b), 0)];
    const marks = [{ xAxis: near(view.spot), name: "Giá hiện tại", lineStyle: { color: ax.axisLabel.color } }, ...(sel?.maxPain ? [{ xAxis: near(sel.maxPain), name: "Max pain", lineStyle: { color: "#F5C542" } }] : [])];
    return {
      grid: { left: 4, right: 10, top: 34, bottom: 2, containLabel: true },
      legend: { top: 0, left: 0, textStyle: { color: ax.axisLabel.color, fontSize: 11 }, itemWidth: 14, itemHeight: 8 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => `${fmt(Number(v), 0)} ${cur}` },
      xAxis: { type: "category", data: cats, ...ax, axisLabel: { ...ax.axisLabel, interval: "auto", hideOverlap: true } },
      yAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmt(v, 0) } },
      series: [
        { name: "Call (cược tăng)", type: "bar", stack: "oi", data: view.strikes.map((s) => s.call), itemStyle: { color: "#00C878" }, markLine: { silent: true, symbol: "none", label: { formatter: "{b}", color: ax.axisLabel.color, fontSize: 10 }, lineStyle: { type: "dashed", width: 1 }, data: marks } },
        { name: "Put (cược giảm)", type: "bar", stack: "oi", data: view.strikes.map((s) => s.put), itemStyle: { color: "#FF4560" } },
      ],
    };
  }, [view, sel, ax, cur]);

  const gexOption = useMemo<EChartsOption | null>(() => {
    if (!view?.strikes.length) return null;
    return {
      grid: { left: 4, right: 10, top: 12, bottom: 2, containLabel: true },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => signed(Number(v)) },
      xAxis: { type: "category", data: view.strikes.map((s) => fmt(s.strike, 0)), ...ax, axisLabel: { ...ax.axisLabel, interval: "auto", hideOverlap: true } },
      yAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtUsd(v) } },
      series: [{ name: "Gamma mỗi 1% giá", type: "bar", data: view.strikes.map((s) => ({ value: s.gex, itemStyle: { color: s.gex >= 0 ? "#00C878" : "#FF4560" } })) }],
    };
  }, [view, ax]);

  const ivOption = useMemo<EChartsOption | null>(() => {
    const pts = all?.expiries.filter((e) => e.atmIv !== null && e.days >= 0.5) ?? [];
    if (pts.length < 2) return null;
    return { ...timeChart(theme, (v) => `${fmt(v, 1)}%`), series: [{ name: "Biến động kỳ vọng", type: "line", data: pts.map((e) => [e.expiry, e.atmIv]), lineStyle: { color: "#9D8CFF", width: 2 }, itemStyle: { color: "#9D8CFF" }, symbolSize: 6 }] };
  }, [all, theme]);

  if (q.isError) return <ErrorBox error={q.error} onRetry={() => void q.refetch()} />;
  if (!all || !view || !q.data) return <Loading rows={8} />;
  const pcr = view.pcrOi, gex = view.gexTotal;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs className="!border-0" tabs={COINS} value={cur} onChange={(k) => { setCur(k); setExp(null); }} />
        <label className="flex items-center gap-2 text-sm text-muted">Ngày đáo hạn
          <select className="rounded-lg border border-border bg-card px-2 py-1.5 text-sm text-text" value={expiry ?? ""} onChange={(e) => setExp(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Tất cả</option>
            {all.expiries.map((e) => <option key={e.expiry} value={e.expiry}>{dateVi(e.expiry)} · còn {fmt(e.days, e.days < 3 ? 1 : 0)} ngày</option>)}
          </select>
        </label>
        <span className="text-sm text-muted">Giá chỉ số <span className="num text-text">${fmtPrice(q.data.spot)}</span></span>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Vị thế mở quyền chọn" value={fmtUsd(sel ? sel.oiUsd : all.oiUsd)} sub={`${fmt(sel ? sel.oiCall + sel.oiPut : all.oiCall + all.oiPut, 0)} ${cur} · Deribit`} />
        <StatTile label={<Explain term="Put/Call">Put/Call</Explain>} value={pcr === null ? "–" : fmt(sel ? sel.pcr ?? pcr : pcr, 2)} valueClass={pcr !== null && (sel?.pcr ?? pcr) > 1 ? "text-down" : pcr !== null && (sel?.pcr ?? pcr) < 0.7 ? "text-up" : undefined} sub={sel ? "theo vị thế mở của ngày đã chọn" : `theo vị thế mở · theo khối lượng 24h: ${all.pcrVol === null ? "–" : fmt(all.pcrVol, 2)}`} />
        <StatTile label={<Explain term="Max pain">Max pain</Explain>} value={sel?.maxPain ? `$${fmtPrice(sel.maxPain)}` : all.expiries[0]?.maxPain ? `$${fmtPrice(all.expiries[0].maxPain)}` : "–"} sub={sel?.maxPain ? `${fmtPct((sel.maxPain / q.data.spot - 1) * 100, 1)} so với giá hiện tại` : all.expiries[0] ? `của kỳ gần nhất (${dateVi(all.expiries[0].expiry).slice(0, 5)})` : null} />
        <StatTile label={<Explain term="Gamma">Gamma ước tính</Explain>} value={signed(gex)} valueClass={changeClass(gex)} sub={gex >= 0 ? "dương – nhà tạo lập ghìm biến động" : "âm – biến động dễ bị khuếch đại"} />
      </div>

      <Card className="mt-3" title={`Vị thế mở theo mức giá${sel ? ` – đáo hạn ${dateVi(sel.expiry)}` : " – mọi ngày đáo hạn"}`} subtitle={`Các mức giá trong ±40% quanh giá hiện tại · tường call lớn nhất ${view.callWall ? `$${fmt(view.callWall, 0)}` : "–"}, tường put lớn nhất ${view.putWall ? `$${fmt(view.putWall, 0)}` : "–"}`}>
        {strikeOption ? <EChart option={strikeOption} height={300} /> : <Empty />}
        <p className="mt-2 text-xs text-muted">Mức giá có nhiều call thường là cản phía trên, nhiều put thường là đỡ phía dưới – vì bên bán quyền chọn phải phòng hộ quanh đó.{!sel && " Chọn một ngày đáo hạn để xem max pain của riêng ngày đó."}</p>
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card title={<Explain term="Gamma">Gamma theo mức giá</Explain>} subtitle="USD nhà tạo lập phải mua/bán khi giá đi 1%">
          {gexOption ? <EChart option={gexOption} height={240} /> : <Empty />}
          <p className="mt-2 text-xs text-muted">Ước tính với giả định quen dùng: nhà tạo lập đang bán put và mua call từ khách. Thực tế không ai biết chính xác ai đứng bên nào, nên chỉ đọc dấu và vị trí, đừng tin con số tuyệt đối.</p>
        </Card>
        <Card title={<Explain term="Biến động kỳ vọng">Biến động kỳ vọng theo kỳ hạn</Explain>} subtitle="Tại mức giá gần giá hiện tại nhất của mỗi ngày đáo hạn">
          {ivOption ? <EChart option={ivOption} height={240} /> : <Empty />}
          <p className="mt-2 text-xs text-muted">Đường dốc lên là bình thường. Kỳ gần cao hơn kỳ xa nghĩa là thị trường đang chờ một cú biến động mạnh trong ngắn hạn.</p>
        </Card>
      </div>

      <Card className="mt-3" padded={false} title="Theo ngày đáo hạn" subtitle="Bấm một dòng để xem riêng ngày đó">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted">
              <th className="px-4 py-2 font-semibold">Đáo hạn</th><th className="px-2 text-right font-semibold">Còn</th><th className="px-2 text-right font-semibold">Vị thế mở</th>
              <th className="px-2 text-right font-semibold">Put/Call</th><th className="px-2 text-right font-semibold">Max pain</th><th className="px-2 text-right font-semibold">So với giá</th><th className="px-4 text-right font-semibold">Biến động kỳ vọng</th>
            </tr></thead>
            <tbody>
              {all.expiries.map((e) => (
                <tr key={e.expiry} onClick={() => setExp(e.expiry === expiry ? null : e.expiry)} className={clsx("cursor-pointer border-t border-border/60 hover:bg-card-2", e.expiry === expiry && "bg-card-2")}>
                  <td className="num px-4 py-2 font-semibold">{dateVi(e.expiry)}</td>
                  <td className="num px-2 text-right text-muted">{fmt(e.days, e.days < 3 ? 1 : 0)} ngày</td>
                  <td className="num px-2 text-right">{fmtUsd(e.oiUsd)}</td>
                  <td className={clsx("num px-2 text-right", e.pcr !== null && e.pcr > 1 ? "text-down" : e.pcr !== null && e.pcr < 0.7 ? "text-up" : "")}>{e.pcr === null ? "–" : fmt(e.pcr, 2)}</td>
                  <td className="num px-2 text-right">{e.maxPain ? `$${fmt(e.maxPain, 0)}` : "–"}</td>
                  <td className="num px-2 text-right">{e.maxPain ? <Chg value={(e.maxPain / q.data.spot - 1) * 100} digits={1} /> : "–"}</td>
                  <td className="num px-4 text-right">{e.atmIv === null ? "–" : `${fmt(e.atmIv, 1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="mt-2 text-xs text-muted">Nguồn: toàn bộ bảng quyền chọn công khai của Deribit (sàn chiếm phần lớn thị trường quyền chọn crypto), tải lại 10 phút một lần. Put/Call trên 1 nghĩa là vị thế phòng thủ nhiều hơn cược tăng.</p>
    </>
  );
}

/* ------------------------------------------------------------------ kỳ hạn và chênh lệch khu vực */
function Premium({ label, term, value, sub }: { label: string; term: string; value: number | null; sub: React.ReactNode }) {
  return <StatTile label={<Explain term={term}>{label}</Explain>} value={value === null ? "–" : fmtPct(value, 2)} valueClass={changeClass(value)} sub={sub} />;
}

type TermData = { points: { name: string; expiry: number; price: number; oiUsd: number | null }[]; spot: number };
const termCurve = (d: TermData | undefined, now: number) => (d?.points ?? []).map((p) => {
  const days = (p.expiry - now) / 86_400_000;
  return { ...p, days, premPct: (p.price / d!.spot - 1) * 100, apr: annualizedBasis(p.price, d!.spot, days) };
}).filter((p) => p.days > 0.5);

function TermTab() {
  const theme = useUI((s) => s.theme);
  useLiveVersion();
  const spotMap = useSpotPrices().data;
  const reg = useQuery({ queryKey: ["regional"], queryFn: fetchRegional, staleTime: 30_000, refetchInterval: 60_000, retry: 1 });
  const btc = useQuery({ queryKey: ["term", "BTC"], queryFn: () => fetchTerm("BTC"), staleTime: 60_000, refetchInterval: 5 * 60_000, retry: 1 });
  const eth = useQuery({ queryKey: ["term", "ETH"], queryFn: () => fetchTerm("ETH"), staleTime: 60_000, refetchInterval: 5 * 60_000, retry: 1 });
  const bn = (s: string) => liveTick("spot", s)?.c ?? spotMap?.get(s) ?? null;
  const bBtc = bn("BTCUSDT"), bEth = bn("ETHUSDT"), r = reg.data;
  const prem = (a: number | null | undefined, b: number | null) => (a && b ? (a / b - 1) * 100 : null);
  const kimchi = r?.upbitBtcKrw && r.usdKrw ? prem(r.upbitBtcKrw / r.usdKrw, bBtc) : null;
  const usdtKr = r?.upbitUsdtKrw && r.usdKrw ? (r.upbitUsdtKrw / r.usdKrw - 1) * 100 : null;
  const now = useNow(60_000);
  const cb = useMemo(() => termCurve(btc.data, now), [btc.data, now]), ce = useMemo(() => termCurve(eth.data, now), [eth.data, now]);
  const option = useMemo<EChartsOption | null>(() => {
    if (cb.length < 2 && ce.length < 2) return null;
    const line = (name: string, pts: typeof cb, color: string) => ({ name, type: "line" as const, data: pts.filter((p) => p.apr !== null).map((p) => [p.expiry, p.apr]), lineStyle: { color, width: 2 }, itemStyle: { color }, symbolSize: 6 });
    return { ...timeChart(theme, (v) => `${fmt(v, 1)}%/năm`, { legend: true }), series: [line("Bitcoin", cb, "#F5C542"), line("Ethereum", ce, "#388BFF")] };
  }, [cb, ce, theme]);
  const avgApr = cb.filter((p) => p.apr !== null && p.days > 20).map((p) => p.apr as number);
  const meanApr = avgApr.length ? avgApr.reduce((s, x) => s + x, 0) / avgApr.length : null;
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Premium label="Coinbase premium BTC" term="Coinbase premium" value={prem(r?.coinbaseBtc, bBtc)} sub={r?.coinbaseBtc ? <>Coinbase <span className="num">${fmtPrice(r.coinbaseBtc)}</span></> : reg.isError ? "chưa lấy được" : null} />
        <Premium label="Coinbase premium ETH" term="Coinbase premium" value={prem(r?.coinbaseEth, bEth)} sub={r?.coinbaseEth ? <>Coinbase <span className="num">${fmtPrice(r.coinbaseEth)}</span></> : null} />
        <Premium label="Kimchi premium BTC" term="Kimchi premium" value={kimchi} sub={r?.upbitBtcKrw && r.usdKrw ? <>Upbit ≈ <span className="num">${fmtPrice(r.upbitBtcKrw / r.usdKrw)}</span></> : reg.isError ? "chưa lấy được" : null} />
        <StatTile label="USDT tại Hàn Quốc" value={usdtKr === null ? "–" : fmtPct(usdtKr, 2)} valueClass={changeClass(usdtKr)} sub={r?.upbitUsdtKrw && r.usdKrw ? <><span className="num">{fmt(r.upbitUsdtKrw, 0)}</span> so với tỷ giá <span className="num">{fmt(r.usdKrw, 0)}</span> KRW</> : null} />
      </div>
      <p className="mt-2 text-xs text-muted">So với giá giao ngay Binance (đang chạy trực tiếp). Coinbase premium dương thường đi cùng lực mua từ Mỹ – gồm cả các quỹ ETF; Kimchi premium cao bất thường là dấu hiệu nhà đầu tư nhỏ lẻ Hàn Quốc đang hưng phấn. Coinbase niêm yết theo USD còn Binance theo USDT nên luôn có sai số nhỏ, cỡ ±0,05%.{r?.fxDate && ` Tỷ giá USD/KRW tham chiếu ngày ${r.fxDate.split("-").reverse().join("/")}, không cập nhật cuối tuần.`}</p>

      <Card className="mt-3" title={<Explain term="Kỳ hạn">Đường cong kỳ hạn</Explain>} subtitle="Hợp đồng có ngày đáo hạn trên Deribit đắt hơn giao ngay bao nhiêu, quy ra % mỗi năm" right={meanApr !== null ? <span className={clsx("num text-sm font-semibold", changeClass(meanApr))}>BTC ≈ {fmtPct(meanApr, 1)}/năm</span> : undefined}>
        {btc.isError && eth.isError ? <ErrorBox error={btc.error} onRetry={() => { void btc.refetch(); void eth.refetch(); }} /> : option ? <EChart option={option} height={240} /> : <Loading />}
        <p className="mt-2 text-xs text-muted">Chênh lệch dương và càng xa càng cao là thị trường lạc quan, sẵn sàng trả thêm để giữ vị thế mua. Chênh lệch âm (hợp đồng rẻ hơn giao ngay) hiếm gặp, thường chỉ xuất hiện lúc hoảng loạn. Đây cũng là lợi suất của chiến lược mua giao ngay, bán hợp đồng kỳ hạn.</p>
      </Card>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {[{ name: "Bitcoin", d: btc.data, pts: cb }, { name: "Ethereum", d: eth.data, pts: ce }].map((g) => (
          <Card key={g.name} padded={false} title={`${g.name} – các kỳ hạn`} subtitle={g.d ? `Giá chỉ số $${fmtPrice(g.d.spot)}` : undefined}>
            {!g.d ? <div className="p-4"><Loading rows={4} /></div> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] uppercase tracking-wide text-muted"><th className="px-4 py-2 font-semibold">Đáo hạn</th><th className="px-2 text-right font-semibold">Giá</th><th className="px-2 text-right font-semibold">Chênh</th><th className="px-4 text-right font-semibold">Mỗi năm</th></tr></thead>
                <tbody>
                  {g.pts.map((p) => (
                    <tr key={p.name} className="border-t border-border/60">
                      <td className="px-4 py-2"><span className="num font-semibold">{dateVi(p.expiry)}</span> <span className="text-xs text-muted">còn {fmt(p.days, 0)} ngày</span></td>
                      <td className="num px-2 text-right">${fmtPrice(p.price)}</td>
                      <td className="num px-2 text-right"><Chg value={p.premPct} digits={2} /></td>
                      <td className="num px-4 text-right">{p.apr === null ? "–" : <Chg value={p.apr} digits={1} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ on-chain và chu kỳ */
type ChainChart = "flow" | "reserve" | "realized" | "active" | "puell" | "hash";

function ChainTab() {
  const theme = useUI((s) => s.theme);
  const [cur, setCur] = useState<OptCurrency>("BTC");
  const [chart, setChart] = useState<ChainChart>("flow");
  const asset = cur === "BTC" ? "btc" as const : "eth" as const;
  const q = useQuery({ queryKey: ["chain", asset], queryFn: () => fetchChain(asset), staleTime: 60 * 60_000, retry: 1 });
  const daily = useQuery({ queryKey: ["spot-klines", "BTCUSDT", "1d"], queryFn: () => fetchSpotKlines("BTCUSDT", "1d", 1000), staleTime: 30 * 60_000, retry: 1 });
  const weekly = useQuery({ queryKey: ["spot-klines", "BTCUSDT", "1w"], queryFn: () => fetchSpotKlines("BTCUSDT", "1w", 400), staleTime: 60 * 60_000, retry: 1 });
  const c = useMemo(() => (q.data ? onchain(q.data) : null), [q.data]);
  const cyc = useMemo(() => (daily.data && weekly.data ? cycleIndicators(daily.data, weekly.data) : null), [daily.data, weekly.data]);
  const charts: { key: ChainChart; label: string }[] = [{ key: "flow", label: "Ra vào sàn" }, { key: "reserve", label: "Dự trữ trên sàn" }, { key: "realized", label: "Giá thực hiện" }, { key: "active", label: "Địa chỉ hoạt động" }, ...(cur === "BTC" ? [{ key: "puell" as const, label: "Puell" }, { key: "hash" as const, label: "Hash rate" }] : [])];
  const active = charts.some((x) => x.key === chart) ? chart : "flow";

  const option = useMemo<EChartsOption | null>(() => {
    if (!c) return null;
    const s = c.series, tail = s.slice(-365);
    const line = (name: string, data: (number | null)[][], color: string) => ({ name, type: "line" as const, showSymbol: false, connectNulls: true, data, lineStyle: { color, width: 1.6 }, itemStyle: { color } });
    if (active === "flow") return { ...timeChart(theme, (v) => signed(v)), series: [{ name: "Dòng tiền ròng vào sàn", type: "bar", barMaxWidth: 6, data: s.slice(-180).filter((p) => p.netflow !== null).map((p) => ({ value: [p.t, p.netflow], itemStyle: { color: (p.netflow as number) >= 0 ? "#FF4560" : "#00C878" } })) }] };
    if (active === "reserve") return { ...timeChart(theme, (v) => `${fmt(v, 0)} ${cur}`), yAxis: { type: "value", scale: true, ...axisStyle(theme), axisLabel: { ...axisStyle(theme).axisLabel, formatter: (v: number) => fmt(v / 1e6, 2) + " tr" } }, series: [line("Dự trữ trên sàn", s.map((p) => [p.t, p.exSupply]), "#388BFF")] };
    if (active === "realized") return { ...timeChart(theme, (v) => `$${fmtPrice(v)}`, { legend: true }), yAxis: { type: "value", scale: true, ...axisStyle(theme) }, series: [line("Giá thị trường", s.map((p) => [p.t, p.price]), "#F5C542"), line("Giá thực hiện", s.map((p) => [p.t, p.realized]), "#9D8CFF")] };
    if (active === "active") return { ...timeChart(theme, (v) => fmt(v, 0)), yAxis: { type: "value", scale: true, ...axisStyle(theme), axisLabel: { ...axisStyle(theme).axisLabel, formatter: (v: number) => fmt(v / 1000, 0) + "k" } }, series: [line("Địa chỉ hoạt động mỗi ngày", tail.map((p) => [p.t, p.active]), "#00C878")] };
    if (active === "puell") return { ...timeChart(theme, (v) => fmt(v, 2)), series: [{ ...line("Puell", s.filter((p) => p.puell !== null).map((p) => [p.t, p.puell]), "#F5C542"), markLine: { silent: true, symbol: "none", lineStyle: { color: "#94A3B8", type: "dashed", width: 1 }, label: { show: false }, data: [{ yAxis: 0.5 }, { yAxis: 1 }] } }] };
    return { ...timeChart(theme, (v) => `${fmt(v / 1e6, 0)} EH/s`), yAxis: { type: "value", scale: true, ...axisStyle(theme), axisLabel: { ...axisStyle(theme).axisLabel, formatter: (v: number) => fmt(v / 1e6, 0) } }, series: [line("Hash rate", tail.map((p) => [p.t, p.hash]), "#FF7A45")] };
  }, [c, active, theme, cur]);

  const cycOption = useMemo<EChartsOption | null>(() => {
    if (!cyc) return null;
    const s = cyc.series.slice(-900);
    const line = (name: string, key: "close" | "ma111" | "ma350x2" | "ma200", color: string, width = 1.5) => ({ name, type: "line" as const, showSymbol: false, data: s.map((p) => [p.t, p[key]]), lineStyle: { color, width }, itemStyle: { color } });
    return { ...timeChart(theme, (v) => `$${fmtPrice(v)}`, { legend: true }), yAxis: { type: "log", ...axisStyle(theme), axisLabel: { ...axisStyle(theme).axisLabel, formatter: (v: number) => fmtUsd(v).replace("$", "") } }, series: [line("Giá Bitcoin", "close", "#F5C542", 1.8), line("MA200 ngày", "ma200", "#9D8CFF"), line("MA111 ngày", "ma111", "#00C878"), line("2 × MA350 ngày", "ma350x2", "#FF4560")] };
  }, [cyc, theme]);

  const last = c?.last, lastDate = last ? dateVi(last.t) : null;
  const mvrv = last?.mvrv ?? null, puell = last?.puell ?? null, mayer = cyc?.mayer ?? null;
  const mvrvRead = mvrv === null ? null : mvrv < 1 ? "dưới giá vốn bình quân – vùng thường là đáy" : mvrv > 3 ? "lãi rất lớn – vùng thường là đỉnh" : mvrv > 2 ? "lãi khá lớn – bắt đầu nóng" : "vùng trung tính";
  const puellRead = puell === null ? null : puell < 0.5 ? "thợ đào thu rất thấp – vùng thường là đáy" : puell > 3 ? "thợ đào thu rất cao – vùng thường là đỉnh" : "vùng bình thường";
  const mayerRead = mayer === null ? null : mayer < 0.8 ? "rẻ so với lịch sử" : mayer > 2.4 ? "quá nóng so với lịch sử" : mayer > 1 ? "trên xu hướng dài hạn" : "dưới xu hướng dài hạn";
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs className="!border-0" tabs={COINS} value={cur} onChange={setCur} />
        {lastDate && <span className="text-sm text-muted">Số liệu on-chain tới ngày {lastDate}</span>}
      </div>
      {q.isError ? <ErrorBox error={q.error} onRetry={() => void q.refetch()} /> : !c || !last ? <Loading rows={6} /> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label={<Explain term="Dòng tiền ra vào sàn">Ròng vào sàn 7 ngày</Explain>} value={c.netflow7d === null ? "–" : signed(c.netflow7d)} valueClass={c.netflow7d === null ? undefined : c.netflow7d > 0 ? "text-down" : "text-up"} sub={c.netflow7d === null ? null : `${c.netflow7d > 0 ? "nạp lên sàn nhiều hơn – áp lực bán" : "rút khỏi sàn nhiều hơn – đang được gom"} · 30 ngày ${c.netflow30d === null ? "–" : signed(c.netflow30d)}`} />
            <StatTile label={<Explain term="Dự trữ trên sàn">Dự trữ trên sàn</Explain>} value={last.exSupply === null ? "–" : `${fmt(last.exSupply / 1e6, 2)} tr ${cur}`} sub={<>{c.exSharePct !== null && `${fmt(c.exSharePct, 1)}% nguồn cung · `}30 ngày <Chg value={c.exSupplyChg30dPct} digits={1} /></>} />
            <StatTile label={<Explain term="Giá thực hiện">Giá thực hiện</Explain>} value={last.realized === null ? "–" : `$${fmtPrice(last.realized)}`} sub={last.price && last.realized ? <>giá đang <Chg value={(last.price / last.realized - 1) * 100} digits={1} /> so với giá vốn bình quân</> : null} />
            <StatTile label={<Explain term="MVRV">MVRV</Explain>} value={mvrv === null ? "–" : fmt(mvrv, 2)} valueClass={mvrv === null ? undefined : mvrv < 1 ? "text-up" : mvrv > 3 ? "text-down" : undefined} sub={mvrvRead} />
            <StatTile label="Địa chỉ hoạt động" value={last.active === null ? "–" : fmt(last.active, 0)} sub={<>trung bình 7 ngày so với 30 ngày trước <Chg value={c.activeChg30dPct} digits={1} /></>} />
            {cur === "BTC" && <StatTile label={<Explain term="Puell">Puell</Explain>} value={puell === null ? "–" : fmt(puell, 2)} valueClass={puell === null ? undefined : puell < 0.5 ? "text-up" : puell > 3 ? "text-down" : undefined} sub={puellRead} />}
            {cur === "BTC" && <StatTile label="Hash rate" value={last.hash === null ? "–" : `${fmt(last.hash / 1e6, 0)} EH/s`} sub="sức mạnh máy đào bảo vệ mạng" />}
          </div>
          <Card className="mt-3" title="Biểu đồ on-chain" right={<Tabs className="!border-0" tabs={charts} value={active} onChange={setChart} />}>
            {option ? <EChart option={option} height={260} /> : <Empty />}
            <p className="mt-2 text-xs text-muted">{active === "flow" ? "Cột đỏ: ngày đó coin nạp lên sàn nhiều hơn rút ra (thường để bán). Cột xanh: rút khỏi sàn nhiều hơn (thường để cất giữ). Một cột lớn đột biến thường là sàn tự chuyển ví của chính mình chứ không phải người dùng nạp rút; số của vài ngày gần nhất còn là số sơ bộ." : active === "reserve" ? "Lượng coin nằm trong ví của các sàn. Giảm dần trong thời gian dài nghĩa là nguồn cung sẵn sàng bán đang ít đi." : active === "realized" ? "Giá thực hiện là giá vốn bình quân của toàn mạng. Giá thị trường rơi xuống dưới đường này là lúc đa số người giữ đang lỗ – lịch sử thường là vùng đáy." : active === "active" ? "Số địa chỉ có giao dịch mỗi ngày – thước đo mức sử dụng mạng." : active === "puell" ? "Dưới 0,5 thợ đào thu quá ít so với cả năm (thường gần đáy); trên 3 là thu quá nhiều (thường gần đỉnh)." : "Hash rate tăng đều nghĩa là thợ đào vẫn đầu tư thêm máy."}</p>
          </Card>
        </>
      )}

      <Card className="mt-3" title="Chỉ báo chu kỳ Bitcoin" subtitle="Tính từ giá giao ngay Binance – áp dụng cho cả thị trường vì altcoin đi theo Bitcoin">
        {daily.isError ? <ErrorBox error={daily.error} onRetry={() => void daily.refetch()} /> : !cyc ? <Loading rows={5} /> : (
          <>
            <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatTile label={<Explain term="Mayer">Mayer Multiple</Explain>} value={mayer === null ? "–" : fmt(mayer, 2)} valueClass={mayer === null ? undefined : mayer < 0.8 ? "text-up" : mayer > 2.4 ? "text-down" : undefined} sub={<>{mayerRead}{cyc.ma200d && <> · MA200 ngày <span className="num">${fmtPrice(cyc.ma200d)}</span></>}</>} />
              <StatTile label={<Explain term="Pi Cycle">Pi Cycle</Explain>} value={cyc.piGapPct === null ? "–" : cyc.piGapPct >= 0 ? "Đã cắt lên" : `còn ${fmt(Math.abs(cyc.piGapPct), 0)}%`} valueClass={cyc.piGapPct !== null && cyc.piGapPct >= -5 ? "text-down" : undefined} sub={cyc.piGapPct === null ? "chưa đủ 350 ngày dữ liệu" : cyc.piGapPct >= 0 ? "MA111 đã vượt 2 × MA350 – tín hiệu đỉnh chu kỳ" : "khoảng cách để MA111 chạm 2 × MA350 (tín hiệu đỉnh)"} />
              <StatTile label="Đường trung bình 200 tuần" value={cyc.ma200w === null ? "–" : `$${fmtPrice(cyc.ma200w)}`} sub={cyc.vs200wPct === null ? "chưa đủ 200 tuần dữ liệu" : <>giá đang <Chg value={cyc.vs200wPct} digits={0} /> so với đường này – đáy các chu kỳ trước đều nằm quanh nó</>} />
            </div>
            {cycOption && <EChart option={cycOption} height={280} />}
          </>
        )}
      </Card>
      <p className="mt-2 text-xs text-muted">Nguồn on-chain: Coin Metrics bản cộng đồng (miễn phí, trễ khoảng một ngày, số ra vào sàn là tổng các sàn mà Coin Metrics nhận diện được – không tách từng sàn như gói trả phí của Glassnode hay CryptoQuant). Các ngưỡng đáy/đỉnh là quy luật thống kê của những chu kỳ trước, không bảo đảm lặp lại.</p>
    </>
  );
}

/* ------------------------------------------------------------------ trang */
function ProInner() {
  const [tab, setTab] = useState<TabKey>("options");
  const liq = useLiquidations();
  return (
    <>
      <PageHeader title="Cao cấp" desc="Những công cụ các nền tảng phân tích bán ở gói đắt nhất – dựng lại từ dữ liệu công khai, không cần tài khoản" />
      <Tabs className="mb-3" tabs={TABS.map((t) => (t.key === "liq" && liq.count > 0 ? { ...t, label: `${t.label} (${liq.count})` } : t))} value={tab} onChange={setTab} />
      {tab === "options" && <OptionsTab />}
      {tab === "term" && <TermTab />}
      {tab === "chain" && <ChainTab />}
      {tab === "liq" && <LiqTab st={liq} />}
    </>
  );
}

export default function ProPage() {
  return <ClientOnly fallback={<Loading rows={8} />}><ProInner /></ClientOnly>;
}
