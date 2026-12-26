import { describe, expect, it } from "vitest";
import { compareCohorts, diffPositions, leanOf, longShare, maxDrawdown, median } from "../src/core/positions.mjs";

describe("diffPositions – so hai lần đọc vị thế", () => {
  it("nhận ra mở mới, đóng hết và đảo chiều", () => {
    const prev = { BTC: { size: 1, usd: 50_000 }, ETH: { size: -10, usd: 15_000 } };
    const cur = { BTC: { size: -1, usd: 50_000 }, SOL: { size: 100, usd: 6_000 } };
    const out = diffPositions(prev, cur);
    const by = Object.fromEntries(out.map((c) => [c.coin, c]));
    expect(by.BTC).toMatchObject({ kind: "flip", side: "short", movedUsd: 100_000 });
    expect(by.ETH).toMatchObject({ kind: "close", side: "short", usd: 0, movedUsd: 15_000 });
    expect(by.SOL).toMatchObject({ kind: "open", side: "long", usd: 6_000, movedUsd: 6_000 });
    expect(out.map((c) => c.coin)).toEqual(["BTC", "ETH", "SOL"]); // phần thay đổi lớn xếp trước
  });

  it("giá chạy mà số lượng coin không đổi thì không phải là mua bán", () => {
    expect(diffPositions({ BTC: { size: 2, usd: 100_000 } }, { BTC: { size: 2, usd: 130_000 } })).toEqual([]);
  });

  it("tăng thêm hoặc giảm bớt chỉ ghi khi đổi từ 25% trở lên", () => {
    const prev = { BTC: { size: 1, usd: 50_000 } };
    expect(diffPositions(prev, { BTC: { size: 1.2, usd: 60_000 } })).toEqual([]);
    expect(diffPositions(prev, { BTC: { size: 1.5, usd: 75_000 } })[0]).toMatchObject({ kind: "add", side: "long", movedUsd: 25_000 });
    expect(diffPositions(prev, { BTC: { size: 0.5, usd: 25_000 } })[0]).toMatchObject({ kind: "cut", side: "long", movedUsd: 25_000 });
  });

  it("bỏ qua thay đổi nhỏ hơn ngưỡng tiền", () => {
    const cur = { DOGE: { size: 1000, usd: 150 }, BTC: { size: 0.1, usd: 5_000 } };
    expect(diffPositions({}, cur, { minUsd: 300 }).map((c) => c.coin)).toEqual(["BTC"]);
  });
});

describe("maxDrawdown – mức sụt giảm tính trên đường lãi lỗ", () => {
  const t = (i: number) => i * 3_600_000;
  it("tài khoản lãi đều thì gần như không sụt", () => {
    const pnl: [number, number][] = [0, 100, 250, 400, 600].map((v, i) => [t(i), v]);
    const av: [number, number][] = pnl.map(([x, v]) => [x, 1_000 + v]);
    expect(maxDrawdown(pnl, av)).toBe(0);
  });

  it("chia cú sụt cho giá trị tài khoản ở đỉnh trước đó", () => {
    const pnl: [number, number][] = [0, 1_000, 400, 900].map((v, i) => [t(i), v]);
    const av: [number, number][] = [2_000, 3_000, 2_400, 2_900].map((v, i) => [t(i), v]);
    expect(maxDrawdown(pnl, av)).toBeCloseTo(600 / 3_000, 6);
  });

  it("rút tiền ra không bị tính là sụt giảm", () => {
    const pnl: [number, number][] = [0, 500, 500, 520].map((v, i) => [t(i), v]);
    const av: [number, number][] = [5_000, 5_500, 500, 520].map((v, i) => [t(i), v]); // rút 5.000 USD giữa chừng
    expect(maxDrawdown(pnl, av)).toBe(0);
  });

  it("đỉnh lãi rơi vào lúc tài khoản gần trống thì dùng mức sàn, và không vượt 100%", () => {
    const pnl: [number, number][] = [0, 900, 100, -5_000].map((v, i) => [t(i), v]);
    const av: [number, number][] = [3_000, 0, 2_200, 100].map((v, i) => [t(i), v]);
    expect(maxDrawdown(pnl, av)).toBe(1);
    const mild: [number, number][] = [0, 900, 700, 800].map((v, i) => [t(i), v]);
    expect(maxDrawdown(mild, av)).toBeCloseTo(200 / 1_000, 6); // sàn = 3.000 / 3
  });

  it("hai chuỗi lệch thời điểm thì lấy giá trị tài khoản gần nhất về trước", () => {
    const pnl: [number, number][] = [[t(0), 0], [t(2), 800], [t(5), 300]];
    const av: [number, number][] = [[t(0), 1_000], [t(1), 4_000], [t(3), 9_000], [t(4), 9_500]];
    expect(maxDrawdown(pnl, av)).toBeCloseTo(500 / 4_000, 6); // đỉnh lãi lúc t=2, tài khoản khi đó là điểm t=1
  });

  it("không đủ dữ liệu thì trả null", () => {
    expect(maxDrawdown([], [])).toBeNull();
    expect(maxDrawdown([[0, 0], [1, 5]], [[0, 0], [1, 0]])).toBeNull();
  });
});

describe("compareCohorts – ví lớn so với trader nhỏ", () => {
  const side = (coin: string, longUsd: number, shortUsd: number, longs: number, shorts: number) => ({ coin, longUsd, shortUsd, longs, shorts });
  it("xếp coin hai nhóm ngược chiều lên đầu", () => {
    const big = [side("BTC", 90, 10, 9, 1), side("ETH", 80, 20, 4, 1), side("SOL", 50, 50, 2, 2)];
    const small = [side("ETH", 9, 1, 5, 1), side("BTC", 1, 9, 1, 6), side("SOL", 8, 2, 3, 1), side("DOGE", 5, 0, 4, 0)];
    const rows = compareCohorts(big, small);
    expect(rows.map((r) => [r.coin, r.verdict])).toEqual([["BTC", "opposite"], ["ETH", "same"], ["SOL", "unclear"]]); // DOGE: ví lớn không cầm
    expect(rows[0]).toMatchObject({ bigLean: "long", smallLean: "short", bigLongPct: 90, smallLongPct: 10 });
  });

  it("bỏ coin mà nhóm nhỏ chỉ có một người cầm", () => {
    expect(compareCohorts([side("BTC", 9, 1, 3, 1)], [side("BTC", 5, 0, 1, 0)])).toEqual([]);
  });

  it("ngưỡng nghiêng là 60% và 40%", () => {
    expect([leanOf(60), leanOf(59.9), leanOf(40), leanOf(40.1)]).toEqual(["long", "even", "short", "even"]);
    expect(longShare(side("X", 0, 0, 0, 0))).toBe(50);
  });
});

describe("median", () => {
  it("lấy số giữa, hoặc trung bình hai số giữa", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});
