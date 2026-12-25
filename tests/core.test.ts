import { describe, expect, it } from "vitest";
import { atr, ema, lin, pctChange, rsi, sma } from "../src/core/indicators";
import { baseLength, computeFeatures, NO_DERIVS, type Bar, type Derivs } from "../src/core/features";
import { fundingPoints, gradeOf, MAX_POINTS, oiPoints, radarScore, rate } from "../src/core/rating";
import { detectSignal, estimateLiquidations } from "../src/core/signals";
import { cyclePhase, fundingHealth, healthLabel, marketHealth } from "../src/core/health";

const DAY = 86_400_000;
/** Dựng nến từ dãy giá đóng cửa: biên độ ±1%, giá trị giao dịch tùy chọn theo từng ngày. */
function mk(closes: number[], q: number | number[] = 50e6): Bar[] {
  return closes.map((c, i) => [i * DAY, i ? closes[i - 1] : c, c * 1.01, c * 0.99, c, 1000, Array.isArray(q) ? q[i] : q]);
}
const ramp = (n: number, start: number, step: number) => Array.from({ length: n }, (_, i) => start * (1 + step) ** i);
const flat = (n: number, v: number) => Array.from({ length: n }, (_, i) => v * (1 + (i % 2 ? 0.004 : -0.004)));

describe("chỉ báo", () => {
  it("SMA và EMA", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
    const e = ema([1, 2, 3, 4, 5], 3);
    expect(e[2]).toBe(2);              // khởi tạo bằng SMA
    expect(e[4]).toBeCloseTo(4, 6);    // dãy tuyến tính: EMA trễ đúng 1 đơn vị
  });
  it("RSI: toàn tăng = 100, tăng giảm đều nhau = 50", () => {
    expect(rsi(ramp(30, 100, 0.01)).at(-1)).toBe(100);
    const zig = Array.from({ length: 60 }, (_, i) => 100 + (i % 2));
    expect(rsi(zig).at(-1)).toBeGreaterThan(45);
    expect(rsi(zig).at(-1)).toBeLessThan(55);
    expect(rsi([1, 2, 3]).at(-1)).toBeNull();
  });
  it("ATR của nến có biên độ cố định", () => {
    const n = 40, h = new Array(n).fill(102), l = new Array(n).fill(98), c = new Array(n).fill(100);
    expect(atr(h, l, c).at(-1)).toBeCloseTo(4, 6);
  });
  it("pctChange và lin xử lý thiếu dữ liệu", () => {
    expect(pctChange([100, 110], 1)).toBeCloseTo(10, 6);
    expect(pctChange([100], 1)).toBeNull();
    expect(lin(null, 0, 10, 8)).toBe(4);       // thiếu -> trung tính
    expect(lin(20, 0, 10, 8)).toBe(8);
    expect(lin(-5, 0, 10, 8)).toBe(0);
  });
});

describe("đặc trưng", () => {
  it("xu hướng tăng: giá trên các MA, mạnh hơn BTC đi ngang", () => {
    const f = computeFeatures("AAAUSDT", mk(ramp(260, 10, 0.005)), flat(260, 50_000))!;
    expect(f.base).toBe("AAA");
    expect(f.trend).toBe("up");
    expect(f.price).toBeGreaterThan(f.ma20!);
    expect(f.ma20!).toBeGreaterThan(f.ma50!);
    expect(f.ma50!).toBeGreaterThan(f.ma200!);
    expect(f.ma50Rising).toBe(true);
    expect(f.rs30!).toBeGreaterThan(10);
    expect(f.drawdown).toBeLessThanOrEqual(0);
    expect(f.upVolShare).toBe(1);
  });
  it("coin mới niêm yết: thiếu MA200 thì để trống, không bịa", () => {
    const f = computeFeatures("NEWUSDT", mk(ramp(40, 1, 0.01)))!;
    expect(f.ma200).toBeNull();
    expect(f.chg90d).toBeNull();
    expect(f.rs30).toBeNull();
    expect(computeFeatures("XUSDT", mk([1, 2, 3]))).toBeNull();
  });
  it("độ dài nền giá", () => {
    expect(baseLength([...ramp(30, 50, 0.03), ...flat(25, 120), 150])).toBeGreaterThanOrEqual(24);
    expect(baseLength(ramp(60, 10, 0.05))).toBeLessThan(6);
  });
});

