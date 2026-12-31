import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWallet } from "../src/data/pro";

const hist = (...v: number[]) => v.map((x, i) => [i * 1000, String(x)]);
const win = (account: number[], pnl: number[]) => ({ accountValueHistory: hist(...account), pnlHistory: hist(...pnl), vlm: "10" });
/** Hyperliquid giả: trả theo loại câu hỏi; loại không khai thì báo lỗi 500. */
function stub(replies: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    const { type } = JSON.parse(String(init.body)) as { type: string };
    return type in replies ? new Response(JSON.stringify(replies[type]), { status: 200 }) : new Response("lỗi", { status: 500 });
  }));
}
const state = { marginSummary: { accountValue: "8000000", totalNtlPos: "99000000" }, assetPositions: [] };
const portfolio = [
  ["day", win([39_000_000, 39_200_000], [0, 1])], ["month", win([30, 40], [0, 7])], ["allTime", win([1, 38_500_000], [0, 106])],
  ["perpMonth", win([3, 4], [0, 5])], ["perpAllTime", win([1, 8_000_000], [0, 99])],
];

describe("hồ sơ ví: số vốn", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("vốn là giá trị cả tài khoản mới nhất, phần phái sinh để riêng; lãi lỗ vẫn là của phần phái sinh", async () => {
    stub({ clearinghouseState: state, portfolio, userFills: [], subAccounts: [{}, {}] });
    const w = await fetchWallet("0xABC");
    expect(w.accountUsd).toBe(39_200_000);
    expect(w.perpUsd).toBe(8_000_000);
    expect(w.subCount).toBe(2);
    expect(w.equity.at(-1)![1]).toBe(38_500_000); // đường tài sản cũng là của cả tài khoản
    expect([w.pnlMonth, w.pnlAll]).toEqual([5, 99]);
  });

  it("không đọc được lịch sử tài khoản thì lùi về phần phái sinh; không có ví con thì đếm 0", async () => {
    stub({ clearinghouseState: state, userFills: [], subAccounts: null });
    const w = await fetchWallet("0xabc");
    expect(w.accountUsd).toBe(8_000_000);
    expect(w.subCount).toBe(0);
  });
});
