"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Card, Chg, DataTable, Empty, ErrorBox, Explain, Loading, Modal, PageHeader, StatTile, Tabs, type Column } from "@/components/ui";
import { EChart, axisStyle, timeChart, type EChartsOption } from "@/components/charts/EChart";
import { fetchWallet, isAddress } from "@/data/pro";
import { fetchCgMarkets, fetchProtocols, fetchStable, fetchTrendingPools, fetchWhales, type Pool, type ProtocolGroup, type ProtocolRow, type Whale, type WhaleChange } from "@/data/sources";
import { changeClass, fmt, fmtAgo, fmtPrice, fmtUsd } from "@/lib/format";
import { useUI } from "@/store/ui";

type TabKey = "whales" | "stable" | "dex" | "protocols";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const signed = (v: number | null) => (v === null ? "–" : `${v >= 0 ? "+" : "−"}${fmtUsd(Math.abs(v))}`);
const dayTime = (t: number) => new Date(t).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const DIR_VI: Record<string, string> = { "Open Long": "Mở long", "Open Short": "Mở short", "Close Long": "Đóng long", "Close Short": "Đóng short", "Long > Short": "Đảo long sang short", "Short > Long": "Đảo short sang long", Buy: "Mua", Sell: "Bán" };
const spanText = (days: number) => (days < 1 / 24 ? `${fmt(Math.max(1, days * 1440), 0)} phút` : days < 1 ? `${fmt(days * 24, 0)} giờ` : `${fmt(days, 0)} ngày`);
const CHANGE_LABEL: Record<WhaleChange["kind"], string> = { open: "Mở mới", close: "Đóng hết", add: "Tăng thêm", cut: "Giảm bớt", flip: "Đảo chiều sang" };

/** Hồ sơ một ví Hyperliquid bất kỳ: vị thế, đường tài sản, lãi lỗ, các lệnh gần nhất – đọc thẳng từ chuỗi công khai. */
function WalletModal({ address, name, onClose }: { address: string; name?: string | null; onClose: () => void }) {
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
            <StatTile label="Tài khoản phái sinh" value={fmtUsd(p.accountUsd)} sub={`đang mở ${fmtUsd(p.notionalUsd)} vị thế`} />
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
          <p className="mt-3 text-[11px] text-muted">Hyperliquid chỉ trả 2.000 lệnh khớp gần nhất (không tính lệnh giao ngay), nên tỷ lệ có lãi và phần đã chốt chỉ tính trên khoảng đó – với ví giao dịch tự động, khoảng đó có khi chỉ là vài phút. Lãi lỗ ở đây là của tài khoản phái sinh; ví có thể còn tài sản ở nơi khác mà ứng dụng không thấy.</p>
        </>
      )}
    </Modal>
  );
}

/** Ô nhập địa chỉ để soi một ví bất kỳ. */
function WalletLookup({ onOpen }: { onOpen: (address: string) => void }) {
  const [text, setText] = useState("");
  const ok = isAddress(text);
  return (
    <Card className="mt-3" title="Soi một ví bất kỳ" subtitle="Dán địa chỉ ví Hyperliquid (0x…) để xem vị thế, đường tài sản và lịch sử lệnh">
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (ok) onOpen(text.trim()); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="0x…" spellCheck={false} autoCapitalize="off" autoCorrect="off" className="num min-w-0 flex-1 rounded-lg border border-border bg-card-2 px-3 py-2 text-sm outline-none focus:border-brand" aria-label="Địa chỉ ví" />
        <button type="submit" disabled={!ok} className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Soi ví</button>
      </form>
      {text.trim() !== "" && !ok && <p className="mt-1.5 text-xs text-muted">Địa chỉ phải bắt đầu bằng 0x và có đủ 40 ký tự sau đó.</p>}
    </Card>
  );
}

function NoSnapshot({ what, error, retry }: { what: string; error: unknown; retry: () => void }) {
  return (
    <Card>
      <ErrorBox error={error} onRetry={retry} />
      <p className="mt-2 text-sm text-muted">{what} do GitHub tính sẵn theo lịch mỗi giờ rồi ứng dụng mới đọc. Nếu vừa cài đặt xong, lượt tính đầu tiên có thể chưa chạy.</p>
    </Card>
  );
}