describe("chấm điểm", () => {
  const up = computeFeatures("UPUSDT", mk(ramp(260, 10, 0.004), 300e6), flat(260, 50_000))!;
  const down = computeFeatures("DNUSDT", mk(ramp(260, 10, -0.004), 300e6), flat(260, 50_000))!;
  const healthy: Derivs = { funding: 0.00008, oiUsd: 5e8, oiChg1d: 1, oiChg7d: 8 };
  it("tổng điểm tối đa là 100 và điểm nằm trong khoảng", () => {
    expect(Object.values(MAX_POINTS).reduce((a, b) => a + b, 0)).toBe(100);
    for (const f of [up, down]) {
      const r = rate(f, healthy);
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(100);
      expect(r.parts).toHaveLength(6);
      for (const p of r.parts) expect(p.points).toBeLessThanOrEqual(p.max + 0.05);
    }
  });
  it("xu hướng tăng điểm cao hơn xu hướng giảm", () => {
    expect(rate(up, healthy).score).toBeGreaterThan(rate(down, healthy).score + 25);
  });
  it("thiếu số liệu phái sinh thì chấm trung tính và nói rõ", () => {
    const part = rate(up, NO_DERIVS).parts.find((p) => p.key === "derivs")!;
    expect(part.points).toBe(7.5);
    expect(part.why).toContain("Chưa có số liệu phái sinh");
  });
  it("funding quá cao bị trừ điểm; giá giảm kèm vị thế mở tăng là xấu nhất", () => {
    expect(fundingPoints(0.00008)).toBeGreaterThan(fundingPoints(0.0004));
    expect(fundingPoints(0.0004)).toBeGreaterThan(fundingPoints(0.001));
    expect(oiPoints(5, 10)).toBeGreaterThan(oiPoints(5, -10));
    expect(oiPoints(-5, 10)).toBeLessThan(oiPoints(-5, -10));
  });
  it("thang điểm chữ và radar", () => {
    expect([gradeOf(90), gradeOf(76), gradeOf(66), gradeOf(56), gradeOf(46), gradeOf(36), gradeOf(10)]).toEqual(["A+", "A", "B+", "B", "C", "D", "E"]);
    expect(radarScore(up)).toBeGreaterThanOrEqual(0);
    expect(radarScore(up)).toBeLessThanOrEqual(100);
  });
});

