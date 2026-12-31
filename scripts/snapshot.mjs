#!/usr/bin/env node
/**
 * Ảnh chụp dữ liệu quá nặng để điện thoại tự tải (GitHub Actions chạy theo lịch, xem .github/workflows/snapshot.yml):
 *   whales.json       – vị thế đang mở của các ví lớn trên Hyperliquid (bảng xếp hạng công khai, ~40 MB)
 *                       kèm thay đổi vị thế so với lần chụp trước (whales-book.json là sổ đối chiếu, ứng dụng không đọc)
 *   traders.json      – nhóm trader vốn nhỏ lãi đều trên Hyperliquid (cùng bảng xếp hạng đó), vị thế và kết quả từ lúc theo dõi
 *   protocols.json    – phí và doanh thu của các giao thức (DefiLlama, ~13 MB)
 *   stablecoins.json  – tổng cung stablecoin neo USD theo ngày (DefiLlama, ~1,4 MB)
 *
 * Chạy trên máy:  node scripts/snapshot.mjs            (ghi vào public/data)
 *                 node scripts/snapshot.mjs <thư-mục>
 * Mỗi phần độc lập: phần nào lỗi thì giữ nguyên tệp cũ của phần đó. Thoát mã 1 chỉ khi mọi phần đều lỗi.
 * Chỉ đọc dữ liệu công khai, không cần khóa, không gửi thông tin gì của người dùng.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { diffPositions, maxDrawdown, median } from "../src/core/positions.mjs";

const outDir = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data"));
mkdirSync(outDir, { recursive: true });

const MIN_ACCOUNT_USD = 1_000_000;
const CANDIDATES = 160;
const WHALES = 50;
const MIN_POSITION_USD = 100_000;
const MIN_CHANGE_USD = 250_000; // thay đổi vị thế nhỏ hơn mức này thì không ghi lại
const CHANGE_KEEP_MS = 7 * 86_400_000;

async function getJson(url, init, timeoutMs = 120_000) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${new URL(url).host} trả lỗi ${res.status}`);
  return res.json();
}
const num = (x) => {
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const save = (name, data) => {
  const body = JSON.stringify(data);
  writeFileSync(join(outDir, `${name}.json`), body);
  return `${(body.length / 1024).toFixed(0)} KB`;
};

const readPrev = (name) => {
  try {
    return JSON.parse(readFileSync(join(outDir, `${name}.json`), "utf8"));
  } catch {
    return null;
  }
};

// Bảng xếp hạng nặng khoảng 40 MB: tải một lần cho cả phần ví lớn và phần trader nhỏ.
let boardOnce;
const leaderboard = () => (boardOnce ??= getJson("https://stats-data.hyperliquid.xyz/Mainnet/leaderboard", undefined, 300_000));
const hl = (body) => getJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 30_000);
const positionsOf = (st) =>
  (st.assetPositions ?? [])
    .map(({ position: p }) => {
      const size = num(p.szi) ?? 0;
      return { coin: p.coin, size, side: size >= 0 ? "long" : "short", usd: Math.abs(num(p.positionValue) ?? 0), entry: num(p.entryPx), leverage: num(p.leverage?.value), pnl: num(p.unrealizedPnl), liq: num(p.liquidationPx) };
    })
    .filter((p) => p.usd > 0)
    .sort((a, b) => b.usd - a.usd);

/**
 * So sổ vị thế lần này với lần trước, tính theo SỐ LƯỢNG coin (không theo USD) để giá chạy không bị tính là mua bán.
 * Ví lần này không quét tới thì bỏ qua; ví quét tới mà không còn vị thế đáng kể thì coi như đã đóng.
 */
