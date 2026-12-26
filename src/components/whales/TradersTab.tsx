"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Card, DataTable, Empty, ErrorBox, Explain, Loading, StatTile, type Column } from "@/components/ui";
import { compareCohorts, diffPositions, longShare, median } from "@/core/positions.mjs";
import { fetchPerpPositions } from "@/data/pro";
import { fetchTraders, fetchWhales, type SmallTrader, type TraderSnapshot, type WhaleChange } from "@/data/sources";
import { useLiveStatus } from "@/data/stream";
import { changeClass, fmt, fmtAgo, fmtPct, fmtUsd } from "@/lib/format";
import { useNow } from "@/lib/useMounted";
import { CHANGE_LABEL, WalletModal, short, signed } from "./WalletModal";

type PosMap = Record<string, { size: number; usd: number }>;
type Baseline = { t: number; pos: PosMap };
type Feed = { events: WhaleChange[]; done: number; total: number; passAt: number | null; failed: number };

const STORE_KEY = "cv-trader-feed";
const LIVE_MIN_USD = 200; // thay đổi nhỏ hơn mức này không báo
const PASS_MS = 60_000; // mỗi phút quét lại cả nhóm một lượt
const GAP_MS = 400; // nghỉ giữa hai ví, giữ nhịp thấp hơn nhiều so với giới hạn của Hyperliquid
const KEEP_MS = 24 * 3_600_000;
const KEEP_EVENTS = 80;
const dayMonth = (t: number) => new Date(t).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });

function loadStore(): { base: Record<string, Baseline>; events: WhaleChange[] } {
  try {
    const j = JSON.parse(localStorage.getItem(STORE_KEY) ?? "null") as { base?: Record<string, Baseline>; events?: WhaleChange[] } | null;
    if (j && typeof j === "object") return { base: j.base ?? {}, events: Array.isArray(j.events) ? j.events : [] };
  } catch {
    // bộ nhớ trình duyệt bị chặn hoặc dữ liệu hỏng: coi như chưa có gì
  }
  return { base: {}, events: [] };
}

/**
 * Tự hỏi Hyperliquid vị thế của từng trader trong nhóm, mỗi phút một lượt, và ghi lại chỗ khác so với lần đọc trước.
 * Mốc so sánh ban đầu là ảnh chụp mỗi giờ; mốc và các tín hiệu đã thấy được lưu trên máy để mở lại không bị báo trùng.
 * Tạm dừng khi ứng dụng bị ẩn hoặc khi người dùng tắt chế độ trực tiếp.
 */
function useTraderFeed(snap: TraderSnapshot | undefined, enabled: boolean): Feed {
  const [feed, setFeed] = useState<Feed>({ events: [], done: 0, total: 0, passAt: null, failed: 0 });
  useEffect(() => {
    if (!snap || !enabled) return;
    let stop = false;
    const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
    const store = loadStore();
    const base = new Map<string, Baseline>();
    for (const m of snap.traders) {
      const saved = store.base[m.address];
      base.set(m.address, saved && saved.t > snap.asOf ? saved : { t: snap.asOf, pos: Object.fromEntries(m.positions.map((p) => [p.coin, { size: p.size, usd: p.usd }])) });
    }
    let events = store.events.filter((e) => Date.now() - e.t < KEEP_MS && base.has(e.address));
    const persist = () => {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ base: Object.fromEntries(base), events: events.slice(0, KEEP_EVENTS) }));
      } catch {
        // hết chỗ lưu thì thôi, lần mở sau so lại với ảnh chụp
      }
    };
    const total = snap.traders.length;
    void (async () => {
      setFeed((f) => ({ ...f, events, total }));
      while (!stop) {
        const started = Date.now();
        let done = 0, failed = 0;
        for (const m of snap.traders) {
          while (!stop && document.hidden) await wait(1_000);
          if (stop) return;
          let found: WhaleChange[] = [];
          try {
            const cur = await fetchPerpPositions(m.address);
            const was = base.get(m.address);
            const t = Date.now();
            if (was) found = diffPositions(was.pos, cur.positions, { minUsd: LIVE_MIN_USD }).map((c) => ({ t, since: was.t, address: m.address, name: m.name, ...c }));
            base.set(m.address, { t, pos: cur.positions });
          } catch {
            failed += 1;
          }
          if (stop) return;
          done += 1;
          if (found.length) {
            events = [...found, ...events].slice(0, KEEP_EVENTS);
            persist();
          }
          if (found.length || done % 5 === 0 || done === total) {
            const snapshotOf = { events, done, total, failed };
            setFeed((f) => ({ ...f, ...snapshotOf }));
          }
          await wait(GAP_MS);
        }
        persist();
        const passAt = Date.now(), lastFailed = failed;
        setFeed({ events, done: total, total, passAt, failed: lastFailed });
        while (!stop && Date.now() - started < PASS_MS) await wait(1_000);
      }
    })();
    return () => {
      stop = true;
      persist();
    };
  }, [snap, enabled]);
  return feed;
}