describe("tín hiệu", () => {
  it("vượt nền: giá vượt đỉnh 20 ngày kèm khối lượng lớn, có điểm cắt lỗ và mục tiêu hợp lý", () => {
    const closes = [...ramp(40, 80, 0.006), ...flat(40, 100), 108];
    const q = closes.map((_, i) => (i === closes.length - 1 ? 200e6 : 50e6));
    const bars = mk(closes, q);
    const f = computeFeatures("BRKUSDT", bars)!;
    const s = detectSignal(f, NO_DERIVS, bars)!;
    expect(s.type).toBe("breakout");
    expect(s.side).toBe("buy");
    expect(s.stop!).toBeLessThan(s.entry!);
    expect(s.target1!).toBeCloseTo(s.entry! + 2 * (s.entry! - s.stop!), 6);
    expect(s.target2!).toBeGreaterThan(s.target1!);
  });
  it("vượt đỉnh nhưng khối lượng thấp thì không báo vượt nền", () => {
    const bars = mk([...ramp(40, 80, 0.006), ...flat(40, 100), 108]);
    expect(detectSignal(computeFeatures("LOWUSDT", bars)!, NO_DERIVS, bars)?.type).not.toBe("breakout");
  });
  it("gãy đáy 20 ngày kèm khối lượng là cảnh báo", () => {
    const closes = [...flat(60, 100), 92];
    const bars = mk(closes, closes.map((_, i) => (i === closes.length - 1 ? 150e6 : 50e6)));
    const s = detectSignal(computeFeatures("BRDUSDT", bars)!, NO_DERIVS, bars)!;
    expect(s.type).toBe("breakdown");
    expect(s.side).toBe("risk");
  });
  it("funding rất cao cùng vị thế mở tăng mạnh là đòn bẩy quá nóng", () => {
    const bars = mk(flat(80, 100));
    const s = detectSignal(computeFeatures("HOTUSDT", bars)!, { funding: 0.001, oiUsd: 1e9, oiChg1d: 5, oiChg7d: 35 }, bars)!;
    expect(s.type).toBe("overheat");
  });
  it("ước tính thanh lý: long nằm dưới giá, short nằm trên giá, tổng không vượt vị thế mở", () => {
    const bars = mk(flat(120, 100), 80e6);
    const liq = estimateLiquidations(bars, 1e9);
    expect(liq.length).toBeGreaterThan(0);
    for (const b of liq) {
      if (b.pct > 0) expect(b.longUsd).toBe(0);
      else expect(b.shortUsd).toBe(0);
    }
    const sum = liq.reduce((s, b) => s + b.longUsd + b.shortUsd, 0);
    expect(sum).toBeGreaterThan(0);
    expect(sum).toBeLessThanOrEqual(1e9 + 1);
    expect(estimateLiquidations(bars, 0)).toEqual([]);
  });
});

describe("sức khỏe thị trường", () => {
  const btcFlat = flat(260, 50_000);
  const bull = Array.from({ length: 12 }, (_, i) => computeFeatures(`U${i}USDT`, mk(ramp(260, 5 + i, 0.004)), btcFlat)!);
  const bear = Array.from({ length: 12 }, (_, i) => computeFeatures(`D${i}USDT`, mk(ramp(260, 5 + i, -0.004)), btcFlat)!);
  it("thị trường tăng điểm cao hơn thị trường giảm, đều trong 0–100", () => {
    const hi = marketHealth(bull, bull[0], { fng: 70, avgFunding: 0.00008 });
    const lo = marketHealth(bear, bear[0], { fng: 15, avgFunding: -0.0002 });
    expect(hi.score).toBeGreaterThan(lo.score + 30);
    for (const h of [hi, lo]) {
      expect(h.score).toBeGreaterThanOrEqual(0);
      expect(h.score).toBeLessThanOrEqual(100);
      expect(h.parts.reduce((s, p) => s + p.weight, 0)).toBe(100);
    }
    expect(hi.breadth.up).toBe(12);
    expect(lo.breadth.down).toBe(12);
  });
  it("thiếu nguồn phụ (tâm lý, funding) vẫn tính được", () => {
    const h = marketHealth(bull, undefined, { fng: null, avgFunding: null });
    expect(h.score).toBeGreaterThan(0);
    expect(h.parts.find((p) => p.key === "sentiment")!.why).toContain("Chưa có");
  });
  it("nhãn và chu kỳ", () => {
    expect(healthLabel(90)).toBe("Rất tích cực");
    expect(healthLabel(30)).toBe("Tiêu cực");
    expect(fundingHealth(0.00008)).toBeGreaterThan(fundingHealth(0.0008));
    expect(cyclePhase(0.9).key).toBe("bottom");
    expect(cyclePhase(1.5).key).toBe("recovery");
    expect(cyclePhase(2.5).key).toBe("growth");
    expect(cyclePhase(3.6).key).toBe("euphoria");
  });
});