function diffBooks(prev, cur, flat, now) {
  if (!prev?.wallets) return [];
  const out = [];
  for (const [address, was] of Object.entries(prev.wallets)) {
    const is = cur[address] ?? (flat.has(address) ? { name: was.name, pos: {} } : null);
    if (!is) continue;
    for (const coin of new Set([...Object.keys(was.pos), ...Object.keys(is.pos)])) {
      const [s0, u0] = was.pos[coin] ?? [0, 0];
      const [s1, u1] = is.pos[coin] ?? [0, 0];
      const px = s1 !== 0 ? u1 / Math.abs(s1) : s0 !== 0 ? u0 / Math.abs(s0) : 0;
      const moved = Math.abs(s1 - s0) * px;
      if (!(moved >= MIN_CHANGE_USD)) continue;
      let kind;
      if (s0 === 0) kind = "open";
      else if (s1 === 0) kind = "close";
      else if (Math.sign(s0) !== Math.sign(s1)) kind = "flip";
      else if (Math.abs(s1 - s0) / Math.abs(s0) >= 0.25) kind = Math.abs(s1) > Math.abs(s0) ? "add" : "cut";
      else continue;
      out.push({ t: now, since: prev.asOf ?? null, address, name: is.name ?? was.name ?? null, coin, kind, side: (s1 !== 0 ? s1 : s0) > 0 ? "long" : "short", usd: Math.round(u1), movedUsd: Math.round(moved) });
    }
  }
  return out.sort((a, b) => b.movedUsd - a.movedUsd).slice(0, 60);
}

async function whales() {
  const rows = (await leaderboard()).leaderboardRows ?? [];
  const perf = (row, window) => num(row.windowPerformances?.find(([w]) => w === window)?.[1]?.pnl);
  const candidates = rows
    .filter((r) => (num(r.accountValue) ?? 0) >= MIN_ACCOUNT_USD)
    .map((r) => ({ address: r.ethAddress, name: r.displayName ?? null, accountUsd: num(r.accountValue), pnlMonth: perf(r, "month"), pnlAll: perf(r, "allTime") }))
    .sort((a, b) => (b.pnlAll ?? 0) - (a.pnlAll ?? 0))
    .slice(0, CANDIDATES);

  const out = [];
  const byCoin = new Map();
  const book = {}; // địa chỉ -> { name, pos: { coin: [số lượng có dấu, USD] } } – đủ mọi vị thế, để so với lần sau
  const flat = new Set(); // ví đã quét nhưng không còn vị thế đáng kể
  let failures = 0;
  for (const c of candidates) {
    if (out.length >= WHALES) break;
    let st;
    try {
      st = await hl({ type: "clearinghouseState", user: c.address });
    } catch {
      failures += 1;
      if (failures > 20) throw new Error("Hyperliquid từ chối quá nhiều lượt hỏi vị thế");
      await sleep(1500);
      continue;
    }
    await sleep(120); // giữ nhịp thấp hơn nhiều so với giới hạn của nguồn
    const positions = positionsOf(st);
    if (positions.reduce((s, p) => s + p.usd, 0) < MIN_POSITION_USD) { flat.add(c.address); continue; } // không cầm vị thế phái sinh đáng kể
    book[c.address] = { name: c.name, pos: Object.fromEntries(positions.map((p) => [p.coin, [p.size, Math.round(p.usd)]])) };
    for (const p of positions) {
      const agg = byCoin.get(p.coin) ?? { coin: p.coin, longUsd: 0, shortUsd: 0, longs: 0, shorts: 0 };
      if (p.side === "long") { agg.longUsd += p.usd; agg.longs += 1; } else { agg.shortUsd += p.usd; agg.shorts += 1; }
      byCoin.set(p.coin, agg);
    }
    // Vốn lấy từ bảng xếp hạng: gồm cả coin giao ngay, HYPE đang khóa và các ví con – cùng phạm vi với hai cột lãi.
    // marginSummary chỉ là phần tiền nằm trong tài khoản phái sinh của ví chính, thường nhỏ hơn vốn thật nhiều lần.
    out.push({ address: c.address, name: c.name, accountUsd: c.accountUsd ?? 0, perpUsd: num(st.marginSummary?.accountValue) ?? 0, pnlMonth: c.pnlMonth, pnlAll: c.pnlAll, positions: positions.slice(0, 8).map((p) => ({ coin: p.coin, side: p.side, usd: p.usd, entry: p.entry, leverage: p.leverage, pnl: p.pnl, liq: p.liq })) });
  }
  if (!out.length) throw new Error("không ví nào trong nhóm đầu bảng đang có vị thế");
  const round = (a) => ({ ...a, longUsd: Math.round(a.longUsd), shortUsd: Math.round(a.shortUsd) });
  const now = Date.now();
  const fresh = diffBooks(readPrev("whales-book"), book, flat, now);
  const changes = [...fresh, ...(readPrev("whales")?.changes ?? [])].filter((c) => now - c.t < CHANGE_KEEP_MS).slice(0, 150);
  save("whales-book", { asOf: now, wallets: book });
  console.log(`  thay đổi vị thế mới: ${fresh.length}, đang giữ: ${changes.length}`);
  return {
    asOf: now,
    scanned: rows.length,
    rule: `${out.length} ví lãi lũy kế cao nhất trên bảng xếp hạng Hyperliquid, tài khoản từ 1 triệu USD và đang có vị thế phái sinh từ 100 nghìn USD`,
    whales: out,
    byCoin: [...byCoin.values()].map(round).sort((a, b) => b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd)).slice(0, 60),
    changes,
  };
}

