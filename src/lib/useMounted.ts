"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

const subscribe = () => () => {};

/** true sau khi hydrate xong ở client, false khi dựng sẵn lúc build – không dùng setState trong effect. */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

/**
 * Chỉ dựng phần con trên trình duyệt. Dùng cho các trang đọc tham số trên địa chỉ hoặc dữ liệu lưu trên máy:
 * bản dựng sẵn không biết những thứ đó nên nếu dựng trước sẽ lệch với lần dựng đầu ở trình duyệt.
 */
export function ClientOnly({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }): ReactNode {
  return useMounted() ? children : fallback;
}

/** Thời điểm hiện tại, tự cập nhật sau mỗi `everyMs` – để không gọi Date.now() trong lúc vẽ. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
