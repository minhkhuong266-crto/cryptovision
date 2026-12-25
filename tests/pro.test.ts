import { describe, expect, it } from "vitest";
import type { Bar } from "../src/core/features";
import {
  annualizedBasis, backtestSignals, bigTradeThreshold, bsGamma, cvdRead, cvdSeries, cycleIndicators, depthSummary, maxPain, onchain,
  optionsSummary, parseDeribitExpiry, parseDeribitOption, volumeProfile, type ChainDay, type Level, type OptionRow,
} from "../src/core/pro";

const DAY = 86_400_000;
const bar = (i: number, o: number, h: number, l: number, c: number, v = 1000): Bar => [i * DAY, o, h, l, c, v, v * c];

describe("CVD", () => {
  it("cộng dồn mua chủ động trừ bán chủ động", () => {
    const s = cvdSeries([{ t: 1, close: 100, quote: 1000, takerBuyQuote: 700 }, { t: 2, close: 101, quote: 1000, takerBuyQuote: 400 }]);
    expect(s.map((p) => p.delta)).toEqual([400, -200]);
    expect(s[1].cvd).toBe(200);
  });
  it("giá tăng mà giao ngay bán ròng, future mua thì cảnh báo đòn bẩy", () => {
    const fut = cvdSeries([{ t: 1, close: 100, quote: 1000, takerBuyQuote: 600 }, { t: 2, close: 103, quote: 1000, takerBuyQuote: 600 }]);
    const spot = cvdSeries([{ t: 1, close: 100, quote: 1000, takerBuyQuote: 400 }, { t: 2, close: 103, quote: 1000, takerBuyQuote: 400 }]);
    const r = cvdRead(fut, spot);
    expect(r?.tone).toBe("down");
    expect(r?.text).toContain("đòn bẩy");
    expect(cvdRead(fut, cvdSeries([{ t: 1, close: 100, quote: 1000, takerBuyQuote: 700 }]))?.tone).toBe("up");
  });
});

describe("sổ lệnh", () => {
  const bids: Level[] = [[99.9, 10], [99.5, 20], [99, 500], [98, 30]];
  const asks: Level[] = [[100.1, 10], [100.5, 10], [101, 20], [102, 40]];
  it("tính giá giữa, phạm vi và tổng theo từng khoảng", () => {
    const s = depthSummary(bids, asks, [0.25, 1, 5]);
    expect(s?.mid).toBeCloseTo(100, 6);
    expect(s?.coverPct).toBeCloseTo(2, 6);
    expect(s?.bands[0].bidUsd).toBeCloseTo(999, 6);
    expect(s?.bands[1].bidUsd).toBeCloseTo(999 + 1990 + 49_500, 6);
    expect(s?.bands[2].covered).toBe(false);
  });
  it("tìm ra tường mua lớn nhất và độ nghiêng về bên mua", () => {
    const s = depthSummary(bids, asks, [0.25, 1, 5]);
    const wall = s?.walls.find((w) => w.side === "bid");
    expect(wall?.price).toBeCloseTo(99, 6);
    expect(s?.imbalance).toBeGreaterThan(0.8);
    expect(s?.imbalancePct).toBe(1);
  });
  it("sổ trống thì trả null", () => expect(depthSummary([], asks)).toBeNull());
});

describe("vùng giá theo khối lượng", () => {
  it("POC nằm ở nơi giao dịch nhiều nhất và vùng giá trị bao quanh nó", () => {
    const bars: Bar[] = [bar(0, 100, 110, 90, 100, 10), ...Array.from({ length: 20 }, (_, i) => bar(i + 1, 100, 101, 99, 100, 1000)), bar(30, 100, 120, 100, 119, 10)];
    const vp = volumeProfile(bars, 30);
    expect(vp).not.toBeNull();
    expect(vp!.poc).toBeGreaterThan(99);
    expect(vp!.poc).toBeLessThan(101);
    expect(vp!.val).toBeLessThanOrEqual(vp!.poc);
    expect(vp!.vah).toBeGreaterThanOrEqual(vp!.poc);
    expect(vp!.rows.reduce((s, r) => s + r.usd, 0)).toBeCloseTo(vp!.total, 3);
    expect(vp!.vah - vp!.val).toBeLessThan(10);
  });
});