/**
 * Trader vốn nhỏ lãi đều. Chọn theo hai bước: lọc thô trên bảng xếp hạng (không tốn lượt hỏi nào), rồi hỏi riêng từng ví
 * để loại tài khoản mới lập, từng sụt sâu hoặc đang dùng đòn bẩy quá cao.
 * Ai đã vào nhóm thì ở lại ít nhất 30 ngày DÙ KẾT QUẢ RA SAO, và kết quả của người đã rời vẫn được giữ trong `left`,
 * để bảng thành tích không tự đẹp lên nhờ gỡ người thua.
 */
const SMALL = {
  minUsd: 1_000, maxUsd: 20_000, // vốn của tài khoản
  minRoiMonth: 0.2, minVolMonth: 200_000, minVolWeek: 50_000, // lãi và mức hoạt động (còn phải có giao dịch trong 24 giờ qua)
  maxPnlAll: 200_000, // lãi lũy kế quá lớn so với vốn hiện tại là tài khoản lớn đã rút bớt tiền, không phải trader nhỏ
  minAgeDays: 45, maxDrawdown: 0.35, maxLeverage: 15, // ba điều phải hỏi riêng từng ví mới biết
  roster: 30, minStayMs: 30 * 86_400_000, checksPerRun: 40,
  paceMs: 2_000, // lượt hỏi lịch sử tài khoản bị nguồn tính nặng gấp 10 lượt hỏi vị thế, nên đi chậm
  changeUsd: 300, keepChangesMs: 3 * 86_400_000, keepLeftMs: 60 * 86_400_000,
};
const SMALL_RULE = "Tài khoản 1–20 nghìn USD trên Hyperliquid, đang lãi cả tuần, tháng và lũy kế; lãi tháng từ 20%, giao dịch tháng từ 200 nghìn USD và có giao dịch trong 24 giờ trước khi vào nhóm; riêng phần phái sinh cũng phải lãi cả tháng lẫn lũy kế; tài khoản từ 45 ngày tuổi, sụt giảm 30 ngày không quá 35%, đòn bẩy đang dùng không quá 15 lần";

/** Vị thế đang mở và lịch sử tài khoản của một ví (hai lượt hỏi). */
async function inspectWallet(address) {
  const st = await hl({ type: "clearinghouseState", user: address });
  const pf = await hl({ type: "portfolio", user: address });
  const win = (k) => (Array.isArray(pf) ? pf.find(([w]) => w === k)?.[1] : undefined);
  const series = (h) => (h ?? []).map(([t, v]) => [t, Number(v)]).filter((x) => Number.isFinite(x[1]));
  const last = (s) => (s.length ? s[s.length - 1][1] : null);
  // Giá trị tài khoản lấy của cả tài khoản (gồm phần giao ngay, vì tiền ký quỹ hay nằm ở đó);
  // lãi lỗ lấy riêng phần PHÁI SINH, để coin giao ngay tăng giá hay được tặng không bị tính thành tài đánh.
  const account = series(win("month")?.accountValueHistory);
  const perpMonth = series((win("perpMonth") ?? win("month"))?.pnlHistory), perpAll = series((win("perpAllTime") ?? win("allTime"))?.pnlHistory);
  return {
    positions: positionsOf(st), perpUsd: num(st.marginSummary?.accountValue) ?? 0,
    hist: { ddMonth: maxDrawdown(perpMonth, account), bornAt: perpAll[0]?.[0] ?? null, totalUsd: last(account), perpMonth: last(perpMonth), perpAll: last(perpAll) },
  };
}

