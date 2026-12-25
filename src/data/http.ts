/** Gọi các nguồn công khai thẳng từ trình duyệt. Không có máy chủ trung gian, không gửi thông tin người dùng. */

export class SourceError extends Error {
  constructor(public source: string, public detail: string, public status?: number) {
    super(`${source}: ${detail}`);
    this.name = "SourceError";
  }
}

export async function getJson<T>(source: string, url: string, init?: RequestInit, timeoutMs = 20_000): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal, cache: "no-store" });
    if (!res.ok) {
      const why = res.status === 429 || res.status === 418 ? "nguồn đang giới hạn tốc độ, thử lại sau ít phút" : res.status === 451 || res.status === 403 ? "nguồn từ chối kết nối từ mạng này" : `lỗi ${res.status}`;
      throw new SourceError(source, why, res.status);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof SourceError) throw e;
    const aborted = e instanceof DOMException && e.name === "AbortError";
    throw new SourceError(source, aborted ? "không phản hồi" : "không kết nối được (kiểm tra mạng)");
  } finally {
    clearTimeout(timer);
  }
}

export const postJson = <T>(source: string, url: string, body: unknown) =>
  getJson<T>(source, url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** Chạy song song có giới hạn; phần tử lỗi trả null (nguồn thiếu một mã không làm hỏng cả lượt). */
export async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>, onDone?: (done: number, total: number) => void): Promise<(R | null)[]> {
  const out: (R | null)[] = new Array(items.length).fill(null);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i], i);
      } catch {
        out[i] = null;
      }
      onDone?.(++done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export const num = (x: unknown): number | null => {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
