/**
 * Phần tính toán dùng chung giữa ảnh chụp dữ liệu (scripts/snapshot.mjs, chạy bằng Node) và ứng dụng:
 * so hai lần đọc vị thế của một ví, ước tính mức sụt giảm của tài khoản, so hai nhóm ví với nhau.
 * Viết bằng JavaScript thuần (kiểu khai báo qua JSDoc) để cả hai phía nhập cùng một tệp, không lệch công thức.
 */

/** @typedef {{ size: number, usd: number }} Pos Một vị thế: size có dấu (dương = long, âm = short), usd là giá trị tuyệt đối. */
/** @typedef {Record<string, Pos>} PosMap Vị thế của một ví, theo mã coin. */
/** @typedef {"open" | "close" | "add" | "cut" | "flip"} ChangeKind */
/** @typedef {{ coin: string, kind: ChangeKind, side: "long" | "short", usd: number, movedUsd: number }} PosChange */
/** @typedef {{ coin: string, longUsd: number, shortUsd: number, longs: number, shorts: number }} CoinSide */
/** @typedef {"long" | "short" | "even"} Lean */
/** @typedef {{ coin: string, big: CoinSide, small: CoinSide, bigLongPct: number, smallLongPct: number, bigLean: Lean, smallLean: Lean, verdict: "same" | "opposite" | "unclear" }} CohortRow */

/**
 * So vị thế trước và sau của một ví, tính theo SỐ LƯỢNG coin để giá chạy không bị tính nhầm là mua bán.
 * Mở mới, đóng hết và đảo chiều luôn được ghi; tăng thêm hoặc giảm bớt chỉ ghi khi đổi từ minRel (mặc định 25%).
 * @param {PosMap} prev
 * @param {PosMap} cur
 * @param {{ minUsd?: number, minRel?: number }} [opts] minUsd: bỏ qua thay đổi có giá trị nhỏ hơn mức này
 * @returns {PosChange[]} xếp theo giá trị phần thay đổi, lớn trước
 */
export function diffPositions(prev, cur, opts = {}) {
  const minUsd = opts.minUsd ?? 0;
  const minRel = opts.minRel ?? 0.25;
  /** @type {PosChange[]} */
  const out = [];
  for (const coin of new Set([...Object.keys(prev), ...Object.keys(cur)])) {
    const s0 = prev[coin]?.size ?? 0, u0 = prev[coin]?.usd ?? 0;
    const s1 = cur[coin]?.size ?? 0, u1 = cur[coin]?.usd ?? 0;
    if (s0 === s1) continue;
    const px = s1 !== 0 ? u1 / Math.abs(s1) : s0 !== 0 ? u0 / Math.abs(s0) : 0;
    const moved = Math.abs(s1 - s0) * px;
    if (!(moved > 0) || moved < minUsd) continue;
    /** @type {ChangeKind} */
    let kind;
    if (s0 === 0) kind = "open";
    else if (s1 === 0) kind = "close";
    else if (Math.sign(s0) !== Math.sign(s1)) kind = "flip";
    else if (Math.abs(s1 - s0) / Math.abs(s0) >= minRel) kind = Math.abs(s1) > Math.abs(s0) ? "add" : "cut";
    else continue;
    out.push({ coin, kind, side: (s1 !== 0 ? s1 : s0) > 0 ? "long" : "short", usd: Math.round(u1), movedUsd: Math.round(moved) });
  }
  return out.sort((a, b) => b.movedUsd - a.movedUsd);
}

/**
 * Mức sụt giảm lớn nhất (0–1) của một tài khoản, tính trên đường LÃI LỖ chứ không trên giá trị tài khoản,
 * để nạp và rút tiền không bị tính thành lãi hay lỗ. Mỗi lần sụt được chia cho giá trị tài khoản ở đỉnh trước đó;
 * nếu lúc ấy tiền đang nằm chỗ khác (tài khoản gần 0) thì chia cho một phần ba giá trị lớn nhất trong kỳ.
 * Đây là ước tính: dữ liệu chỉ có vài chục điểm cho mỗi kỳ nên cú sụt giữa hai điểm không thấy được.
 * @param {[number, number][]} pnl đường lãi lỗ lũy kế trong kỳ, [thời điểm, USD], xếp theo thời gian
 * @param {[number, number][]} account giá trị tài khoản theo thời gian; không cần trùng thời điểm với pnl (lấy điểm gần nhất về trước)
 * @returns {number | null} null khi không đủ dữ liệu
 */
export function maxDrawdown(pnl, account) {
  if (pnl.length < 2 || account.length < 1) return null;
  let top = 0;
  for (const a of account) top = Math.max(top, a[1]);
  if (!(top > 0)) return null;
  const floor = top / 3;
  let peak = -Infinity, atPeak = 0, worst = 0, j = 0;
  for (const [t, p] of pnl) {
    while (j + 1 < account.length && account[j + 1][0] <= t) j += 1;
    if (p > peak) { peak = p; atPeak = account[j][1]; }
    const d = (peak - p) / Math.max(atPeak, floor);
    if (d > worst) worst = d;
  }
  return Math.min(worst, 1);
}

/** @param {CoinSide} c @returns {number} phần long trong tổng giá trị vị thế, 0–100 */
export const longShare = (c) => (c.longUsd + c.shortUsd > 0 ? (c.longUsd / (c.longUsd + c.shortUsd)) * 100 : 50);

/** @param {number} pct @returns {Lean} từ 60% trở lên là nghiêng hẳn về một phía */
export const leanOf = (pct) => (pct >= 60 ? "long" : pct <= 40 ? "short" : "even");

/**
 * Đặt hai nhóm ví cạnh nhau theo từng coin: nhóm lớn (ví lớn) và nhóm nhỏ (trader vốn nhỏ).
 * Chỉ giữ coin mà nhóm nhỏ có ít nhất minSmall người cầm và nhóm lớn có vị thế.
 * @param {CoinSide[]} big
 * @param {CoinSide[]} small
 * @param {{ minSmall?: number }} [opts]
 * @returns {CohortRow[]} coin hai nhóm ngược chiều xếp trước, rồi tới coin nhóm nhỏ cầm nhiều
 */
export function compareCohorts(big, small, opts = {}) {
  const minSmall = opts.minSmall ?? 2;
  const bigBy = new Map(big.map((c) => [c.coin, c]));
  /** @type {CohortRow[]} */
  const rows = [];
  for (const s of small) {
    const b = bigBy.get(s.coin);
    if (!b || s.longs + s.shorts < minSmall || b.longUsd + b.shortUsd <= 0) continue;
    const bigLongPct = longShare(b), smallLongPct = longShare(s);
    const bigLean = leanOf(bigLongPct), smallLean = leanOf(smallLongPct);
    const verdict = bigLean === "even" || smallLean === "even" ? "unclear" : bigLean === smallLean ? "same" : "opposite";
    rows.push({ coin: s.coin, big: b, small: s, bigLongPct, smallLongPct, bigLean, smallLean, verdict });
  }
  const rank = { opposite: 0, same: 1, unclear: 2 };
  return rows.sort((x, y) => rank[x.verdict] - rank[y.verdict] || y.small.longs + y.small.shorts - (x.small.longs + x.small.shorts) || y.small.longUsd + y.small.shortUsd - (x.small.longUsd + x.small.shortUsd));
}

/** @param {number[]} values @returns {number | null} trung vị */
export function median(values) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