async function traders() {
  const rows = (await leaderboard()).leaderboardRows ?? [];
  const now = Date.now();
  const perf = (row, k) => {
    const p = row.windowPerformances?.find(([w]) => w === k)?.[1];
    return { pnl: num(p?.pnl) ?? 0, roi: num(p?.roi) ?? 0, vlm: num(p?.vlm) ?? 0 };
  };
  const qualifies = (s) =>
    s.accountUsd >= SMALL.minUsd && s.accountUsd <= SMALL.maxUsd && s.week.pnl > 0 && s.month.pnl > 0 && s.all.pnl > 0 && s.all.pnl <= SMALL.maxPnlAll &&
    s.month.roi >= SMALL.minRoiMonth && s.month.vlm >= SMALL.minVolMonth && s.week.vlm >= SMALL.minVolWeek && s.day.vlm > 0;
  // Sau 30 ngày đầu, người trong nhóm chỉ cần còn là tài khoản nhỏ đang lãi và còn giao dịch – nhẹ hơn điều kiện lúc vào, để nhóm không xáo trộn liên tục.
  const keeps = (s) => s.accountUsd <= SMALL.maxUsd * 2 && s.month.pnl > 0 && s.all.pnl > 0 && s.month.vlm >= SMALL.minVolMonth / 4;
  const board = new Map(); // địa chỉ -> { name, s }
  const pool = [];
  for (const r of rows) {
    const s = { accountUsd: num(r.accountValue) ?? 0, day: perf(r, "day"), week: perf(r, "week"), month: perf(r, "month"), all: perf(r, "allTime") };
    const entry = { address: r.ethAddress, name: r.displayName ?? null, s };
    board.set(r.ethAddress, entry);
    if (qualifies(s)) pool.push(entry);
  }
  pool.sort((a, b) => b.s.month.roi - a.s.month.roi);

  const prev = readPrev("traders");
  const left = (prev?.left ?? []).filter((x) => now - x.leftAt < SMALL.keepLeftMs);
  const rejected = Object.fromEntries(Object.entries(prev?.rejected ?? {}).filter(([, t]) => now - t < 86_400_000));
  const posMap = (positions) => Object.fromEntries((positions ?? []).map((p) => [p.coin, { size: p.size, usd: p.usd }]));
  const build = (m, row, w, sinceUsd) => {
    const accountUsd = w.hist.totalUsd ?? row?.s.accountUsd ?? w.perpUsd;
    const notional = w.positions.reduce((s, p) => s + p.usd, 0);
    return {
      address: m.address, name: row?.name ?? m.name ?? null, since: m.since, joinAccountUsd: m.joinAccountUsd, joinPnlAll: m.joinPnlAll,
      accountUsd: Math.round(accountUsd), roiMonth: row?.s.month.roi ?? m.roiMonth ?? null, pnlMonth: row ? Math.round(row.s.month.pnl) : m.pnlMonth ?? null,
      pnlWeek: row ? Math.round(row.s.week.pnl) : m.pnlWeek ?? null, pnlAll: row ? Math.round(row.s.all.pnl) : m.pnlAll ?? null, volMonth: row ? Math.round(row.s.month.vlm) : m.volMonth ?? null,
      ddMonth: w.hist.ddMonth, bornAt: w.hist.bornAt, perpMonth: w.hist.perpMonth === null ? null : Math.round(w.hist.perpMonth), perpAll: w.hist.perpAll === null ? null : Math.round(w.hist.perpAll),
      lev: Number((notional / Math.max(accountUsd, w.perpUsd, 1)).toFixed(1)), upnl: Math.round(w.positions.reduce((s, p) => s + (p.pnl ?? 0), 0)), sinceUsd: Math.round(sinceUsd), offBoard: !row,
      positions: w.positions.filter((p) => p.usd >= 50).slice(0, 30).map((p) => ({ coin: p.coin, side: p.side, size: p.size, usd: Math.round(p.usd), entry: p.entry, leverage: p.leverage, pnl: p.pnl === null ? null : Math.round(p.pnl), liq: p.liq })),
    };
  };

  const out = [];
  const fresh = [];
  let failures = 0;
  const failed = async () => {
    failures += 1;
    if (failures > 15) throw new Error("Hyperliquid từ chối quá nhiều lượt hỏi");
    await sleep(1500);
  };

  // 1. Người đang theo dõi.
  for (const m of prev?.traders ?? []) {
    const row = board.get(m.address);
    let w;
    try {
      w = await inspectWallet(m.address);
    } catch {
      await failed();
      out.push(m); // giữ số liệu lần trước
      continue;
    }
    await sleep(SMALL.paceMs);
    // Lãi lỗ phái sinh từ lúc vào nhóm: không tính nạp rút, không tính coin giao ngay.
    const sinceUsd = w.hist.perpAll === null ? m.sinceUsd ?? 0 : w.hist.perpAll - m.joinPnlAll;
    if (now - m.since >= SMALL.minStayMs && !(row && keeps(row.s))) {
      left.unshift({ address: m.address, name: m.name, since: m.since, leftAt: now, joinAccountUsd: m.joinAccountUsd, sinceUsd: Math.round(sinceUsd) });
      continue;
    }
    for (const c of diffPositions(posMap(m.positions), posMap(w.positions), { minUsd: SMALL.changeUsd })) fresh.push({ t: now, since: prev.asOf, address: m.address, name: m.name ?? null, ...c });
    out.push(build(m, row, w, sinceUsd));
  }

  // 2. Lấp chỗ trống bằng ứng viên lãi tháng cao nhất mà qua được phần hỏi riêng.
  const have = new Set(out.map((m) => m.address));
  let checked = 0, joined = 0;
  for (const c of pool) {
    if (out.length >= SMALL.roster || checked >= SMALL.checksPerRun) break;
    if (have.has(c.address) || rejected[c.address]) continue;
    checked += 1;
    let w;
    try {
      w = await inspectWallet(c.address);
    } catch {
      await failed();
      continue;
    }
    await sleep(SMALL.paceMs);
    const accountUsd = w.hist.totalUsd ?? c.s.accountUsd;
    const lev = w.positions.reduce((s, p) => s + p.usd, 0) / Math.max(accountUsd, w.perpUsd, 1);
    const ageDays = w.hist.bornAt ? (now - w.hist.bornAt) / 86_400_000 : 0;
    const steady = w.hist.ddMonth !== null && w.hist.ddMonth <= SMALL.maxDrawdown && (w.hist.perpMonth ?? 0) > 0 && (w.hist.perpAll ?? 0) > 0;
    if (!(ageDays >= SMALL.minAgeDays && steady && lev <= SMALL.maxLeverage && accountUsd >= SMALL.minUsd / 2)) {
      rejected[c.address] = now; // 24 giờ sau mới xét lại
      continue;
    }
    out.push(build({ address: c.address, name: c.name, since: now, joinAccountUsd: Math.round(accountUsd), joinPnlAll: w.hist.perpAll }, c, w, 0));
    joined += 1;
  }
  if (!out.length) throw new Error("không tài khoản nhỏ nào đạt tiêu chí");

  const byCoin = new Map();
  for (const m of out) {
    for (const p of m.positions) {
      const agg = byCoin.get(p.coin) ?? { coin: p.coin, longUsd: 0, shortUsd: 0, longs: 0, shorts: 0 };
      if (p.side === "long") { agg.longUsd += p.usd; agg.longs += 1; } else { agg.shortUsd += p.usd; agg.shorts += 1; }
      byCoin.set(p.coin, agg);
    }
  }
  // Kết quả từ lúc theo dõi, tính trên MỌI người từng vào nhóm (kể cả đã rời).
  const everyone = [...out, ...left];
  const track = {
    members: everyone.length, up: everyone.filter((m) => m.sinceUsd > 0).length, down: everyone.filter((m) => m.sinceUsd < 0).length,
    sumUsd: Math.round(everyone.reduce((s, m) => s + m.sinceUsd, 0)),
    medianPct: median(everyone.filter((m) => m.joinAccountUsd > 0).map((m) => (m.sinceUsd / m.joinAccountUsd) * 100)),
    since: Math.min(...everyone.map((m) => m.since)),
  };
  const changes = [...fresh, ...(prev?.changes ?? [])].filter((c) => now - c.t < SMALL.keepChangesMs).slice(0, 150);
  console.log(`  trader nhỏ: ${out.length} người (mới vào ${joined}), xét riêng ${checked} trong ${pool.length} ứng viên, thay đổi vị thế mới: ${fresh.length}`);
  return {
    asOf: now, scanned: rows.length, pool: pool.length, rule: SMALL_RULE, traders: out,
    byCoin: [...byCoin.values()].sort((a, b) => b.longs + b.shorts - (a.longs + a.shorts) || b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd)).slice(0, 60),
    changes, left: left.slice(0, 60), track, rejected,
  };
}