describe("ngưỡng lệnh lớn", () => {
  it("nằm trong khoảng 20 nghìn tới 250 nghìn USD và làm tròn", () => {
    expect(bigTradeThreshold(1e6)).toBe(20_000);
    expect(bigTradeThreshold(4e9)).toBe(80_000);
    expect(bigTradeThreshold(1e12)).toBe(250_000);
  });
});

describe("quyền chọn", () => {
  it("đọc tên hợp đồng Deribit", () => {
    expect(parseDeribitExpiry("27MAR27")).toBe(Date.UTC(2027, 2, 27, 8));
    expect(parseDeribitExpiry("5JAN27")).toBe(Date.UTC(2027, 0, 5, 8));
    expect(parseDeribitExpiry("PERPETUAL")).toBeNull();
    expect(parseDeribitOption("BTC-27MAR27-60000-C")).toEqual({ expiry: Date.UTC(2027, 2, 27, 8), strike: 60000, type: "C" });
    expect(parseDeribitOption("BTC-PERPETUAL")).toBeNull();
  });
  const exp = Date.UTC(2027, 2, 27, 8), now = exp - 30 * DAY;
  const rows: OptionRow[] = [
    { expiry: exp, strike: 90, type: "P", oi: 100, iv: 60, vol: 5 },
    { expiry: exp, strike: 100, type: "C", oi: 50, iv: 55, vol: 10 },
    { expiry: exp, strike: 100, type: "P", oi: 30, iv: 55, vol: 2 },
    { expiry: exp, strike: 110, type: "C", oi: 200, iv: 58, vol: 20 },
  ];
  it("max pain là mức giá người mua quyền chọn nhận ít nhất", () => {
    // Tại 100: put 90 và call 110 đều hết giá trị, call/put 100 bằng 0.
    expect(maxPain(rows)).toBe(100);
    expect(maxPain([])).toBeNull();
  });
  it("gamma lớn nhất quanh giá hiện tại và bằng 0 khi thiếu dữ liệu", () => {
    expect(bsGamma(100, 100, 0.1, 0.6)).toBeGreaterThan(bsGamma(100, 150, 0.1, 0.6));
    expect(bsGamma(100, 100, 0, 0.6)).toBe(0);
    // Đối chiếu công thức: d1 = 0,5·σ·√T; gamma = φ(d1)/(S·σ·√T)
    const sig = 0.6, T = 0.25, d1 = 0.5 * sig * Math.sqrt(T);
    expect(bsGamma(100, 100, T, sig)).toBeCloseTo(Math.exp(-0.5 * d1 * d1) / Math.sqrt(2 * Math.PI) / (100 * sig * Math.sqrt(T)), 10);
  });
  it("tổng hợp put/call, tường và biến động tại giá hiện tại", () => {
    const s = optionsSummary(rows, 101, now);
    expect(s?.oiCall).toBe(250);
    expect(s?.oiPut).toBe(130);
    expect(s?.pcrOi).toBeCloseTo(0.52, 6);
    expect(s?.pcrVol).toBeCloseTo(7 / 30, 6);
    expect(s?.callWall).toBe(110);
    expect(s?.putWall).toBe(90);
    expect(s?.expiries).toHaveLength(1);
    expect(s?.expiries[0].atmIv).toBe(55);
    expect(s?.expiries[0].days).toBeCloseTo(30, 6);
    expect(s?.expiries[0].maxPain).toBe(100);
    expect(s?.strikes.find((x) => x.strike === 110)?.gex).toBeGreaterThan(0);
    expect(s?.strikes.find((x) => x.strike === 90)?.gex).toBeLessThan(0);
  });
  it("bỏ hợp đồng đã đáo hạn", () => expect(optionsSummary(rows, 101, exp + 1)).toBeNull());
});

describe("chênh lệch kỳ hạn", () => {
  it("quy ra % mỗi năm", () => {
    expect(annualizedBasis(102, 100, 73)).toBeCloseTo(10, 6);
    expect(annualizedBasis(102, 100, 0.1)).toBeNull();
  });
});