/** Thanh ngang chia phần long (xanh) và short (đỏ). */
function LeanBar({ pct }: { pct: number }) {
  return (
    <span className="flex h-2 w-full overflow-hidden rounded-full bg-down/70" aria-hidden>
      <span className="h-full bg-up" style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

const VERDICT: Record<"same" | "opposite" | "unclear", { text: string; cls: string }> = {
  opposite: { text: "Ngược chiều", cls: "border-ref/60 text-ref" },
  same: { text: "Cùng chiều", cls: "border-border text-muted" },
  unclear: { text: "Chưa rõ", cls: "border-border text-muted" },
};

export function TradersTab() {
  const live = useLiveStatus();
  const now = useNow(60_000);
  const [profile, setProfile] = useState<{ address: string; name?: string | null } | null>(null);
  const q = useQuery({ queryKey: ["traders"], queryFn: fetchTraders, staleTime: 10 * 60_000, retry: 0 });
  const whales = useQuery({ queryKey: ["whales"], queryFn: fetchWhales, staleTime: 10 * 60_000, retry: 0 });
  const feed = useTraderFeed(q.data, live.enabled);

  const d = q.data;
  const cohort = useMemo(() => (d && whales.data ? compareCohorts(whales.data.byCoin, d.byCoin, { minSmall: 3 }) : []), [d, whales.data]);
  // Tín hiệu máy này tự thấy xếp trước; tín hiệu từ ảnh chụp mỗi giờ chỉ thêm vào khi máy chưa thấy cùng việc đó.
  const events = useMemo(() => {
    if (!d) return [];
    const same = (a: WhaleChange, b: WhaleChange) => a.address === b.address && a.coin === b.coin && a.kind === b.kind && a.side === b.side && Math.abs(a.t - b.t) < 2 * 3_600_000;
    const hourly = d.changes.filter((c) => !feed.events.some((e) => same(e, c)));
    return [...feed.events, ...hourly].sort((a, b) => b.t - a.t).slice(0, 60);
  }, [d, feed.events]);

  if (q.isError) {
    return (
      <Card>
        <ErrorBox error={q.error} onRetry={() => void q.refetch()} />
        <p className="mt-2 text-sm text-muted">Nhóm trader nhỏ do GitHub chọn sẵn theo lịch mỗi giờ rồi ứng dụng mới đọc. Nếu vừa cập nhật ứng dụng, lượt chọn đầu tiên có thể chưa chạy.</p>
      </Card>
    );
  }
  if (!d) return <Card><Loading rows={8} /></Card>;

  const holding = d.traders.filter((m) => m.positions.length > 0);
  const longUsd = d.byCoin.reduce((s, c) => s + c.longUsd, 0), shortUsd = d.byCoin.reduce((s, c) => s + c.shortUsd, 0);
  const levMid = median(holding.map((m) => m.lev));
  const trackDays = (now - d.track.since) / 86_400_000;
  const columns: Column<SmallTrader>[] = [
    { key: "who", label: "Trader", sortValue: (m) => m.address, render: (m) => <div><span className="num font-medium">{m.name ?? short(m.address)}</span><div className="text-[11px] text-muted">{m.bornAt ? `tài khoản ${fmt((now - m.bornAt) / 86_400_000, 0)} ngày tuổi` : "chưa rõ tuổi tài khoản"}</div></div> },
    { key: "acct", label: "Tài khoản", align: "right", sortValue: (m) => m.accountUsd, render: (m) => fmtUsd(m.accountUsd) },
    { key: "roi", label: "Lãi 30 ngày", align: "right", sortValue: (m) => m.roiMonth, render: (m) => <div className={changeClass(m.roiMonth)}>{m.roiMonth === null ? "–" : fmtPct(m.roiMonth * 100, 0)}<div className="text-[11px] text-muted">{signed(m.perpMonth ?? m.pnlMonth)}</div></div> },
    { key: "all", label: "Lũy kế phái sinh", align: "right", sortValue: (m) => m.perpAll, render: (m) => <span className={changeClass(m.perpAll)}>{signed(m.perpAll)}</span> },
    { key: "dd", label: <Explain term="Sụt giảm lớn nhất">Sụt giảm</Explain>, align: "right", sortValue: (m) => m.ddMonth, render: (m) => (m.ddMonth === null ? "–" : `${fmt(m.ddMonth * 100, 0)}%`) },
    { key: "lev", label: <Explain term="Đòn bẩy đang dùng">Đòn bẩy</Explain>, align: "right", sortValue: (m) => m.lev, render: (m) => (m.positions.length ? `${fmt(m.lev, 1)}x` : <span className="text-muted">không cầm gì</span>) },
    { key: "upnl", label: "Đang treo", align: "right", sortValue: (m) => m.upnl, render: (m) => (m.positions.length ? <span className={changeClass(m.upnl)}>{signed(m.upnl)}</span> : "–") },
    { key: "since", label: <Explain term="Từ lúc theo dõi">Từ lúc theo dõi</Explain>, align: "right", sortValue: (m) => m.sinceUsd, render: (m) => (m.sinceUsd === 0 && now - m.since < 86_400_000 ? <span className="text-muted">mới vào</span> : <div className={changeClass(m.sinceUsd)}>{signed(m.sinceUsd)}<div className="text-[11px] text-muted">từ {dayMonth(m.since)}</div></div>) },
    { key: "pos", label: "Vị thế lớn nhất", sortValue: (m) => m.positions[0]?.usd ?? 0, render: (m) => (m.positions.length === 0 ? <span className="text-muted">–</span> : <span className="flex items-center gap-1 whitespace-nowrap">{m.positions.slice(0, 1).map((p) => <span key={p.coin} className="pill num border border-border"><span className={p.side === "long" ? "t-up" : "t-down"}>{p.side === "long" ? "Long" : "Short"}</span> {p.coin} {fmtUsd(p.usd)}</span>)}{m.positions.length > 1 && <span className="text-[11px] text-muted">+{m.positions.length - 1}</span>}</span>) },
  ];

  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Trader đang theo dõi" value={d.traders.length} sub={`lọc từ ${fmt(d.pool)} ứng viên trong ${fmt(d.scanned)} tài khoản`} />
        <StatTile label="Đang cầm vị thế" value={`${holding.length}/${d.traders.length}`} sub={levMid === null ? "cả nhóm đang đứng ngoài" : `đòn bẩy trung vị ${fmt(levMid, 1)}x`} />
        <StatTile label="Nhóm nghiêng về" value={longUsd + shortUsd === 0 ? "–" : longUsd >= shortUsd ? "Long" : "Short"} valueClass={longUsd + shortUsd === 0 ? undefined : longUsd >= shortUsd ? "t-up" : "t-down"} sub={longUsd + shortUsd === 0 ? "chưa ai mở lệnh" : `${fmt((Math.max(longUsd, shortUsd) / (longUsd + shortUsd)) * 100, 0)}% của ${fmtUsd(longUsd + shortUsd)} vị thế`} />
        <StatTile label={<Explain term="Từ lúc theo dõi">Từ lúc theo dõi</Explain>} value={trackDays < 1 ? "Mới bắt đầu" : `${d.track.up}/${d.track.members} đang lãi`} valueClass={trackDays < 1 ? undefined : changeClass(d.track.sumUsd)} sub={trackDays < 1 ? `bắt đầu ${fmtAgo(d.track.since)}, chưa đủ để kết luận` : `tổng ${signed(d.track.sumUsd)} · trung vị ${fmtPct(d.track.medianPct, 1)} · ${fmt(trackDays, 0)} ngày`} />
      </div>
      <p className="mt-2 text-xs text-muted">Tiêu chí: {d.rule}. Lúc vào nhóm ai cũng đang lãi vì đó là điều kiện chọn, nên đừng đọc cột lãi 30 ngày như năng lực; cột &quot;Từ lúc theo dõi&quot; mới cho biết họ có giữ được phong độ không. Ai đã vào nhóm thì ở lại ít nhất 30 ngày dù thắng hay thua.</p>

      <Card className="mt-3" title="Tín hiệu gần tức thời" subtitle={!live.enabled ? "Đang tắt – bật nút Trực tiếp ở thanh trên cùng để ứng dụng tự hỏi vị thế từng ví" : feed.passAt ? `Quét xong ${feed.total} ví ${fmtAgo(feed.passAt)} · mỗi phút quét lại một lượt${feed.failed ? ` · ${feed.failed} ví không trả lời` : ""}` : `Đang quét ${feed.done}/${feed.total || d.traders.length} ví…`}>
        {events.length === 0 ? <Empty text={live.enabled ? "Chưa ai trong nhóm đổi vị thế kể từ lần chụp gần nhất. Cứ để trang mở, có thay đổi là hiện ở đây." : "Chưa có thay đổi nào được ghi lại."} /> : (
          <div className="max-h-96 overflow-y-auto">
            {events.map((c, i) => (
              <div key={`${c.t}${c.address}${c.coin}${i}`} className="grid grid-cols-[4.6rem_1fr_auto] items-center gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
                <span className="num text-xs text-muted">{fmtAgo(c.t)}</span>
                <span className="min-w-0">
                  <button className="num max-w-full truncate font-medium hover:text-brand" onClick={() => setProfile({ address: c.address, name: c.name })}>{c.name ?? short(c.address)}</button>
                  <div className="text-xs">{CHANGE_LABEL[c.kind]} <span className={c.side === "long" ? "t-up" : "t-down"}>{c.side === "long" ? "long" : "short"}</span> <span className="font-semibold">{c.coin}</span>{c.kind !== "close" && <span className="num text-muted"> · đang cầm {fmtUsd(c.usd)}</span>}</div>
                </span>
                <span className="num font-semibold">{fmtUsd(c.movedUsd)}</span>
              </div>
            ))}
          </div>
        )}
        <p className="mt-1 text-[11px] text-muted">Ứng dụng tự hỏi Hyperliquid vị thế của từng ví rồi so với lần đọc trước, tính theo số lượng coin. Chỉ chạy khi trang này đang mở; lúc đóng thì dựa vào ảnh chụp mỗi giờ, nên lệnh mở rồi đóng trong khoảng đó sẽ không thấy. Cột phải là giá trị phần vừa thay đổi, từ 200 USD trở lên.</p>
      </Card>

      <Card className="mt-3" title="Ví lớn và trader nhỏ: ai nghiêng về đâu" subtitle="Cùng một coin, đặt hai nhóm cạnh nhau · coin hai nhóm ngược chiều xếp trước">
        {whales.isError ? <Empty text="Chưa đọc được vị thế của nhóm ví lớn nên chưa so được." /> : !whales.data ? <Loading rows={4} /> : cohort.length === 0 ? <Empty text="Chưa có coin nào mà cả hai nhóm cùng cầm (nhóm nhỏ cần ít nhất 3 người cầm cùng một coin thì mới so)." /> : (
          <div className="overflow-x-auto">
            <div className="min-w-[34rem]">
              <div className="grid grid-cols-[4.5rem_1fr_1fr_6rem] gap-3 border-b border-border pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted">
                <span>Coin</span><span>Ví lớn (theo tiền)</span><span>Trader nhỏ (theo tiền)</span><span className="text-right">Nhận xét</span>
              </div>
              {cohort.slice(0, 14).map((r) => (
                <div key={r.coin} className="grid grid-cols-[4.5rem_1fr_1fr_6rem] items-center gap-3 border-b border-border/60 py-2 text-sm last:border-0">
                  <span className="font-semibold">{r.coin}</span>
                  <span><LeanBar pct={r.bigLongPct} /><span className="num mt-0.5 block text-[11px] text-muted">{fmt(r.bigLongPct, 0)}% long · {fmtUsd(r.big.longUsd + r.big.shortUsd)}</span></span>
                  <span><LeanBar pct={r.smallLongPct} /><span className="num mt-0.5 block text-[11px] text-muted">{r.small.longs} long, {r.small.shorts} short · {fmtUsd(r.small.longUsd + r.small.shortUsd)}</span></span>
                  <span className="text-right"><span className={clsx("pill border text-[11px]", VERDICT[r.verdict].cls)}>{VERDICT[r.verdict].text}</span></span>
                </div>
              ))}
            </div>
          </div>
        )}
        <p className="mt-1 text-[11px] text-muted">Phần xanh là long, phần đỏ là short. Một nhóm được coi là nghiêng hẳn khi từ 60% giá trị vị thế nằm về một phía. Ngược chiều không nói ai đúng: trong nhóm ví lớn có cả quỹ tạo lập và ví phòng hộ, còn nhóm nhỏ chỉ có {d.traders.length} người{longUsd + shortUsd > 0 ? `, đang long ${fmt(longShare({ coin: "", longUsd, shortUsd, longs: 0, shorts: 0 }), 0)}% tính chung` : ""}.</p>
      </Card>

      <Card className="mt-3" padded={false} title="Từng trader" subtitle={`Ảnh chụp ${fmtAgo(d.asOf)} · bấm một dòng để xem hồ sơ ví · địa chỉ ví là dữ liệu công khai trên chuỗi của Hyperliquid`}>
        <DataTable rows={d.traders} columns={columns} rowKey={(m) => m.address} defaultSort="roi" pageSize={30} compact onRowClick={(m) => setProfile({ address: m.address, name: m.name })} />
      </Card>

      {d.left.length > 0 && (
        <Card className="mt-3" title="Đã rời nhóm" subtitle="Hết 30 ngày mà không còn là tài khoản nhỏ đang lãi · kết quả vẫn được tính vào ô &quot;Từ lúc theo dõi&quot;">
          {d.left.slice(0, 20).map((m) => (
            <div key={`${m.address}${m.leftAt}`} className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
              <button className="num font-medium hover:text-brand" onClick={() => setProfile({ address: m.address, name: m.name })}>{m.name ?? short(m.address)}</button>
              <span className="num text-xs text-muted">theo dõi {dayMonth(m.since)} – {dayMonth(m.leftAt)} · <span className={changeClass(m.sinceUsd)}>{signed(m.sinceUsd)}</span></span>
            </div>
          ))}
        </Card>
      )}
      {profile && <WalletModal address={profile.address} name={profile.name} onClose={() => setProfile(null)} />}
    </>
  );
}