async function protocols() {
  const q = "excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true";
  const [fees, rev] = await Promise.all([getJson(`https://api.llama.fi/overview/fees?${q}`), getJson(`https://api.llama.fi/overview/fees?${q}&dataType=dailyRevenue`)]);
  const revBy = new Map((rev.protocols ?? []).map((p) => [p.defillamaId ?? p.slug, p]));
  const list = (fees.protocols ?? [])
    .filter((p) => (p.total30d ?? 0) > 0)
    .sort((a, b) => (b.total30d ?? 0) - (a.total30d ?? 0))
    .slice(0, 100)
    .map((p) => {
      const r = revBy.get(p.defillamaId ?? p.slug);
      return {
        name: p.displayName ?? p.name, slug: p.slug, category: p.category ?? null, chains: (p.chains ?? []).slice(0, 4),
        fees24h: num(p.total24h), fees30d: num(p.total30d), fees1y: num(p.total1y),
        rev24h: num(r?.total24h), rev30d: num(r?.total30d), rev1y: num(r?.total1y),
        chg30d: num(p.change_30dover30d),
      };
    });
  if (!list.length) throw new Error("DefiLlama không trả giao thức nào");
  // Gộp theo dự án mẹ (Uniswap = V2 + V3 + V4…) hoặc theo chuỗi, tính trên MỌI giao thức con chứ không chỉ 100 dòng đầu.
  const pretty = (k) => k.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  const groups = new Map();
  for (const p of fees.protocols ?? []) {
    if (!((p.total30d ?? 0) > 0)) continue;
    const key = p.parentProtocol ? String(p.parentProtocol).replace(/^parent#/, "") : p.slug;
    const g = groups.get(key) ?? { key, name: p.displayName ?? p.name, kind: p.protocolType === "chain" ? "chain" : "protocol", category: p.category ?? null, fees30d: 0, rev30d: 0, parts: 0, top: 0 };
    g.fees30d += p.total30d;
    g.rev30d += num(revBy.get(p.defillamaId ?? p.slug)?.total30d) ?? 0;
    g.parts += 1;
    if (p.total30d > g.top) {
      g.top = p.total30d;
      g.category = p.category ?? null;
      g.name = p.parentProtocol ? pretty(key) : p.displayName ?? p.name;
    }
    groups.set(key, g);
  }
  const grouped = [...groups.values()].sort((a, b) => b.fees30d - a.fees30d).slice(0, 120).map((g) => ({ key: g.key, name: g.name, kind: g.kind, category: g.category, fees30d: Math.round(g.fees30d), rev30d: Math.round(g.rev30d), parts: g.parts }));
  return { asOf: Date.now(), protocols: list, groups: grouped };
}

async function stablecoins() {
  const all = await getJson("https://stablecoins.llama.fi/stablecoincharts/all");
  const series = all
    .map((d) => [Number(d.date) * 1000, num(d.totalCirculatingUSD?.peggedUSD)])
    .filter(([t, v]) => Number.isFinite(t) && v !== null && v > 0)
    .slice(-400)
    .map(([t, v]) => [t, Math.round(v)]);
  if (series.length < 30) throw new Error("chuỗi stablecoin quá ngắn");
  return { asOf: Date.now(), series };
}

let ok = 0;
const parts = [["whales", whales], ["traders", traders], ["protocols", protocols], ["stablecoins", stablecoins]];
for (const [name, fn] of parts) {
  const t0 = Date.now();
  try {
    const size = save(name, await fn());
    ok += 1;
    console.log(`✓ ${name}.json – ${size}, ${((Date.now() - t0) / 1000).toFixed(1)} giây`);
  } catch (e) {
    console.error(`✗ ${name}: ${e instanceof Error ? e.message : e} (giữ tệp cũ nếu có)`);
  }
}
console.log(`Xong ${ok}/${parts.length} phần -> ${outDir}`);
process.exit(ok ? 0 : 1);