describe("kiểm chứng tín hiệu", () => {
  it("không nhìn trước tương lai và không đếm lặp một tín hiệu kéo dài", () => {
    // 200 ngày đi ngang hẹp rồi bứt lên mạnh kèm khối lượng lớn.
    const bars: Bar[] = [];
    for (let i = 0; i < 200; i++) {
      const c = 100 + Math.sin(i / 3) * 1.5;
      bars.push(bar(i, c, c + 1, c - 1, c, 1000));
    }
    for (let i = 0; i < 30; i++) {
      const c = 104 + i * 2;
      bars.push(bar(200 + i, c - 2, c + 0.5, c - 2.5, c, i === 0 ? 6000 : 2500));
    }
    const bt = backtestSignals("TESTUSDT", bars);
    expect(bt.daysTested).toBe(bars.length - 120);
    for (const t of bt.trades) {
      expect(t.t).toBeGreaterThanOrEqual(bars[120][0]);
      expect(t.entry).toBe(bars[t.t / DAY][4]);
    }
    // Không có hai lần liên tiếp cùng loại ở hai ngày sát nhau.
    for (let i = 1; i < bt.trades.length; i++) {
      if (bt.trades[i].type === bt.trades[i - 1].type) expect(bt.trades[i].t - bt.trades[i - 1].t).toBeGreaterThan(DAY);
    }
    // Cắt bớt tương lai không làm đổi các tín hiệu đã phát ra trước đó.
    const early = backtestSignals("TESTUSDT", bars.slice(0, 215));
    const same = bt.trades.filter((t) => t.t <= bars[214][0]).map((t) => `${t.t}${t.type}`);
    expect(early.trades.map((t) => `${t.t}${t.type}`)).toEqual(same);
    expect(bt.stats).toHaveLength(5);
    expect(bt.stats.reduce((s, x) => s + x.n, 0)).toBe(bt.trades.length);
  });
  it("thiếu dữ liệu thì không có gì để kiểm chứng", () => {
    const bt = backtestSignals("TESTUSDT", [bar(0, 1, 1, 1, 1)]);
    expect(bt.trades).toHaveLength(0);
    expect(bt.daysTested).toBe(0);
  });
});

describe("chỉ báo chu kỳ", () => {
  it("Mayer = giá / MA200 ngày, Pi Cycle so MA111 với 2 × MA350", () => {
    const daily = Array.from({ length: 400 }, (_, i) => bar(i, 100, 100, 100, i < 399 ? 100 : 150));
    const weekly = Array.from({ length: 210 }, (_, i) => bar(i * 7, 50, 50, 50, 50));
    const c = cycleIndicators(daily, weekly);
    expect(c?.ma200d).toBeCloseTo(100.25, 6);
    expect(c?.mayer).toBeCloseTo(150 / 100.25, 6);
    expect(c?.piGapPct).toBeLessThan(-49);
    expect(c?.ma200w).toBe(50);
    expect(c?.vs200wPct).toBeCloseTo(200, 6);
    expect(cycleIndicators(daily, weekly.slice(0, 50))?.ma200w).toBeNull();
    expect(cycleIndicators(daily.slice(0, 10), weekly)).toBeNull();
  });
});

describe("on-chain", () => {
  const day = (i: number, over: Partial<ChainDay> = {}): ChainDay => ({ t: i * DAY, mvrv: 2, mcap: 2_000_000, supply: 20, active: 1000, flowIn: 100, flowOut: 150, exSupply: 1000 - i, issUsd: 10, hash: 5, ...over });
  it("giá thực hiện = vốn hóa / MVRV / nguồn cung; ròng vào sàn = nạp − rút", () => {
    const c = onchain(Array.from({ length: 40 }, (_, i) => day(i)));
    expect(c.last?.price).toBe(100_000);
    expect(c.last?.realized).toBe(50_000);
    expect(c.last?.netflow).toBe(-50);
    expect(c.netflow7d).toBe(-350);
    expect(c.netflow30d).toBe(-1500);
    expect(c.exSupplyChg30dPct).toBeCloseTo((961 / 991 - 1) * 100, 6);
    expect(c.exSharePct).toBeCloseTo((961 / 20) * 100, 6);
    expect(c.last?.puell).toBeNull(); // chưa đủ 180 ngày
  });
  it("Puell = phát hành hôm nay / trung bình một năm", () => {
    const days = Array.from({ length: 400 }, (_, i) => day(i, { issUsd: i === 399 ? 30 : 10 }));
    const c = onchain(days);
    expect(c.last?.puell).toBeCloseTo(30 / ((364 * 10 + 30) / 365), 6);
  });
  it("thiếu số liệu thì để trống, không đoán", () => {
    const c = onchain([day(0, { mvrv: null, flowIn: null })]);
    expect(c.last?.realized).toBeNull();
    expect(c.last?.netflow).toBeNull();
    expect(c.netflow7d).toBeNull();
  });
});
