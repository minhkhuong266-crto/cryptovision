"use client";

import { useSyncExternalStore, type ReactNode } from "react";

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