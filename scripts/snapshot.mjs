#!/usr/bin/env node
/**
 * Ảnh chụp dữ liệu quá nặng để điện thoại tự tải (GitHub Actions chạy theo lịch, xem .github/workflows/snapshot.yml):
 *   whales.json       – vị thế đang mở của các ví lớn trên Hyperliquid (bảng xếp hạng công khai, ~40 MB)
 *   protocols.json    – phí và doanh thu của các giao thức (DefiLlama, ~13 MB)
 *   stablecoins.json  – tổng cung stablecoin neo USD theo ngày (DefiLlama, ~1,4 MB)
 *
 * Chạy trên máy:  node scripts/snapshot.mjs            (ghi vào public/data)
 *                 node scripts/snapshot.mjs <thư-mục>
 * Mỗi phần độc lập: phần nào lỗi thì giữ nguyên tệp cũ của phần đó. Thoát mã 1 chỉ khi mọi phần đều lỗi.
 * Chỉ đọc dữ liệu công khai, không cần khóa, không gửi thông tin gì của người dùng.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const outDir = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), "..", "public", "data"));
mkdirSync(outDir, { recursive: true });

const MIN_ACCOUNT_USD = 1_000_000;
const CANDIDATES = 160;
const WHALES = 50;
const MIN_POSITION_USD = 100_000;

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

async function whales() {
  const board = await getJson("https://stats-data.hyperliquid.xyz/Mainnet/leaderboard", undefined, 300_000);
  const rows = board.leaderboardRows ?? [];
  const perf = (row, window) => num(row.windowPerformances?.find(([w]) => w === window)?.[1]?.pnl);
  const candidates = rows
    .filter((r) => (num(r.accountValue) ?? 0) >= MIN_ACCOUNT_USD)
    .map((r) => ({ address: r.ethAddress, name: r.displayName ?? null, pnlMonth: perf(r, "month"), pnlAll: perf(r, "allTime") }))
    .sort((a, b) => (b.pnlAll ?? 0) - (a.pnlAll ?? 0))
    .slice(0, CANDIDATES);

  const out = [];
  const byCoin = new Map();
  let failures = 0;
  for (const c of candidates) {
    if (out.length >= WHALES) break;
    let st;
    try {
      st = await getJson("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "clearinghouseState", user: c.address }) }, 30_000);
    } catch {
      failures += 1;
      if (failures > 20) throw new Error("Hyperliquid từ chối quá nhiều lượt hỏi vị thế");
      await sleep(1500);
      continue;
    }
    await sleep(120); // giữ nhịp thấp hơn nhiều so với giới hạn của nguồn
    const positions = (st.assetPositions ?? [])
      .map(({ position: p }) => {
        const size = num(p.szi) ?? 0;
        return { coin: p.coin, side: size >= 0 ? "long" : "short", usd: Math.abs(num(p.positionValue) ?? 0), entry: num(p.entryPx), leverage: num(p.leverage?.value), pnl: num(p.unrealizedPnl), liq: num(p.liquidationPx) };
      })
      .filter((p) => p.usd > 0)
      .sort((a, b) => b.usd - a.usd);
    if (positions.reduce((s, p) => s + p.usd, 0) < MIN_POSITION_USD) continue; // không cầm vị thế phái sinh đáng kể
    for (const p of positions) {
      const agg = byCoin.get(p.coin) ?? { coin: p.coin, longUsd: 0, shortUsd: 0, longs: 0, shorts: 0 };
      if (p.side === "long") { agg.longUsd += p.usd; agg.longs += 1; } else { agg.shortUsd += p.usd; agg.shorts += 1; }
      byCoin.set(p.coin, agg);
    }
    out.push({ address: c.address, name: c.name, accountUsd: num(st.marginSummary?.accountValue) ?? 0, pnlMonth: c.pnlMonth, pnlAll: c.pnlAll, positions: positions.slice(0, 8) });
  }
  if (!out.length) throw new Error("không ví nào trong nhóm đầu bảng đang có vị thế");
  const round = (a) => ({ ...a, longUsd: Math.round(a.longUsd), shortUsd: Math.round(a.shortUsd) });
  return {
    asOf: Date.now(),
    scanned: rows.length,
    rule: `${out.length} ví lãi lũy kế cao nhất trên bảng xếp hạng Hyperliquid, tài khoản từ 1 triệu USD và đang có vị thế phái sinh từ 100 nghìn USD`,
    whales: out,
    byCoin: [...byCoin.values()].map(round).sort((a, b) => b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd)).slice(0, 60),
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
  return { asOf: Date.now(), protocols: list };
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
for (const [name, fn] of [["whales", whales], ["protocols", protocols], ["stablecoins", stablecoins]]) {
  const t0 = Date.now();
  try {
    const size = save(name, await fn());
    ok += 1;
    console.log(`✓ ${name}.json – ${size}, ${((Date.now() - t0) / 1000).toFixed(1)} giây`);
  } catch (e) {
    console.error(`✗ ${name}: ${e instanceof Error ? e.message : e} (giữ tệp cũ nếu có)`);
  }
}
console.log(`Xong ${ok}/3 phần -> ${outDir}`);
process.exit(ok ? 0 : 1);