function WhalesTab() {
  const theme = useUI((s) => s.theme);
  const [profile, setProfile] = useState<{ address: string; name?: string | null } | null>(null);
  const q = useQuery({ queryKey: ["whales"], queryFn: fetchWhales, staleTime: 10 * 60_000, retry: 0 });
  const option = useMemo<EChartsOption | null>(() => {
    if (!q.data) return null;
    const top = q.data.byCoin.slice(0, 12);
    const ax = axisStyle(theme);
    return {
      grid: { left: 4, right: 12, top: 28, bottom: 2, containLabel: true },
      legend: { top: 0, left: 0, textStyle: { color: ax.axisLabel.color, fontSize: 11 }, itemWidth: 14, itemHeight: 8 },
      tooltip: { trigger: "axis", axisPointer: { type: "shadow" }, valueFormatter: (v) => fmtUsd(Math.abs(Number(v))) },
      xAxis: { type: "value", ...ax, axisLabel: { ...ax.axisLabel, formatter: (v: number) => fmtUsd(Math.abs(v)).replace("$", "") } },
      yAxis: { type: "category", inverse: true, ...ax, splitLine: { show: false }, data: top.map((c) => c.coin) },
      series: [
        { name: "Long", type: "bar", stack: "x", data: top.map((c) => c.longUsd), itemStyle: { color: "#00C878" } },
        { name: "Short", type: "bar", stack: "x", data: top.map((c) => -c.shortUsd), itemStyle: { color: "#FF4560" } },
      ],
    };
  }, [q.data, theme]);
  if (q.isError) return <NoSnapshot what="Vị thế của ví lớn" error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Card><Loading rows={8} /></Card>;
  const d = q.data;
  const long = d.byCoin.reduce((s, c) => s + c.longUsd, 0), shortUsd = d.byCoin.reduce((s, c) => s + c.shortUsd, 0);
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Số ví theo dõi" value={d.whales.length} sub={`chọn từ ${fmt(d.scanned)} tài khoản`} />
        <StatTile label="Tổng lệnh long" value={fmtUsd(long)} valueClass="t-up" />
        <StatTile label="Tổng lệnh short" value={fmtUsd(shortUsd)} valueClass="t-down" />
        <StatTile label="Nghiêng về" value={long >= shortUsd ? "Long" : "Short"} valueClass={long >= shortUsd ? "t-up" : "t-down"} sub={`${fmt((Math.max(long, shortUsd) / (long + shortUsd || 1)) * 100, 0)}% giá trị vị thế`} />
      </div>
      <Card className="mt-3" title="Ví lớn đang đặt cược vào đâu" subtitle={`Ảnh chụp ${fmtAgo(d.asOf)} · ${d.rule}`}>
        {option && <EChart option={option} height={360} />}
        <p className="mt-1 text-[11px] text-muted">Thanh xanh bên phải là giá trị lệnh long, thanh đỏ bên trái là lệnh short. Trong nhóm có cả quỹ tạo lập thị trường và ví phòng hộ, nên lệnh short lớn chưa chắc là đặt cược giá giảm.</p>
      </Card>
      <Card className="mt-3" title="Ví lớn vừa làm gì" subtitle="Thay đổi vị thế từ 250 nghìn USD giữa các lần chụp (mỗi giờ), giữ 7 ngày">
        {!d.changes ? <Empty text="Ảnh chụp hiện tại chưa có phần này – sẽ có sau lần chụp kế tiếp." /> : d.changes.length === 0 ? <Empty text="Chưa ghi nhận thay đổi nào. Cần ít nhất hai lần chụp liên tiếp để so sánh." /> : (
          <div className="max-h-96 overflow-y-auto">
            {d.changes.slice(0, 40).map((c, i) => (
              <div key={`${c.t}${c.address}${c.coin}${i}`} className="grid grid-cols-[4.6rem_1fr_auto] items-center gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
                <span className="num text-xs text-muted">{fmtAgo(c.t)}</span>
                <span className="min-w-0">
                  <button className="max-w-full truncate font-medium hover:text-brand" onClick={() => setProfile({ address: c.address, name: c.name })}>{c.name ?? short(c.address)}</button>
                  <div className="text-xs">{CHANGE_LABEL[c.kind]} <span className={c.side === "long" ? "t-up" : "t-down"}>{c.side === "long" ? "long" : "short"}</span> <span className="font-semibold">{c.coin}</span>{c.kind !== "close" && <span className="num text-muted"> · đang cầm {fmtUsd(c.usd)}</span>}</div>
                </span>
                <span className="num font-semibold">{fmtUsd(c.movedUsd)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-1 text-[11px] text-muted">Tính theo số lượng coin chứ không theo USD, nên giá chạy không bị tính nhầm là mua bán. Cột phải là giá trị phần vừa thay đổi. Bấm tên ví để xem hồ sơ.</p>
      </Card>
      <WalletLookup onOpen={(address) => setProfile({ address })} />
      {profile && <WalletModal address={profile.address} name={profile.name} onClose={() => setProfile(null)} />}
      <Card className="mt-3" title="Từng ví" subtitle="Bấm tên ví để xem hồ sơ · địa chỉ ví là dữ liệu công khai trên chuỗi của Hyperliquid">
        <div className="space-y-3">
          {d.whales.map((w: Whale) => (
            <div key={w.address} className="border-b border-border/60 pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <button className="text-left font-medium hover:text-brand" onClick={() => setProfile({ address: w.address, name: w.name })}>{w.name ?? short(w.address)}{w.name && <span className="ml-2 text-xs text-muted">{short(w.address)}</span>}</button>
                <span className="text-xs text-muted num">Tài khoản {fmtUsd(w.accountUsd)} · lãi tháng <span className={(w.pnlMonth ?? 0) >= 0 ? "t-up" : "t-down"}>{fmtUsd(w.pnlMonth)}</span> · lũy kế {fmtUsd(w.pnlAll)}</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {w.positions.map((p) => (
                  <span key={`${p.coin}-${p.side}`} className="pill num border border-border" title={`Vào ${p.entry ? `$${fmtPrice(p.entry)}` : "?"}${p.liq ? ` · thanh lý $${fmtPrice(p.liq)}` : ""}${p.pnl !== null ? ` · lãi/lỗ chưa chốt ${fmtUsd(p.pnl)}` : ""}`}>
                    <span className={p.side === "long" ? "t-up" : "t-down"}>{p.side === "long" ? "Long" : "Short"}</span> {p.coin} {fmtUsd(p.usd)}{p.leverage ? ` · ${fmt(p.leverage, 0)}x` : ""}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function StableTab() {
  const theme = useUI((s) => s.theme);
  const q = useQuery({ queryKey: ["stable"], queryFn: fetchStable, staleTime: 30 * 60_000, retry: 0 });
  const option = useMemo<EChartsOption | null>(() => {
    if (!q.data) return null;
    return { ...timeChart(theme, (v) => fmtUsd(v), { yearOnAxis: true }), series: [{ name: "Tổng cung stablecoin neo USD", type: "line", showSymbol: false, data: q.data.series, lineStyle: { color: "#00C878", width: 1.5 }, areaStyle: { color: "rgba(0,200,120,0.10)" } }] };
  }, [q.data, theme]);
  if (q.isError) return <NoSnapshot what="Chuỗi tổng cung stablecoin" error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Card><Loading rows={8} /></Card>;
  const s = q.data.series, now = s[s.length - 1][1];
  const chg = (days: number) => (s.length > days ? (now / s[s.length - 1 - days][1] - 1) * 100 : null);
  const delta = (days: number) => (s.length > days ? now - s[s.length - 1 - days][1] : null);
  return (
    <>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile label="Tổng cung hiện tại" value={fmtUsd(now)} sub="stablecoin neo USD" />
        <StatTile label="7 ngày" value={<Chg value={chg(7)} />} sub={fmtUsd(delta(7))} />
        <StatTile label="30 ngày" value={<Chg value={chg(30)} />} sub={fmtUsd(delta(30))} />
        <StatTile label="90 ngày" value={<Chg value={chg(90)} />} sub={fmtUsd(delta(90))} />
      </div>
      <Card className="mt-3" title="Tổng cung stablecoin" subtitle={`DefiLlama · ảnh chụp ${fmtAgo(q.data.asOf)}`}>
        {option && <EChart option={option} height={300} />}
        <p className="mt-1 text-[11px] text-muted">Cung stablecoin tăng nghĩa là có thêm USD được đưa lên chuỗi – sức mua tiềm năng. Giảm nghĩa là tiền đang rút khỏi thị trường crypto.</p>
      </Card>
    </>
  );
}

function DexTab() {
  const q = useQuery({ queryKey: ["dex-trending"], queryFn: fetchTrendingPools, staleTime: 2 * 60_000 });
  const columns: Column<Pool>[] = [
    { key: "name", label: "Cặp giao dịch", sortValue: (p) => p.name, render: (p) => <div><span className="font-semibold">{p.name}</span><div className="text-[11px] text-muted">{p.network}</div></div> },
    { key: "price", label: "Giá (USD)", align: "right", sortValue: (p) => p.priceUsd, render: (p) => fmtPrice(p.priceUsd) },
    { key: "chg", label: "24 giờ", align: "right", sortValue: (p) => p.chg24h, render: (p) => <Chg value={p.chg24h} digits={1} /> },
    { key: "vol", label: "Giao dịch 24 giờ", align: "right", sortValue: (p) => p.vol24h, render: (p) => fmtUsd(p.vol24h) },
    { key: "liq", label: "Thanh khoản", align: "right", sortValue: (p) => p.liquidity, render: (p) => fmtUsd(p.liquidity) },
  ];
  if (q.isError) return <Card><ErrorBox error={q.error} onRetry={() => void q.refetch()} /></Card>;
  return (
    <Card padded={false} title="Pool DEX đang được chú ý" subtitle="GeckoTerminal – xếp theo mức quan tâm, trên mọi chuỗi">
      {q.data ? <DataTable rows={q.data} columns={columns} rowKey={(p) => `${p.network}-${p.address}`} pageSize={20} compact /> : <div className="p-4"><Loading rows={8} /></div>}
      <p className="px-4 pb-3 pt-1 text-[11px] text-muted">Phần lớn là token mới, thanh khoản mỏng, rủi ro mất trắng rất cao. Bảng này chỉ cho biết đám đông đang nhìn vào đâu.</p>
    </Card>
  );
}

/**
 * Dự án mẹ / chuỗi trên DefiLlama -> mã token trên CoinGecko, kèm từ khóa phải có trong tên coin để không ghép nhầm
 * hai token trùng mã. Dự án không có token (Tether, Circle, Polymarket, Base…) thì không định giá được.
 */
const TOKEN_OF: Record<string, [symbol: string, nameHint: RegExp]> = {
  bitcoin: ["BTC", /bitcoin/i], ethereum: ["ETH", /ethereum/i], solana: ["SOL", /solana/i], bsc: ["BNB", /bnb/i], tron: ["TRX", /tron/i],
  arbitrum: ["ARB", /arbitrum/i], optimism: ["OP", /optimism/i], "op-mainnet": ["OP", /optimism/i], avalanche: ["AVAX", /avalanche/i], polygon: ["POL", /pol/i],
  ton: ["TON", /toncoin|open network/i], sui: ["SUI", /sui/i], aptos: ["APT", /aptos/i], "near-protocol": ["NEAR", /near/i],
  hyperliquid: ["HYPE", /hyperliquid/i], aave: ["AAVE", /aave/i], pump: ["PUMP", /pump/i], uniswap: ["UNI", /uniswap/i], morpho: ["MORPHO", /morpho/i],
  lido: ["LDO", /lido/i], maker: ["SKY", /sky/i], ethena: ["ENA", /ethena/i], jupiter: ["JUP", /jupiter/i], "ether-fi": ["ETHFI", /ether/i],
  justlend: ["JST", /just/i], spark: ["SPK", /spark/i], meteora: ["MET", /meteora/i], pancakeswap: ["CAKE", /pancake/i], "aero-protocol": ["AERO", /aero/i],
  "ondo-finance": ["ONDO", /ondo/i], lighter: ["LIT", /lighter/i], raydium: ["RAY", /raydium/i], "maple-finance": ["SYRUP", /maple|syrup/i],
  "world-liberty-financial": ["WLFI", /world liberty/i], "trust-wallet": ["TWT", /trust/i], chainlink: ["LINK", /chainlink/i], "curve-finance": ["CRV", /curve/i],
  jito: ["JTO", /jito/i], astherus: ["ASTER", /aster/i], "thorchain-dex": ["RUNE", /thorchain/i], thorchain: ["RUNE", /thorchain/i], orca: ["ORCA", /orca/i],
  cowswap: ["COW", /cow/i], "kamino-finance": ["KMNO", /kamino/i], gmx: ["GMX", /gmx/i], dydx: ["DYDX", /dydx/i], pendle: ["PENDLE", /pendle/i],
  "compound-finance": ["COMP", /compound/i], sushi: ["SUSHI", /sushi/i], sanctum: ["CLOUD", /sanctum|cloud/i], fluid: ["FLUID", /fluid/i], drift: ["DRIFT", /drift/i],
};
type Valued = ProtocolGroup & { symbol: string; cap: number; pf: number | null; ps: number | null; yieldPct: number | null };

/** Định giá kiểu Token Terminal: vốn hóa token chia cho phí / doanh thu 30 ngày quy ra cả năm. */
function ValuationTable({ groups, asOf }: { groups: ProtocolGroup[]; asOf: number }) {
  const cg = useQuery({ queryKey: ["cg-markets"], queryFn: fetchCgMarkets, staleTime: 10 * 60_000, retry: 1 });
  const rows = useMemo<Valued[]>(() => {
    if (!cg.data) return [];
    const out: Valued[] = [];
    for (const g of groups) {
      const m = TOKEN_OF[g.key], coin = m ? cg.data.get(m[0]) : undefined;
      if (!m || !coin?.cap || !m[1].test(coin.name)) continue;
      const feesY = g.fees30d * (365 / 30), revY = g.rev30d * (365 / 30);
      out.push({ ...g, symbol: m[0], cap: coin.cap, pf: feesY > 0 ? coin.cap / feesY : null, ps: revY > 0 ? coin.cap / revY : null, yieldPct: revY > 0 ? (revY / coin.cap) * 100 : null });
    }
    return out;
  }, [groups, cg.data]);
  const ratio = (v: number | null) => (v === null ? "–" : v >= 1000 ? `${fmt(v, 0)}×` : `${fmt(v, 1)}×`);
  const columns: Column<Valued>[] = [
    { key: "name", label: "Dự án", sortValue: (p) => p.name, render: (p) => <div><span className="font-semibold">{p.name}</span> <span className="num text-xs text-muted">{p.symbol}</span><div className="text-[11px] text-muted">{p.kind === "chain" ? "Chuỗi" : p.category ?? "–"}{p.parts > 1 ? ` · gộp ${p.parts} sản phẩm` : ""}</div></div> },
    { key: "cap", label: "Vốn hóa token", align: "right", sortValue: (p) => p.cap, render: (p) => fmtUsd(p.cap) },
    { key: "f30", label: "Phí 30 ngày", align: "right", sortValue: (p) => p.fees30d, render: (p) => fmtUsd(p.fees30d) },
    { key: "r30", label: "Doanh thu 30 ngày", align: "right", sortValue: (p) => p.rev30d, render: (p) => fmtUsd(p.rev30d) },
    { key: "pf", label: <Explain term="P/F" />, align: "right", sortValue: (p) => p.pf, render: (p) => ratio(p.pf) },
    { key: "ps", label: <Explain term="P/S" />, align: "right", sortValue: (p) => p.ps, render: (p) => <span className={clsx("font-semibold", p.ps !== null && p.ps < 15 ? "t-up" : p.ps !== null && p.ps > 100 ? "t-down" : "")}>{ratio(p.ps)}</span> },
    { key: "yield", label: "Doanh thu / vốn hóa", align: "right", sortValue: (p) => p.yieldPct, render: (p) => (p.yieldPct === null ? "–" : `${fmt(p.yieldPct, 1)}%/năm`) },
  ];
  return (
    <Card padded={false} title="Định giá theo phí và doanh thu" subtitle={`Vốn hóa từ CoinGecko, phí và doanh thu từ DefiLlama (ảnh chụp ${fmtAgo(asOf)}), 30 ngày quy ra cả năm`}>
      {cg.isError ? <div className="p-4"><ErrorBox error={cg.error} onRetry={() => void cg.refetch()} /></div> : !cg.data ? <div className="p-4"><Loading rows={8} /></div> : rows.length === 0 ? <div className="p-4"><Empty text="Chưa ghép được dự án nào với token trong 250 coin lớn nhất." /></div> : <DataTable rows={rows} columns={columns} rowKey={(p) => p.key} defaultSort="ps" defaultDesc={false} pageSize={60} compact />}
      <p className="px-4 pb-3 pt-1 text-[11px] text-muted">P/S thấp là token rẻ so với số tiền dự án thật sự giữ lại; P/F dùng toàn bộ phí người dùng trả, kể cả phần chia lại cho người cung cấp thanh khoản. Chỉ gồm dự án có token nằm trong 250 coin vốn hóa lớn nhất và ghép tay được với DefiLlama – dự án không có token (Tether, Circle, Polymarket, Base…) không định giá được. Doanh thu 30 ngày có thể đột biến, và không phải token nào cũng được chia doanh thu.</p>
    </Card>
  );
}

function ProtocolsTab() {
  const [view, setView] = useState<"fees" | "value">("fees");
  const q = useQuery({ queryKey: ["protocols"], queryFn: fetchProtocols, staleTime: 30 * 60_000, retry: 0 });
  const columns: Column<ProtocolRow>[] = [
    { key: "name", label: "Giao thức", sortValue: (p) => p.name, render: (p) => <div><span className="font-semibold">{p.name}</span><div className="text-[11px] text-muted">{p.category ?? "–"}</div></div> },
    { key: "f30", label: "Phí 30 ngày", align: "right", sortValue: (p) => p.fees30d, render: (p) => fmtUsd(p.fees30d) },
    { key: "r30", label: "Doanh thu 30 ngày", align: "right", sortValue: (p) => p.rev30d, render: (p) => fmtUsd(p.rev30d) },
    { key: "keep", label: "Giữ lại", align: "right", sortValue: (p) => (p.fees30d && p.rev30d !== null ? p.rev30d / p.fees30d : null), render: (p) => (p.fees30d && p.rev30d !== null ? `${fmt((p.rev30d / p.fees30d) * 100, 0)}%` : "–") },
    { key: "chg", label: "So với 30 ngày trước", align: "right", sortValue: (p) => p.chg30d, render: (p) => <Chg value={p.chg30d} digits={0} /> },
    { key: "f1y", label: "Phí 1 năm", align: "right", sortValue: (p) => p.fees1y, render: (p) => fmtUsd(p.fees1y) },
    { key: "f24", label: "Phí 24 giờ", align: "right", sortValue: (p) => p.fees24h, render: (p) => fmtUsd(p.fees24h) },
  ];
  if (q.isError) return <NoSnapshot what="Bảng phí và doanh thu giao thức" error={q.error} retry={() => void q.refetch()} />;
  const switcher = <Tabs className="mb-3 !border-0" tabs={[{ key: "fees", label: "Phí và doanh thu" }, { key: "value", label: "Định giá P/F, P/S" }]} value={view} onChange={setView} />;
  if (view === "value") return <>{switcher}{!q.data ? <Card><Loading rows={8} /></Card> : !q.data.groups ? <Card><Empty text="Ảnh chụp hiện tại chưa có số liệu gộp theo dự án – sẽ có sau lần chụp kế tiếp (mỗi giờ)." /></Card> : <ValuationTable groups={q.data.groups} asOf={q.data.asOf} />}</>;
  return (
    <>{switcher}
    <Card padded={false} title="Giao thức thu phí nhiều nhất" subtitle={q.data ? `DefiLlama · ảnh chụp ${fmtAgo(q.data.asOf)} · phí là tiền người dùng trả, doanh thu là phần giao thức giữ lại` : undefined}>
      {q.data ? <DataTable rows={q.data.protocols} columns={columns} rowKey={(p) => p.slug} defaultSort="f30" pageSize={25} compact /> : <div className="p-4"><Loading rows={8} /></div>}
    </Card>
    </>
  );
}

export default function WhalesPage() {
  const [tab, setTab] = useState<TabKey>("whales");
  return (
    <>
      <PageHeader title="Ví lớn và dòng tiền trên chuỗi" desc="Những thứ biểu đồ giá không cho thấy: ai đang cầm vị thế, tiền mới có vào không, giao thức nào thật sự có doanh thu" />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ key: "whales", label: "Ví lớn Hyperliquid" }, { key: "stable", label: "Stablecoin" }, { key: "dex", label: "Pool DEX" }, { key: "protocols", label: "Doanh thu giao thức" }]} />
      {tab === "whales" ? <WhalesTab /> : tab === "stable" ? <StableTab /> : tab === "dex" ? <DexTab /> : <ProtocolsTab />}
    </>
  );
}
