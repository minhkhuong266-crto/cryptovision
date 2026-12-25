"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, WifiOff, X } from "lucide-react";
import { APP_NAME, BASE_PATH, isIOS, isStandalone } from "@/lib/config";

/** Sự kiện Chrome/Edge/Android phát khi trang đủ điều kiện cài đặt (Safari iOS không có). */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "cv-install-dismissed";
const noop = () => () => {};

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}
const subscribePrompt = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

/** Trạng thái cài đặt của thiết bị hiện tại. `undefined` trong lúc dựng tĩnh/hydrate. */
export function useInstallState() {
  const prompt = useSyncExternalStore(subscribePrompt, () => deferred, () => null);
  const env = useSyncExternalStore(noop, () => (isStandalone() ? "standalone" : isIOS() ? "ios" : "other"), () => undefined);
  const install = async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    listeners.forEach((l) => l());
    return outcome === "accepted";
  };
  return { env, canPrompt: !!prompt, install };
}

/** Đăng ký service worker (chỉ ở bản build production – ở chế độ dev nó sẽ giữ cache gây khó chịu). */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/`, updateViaCache: "none" }).catch(() => undefined);
    if (document.readyState === "complete") void register();
    else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);
  return null;
}

const subscribeOnline = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

export function OfflineBar() {
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-ref/20 px-3 py-1.5 text-xs text-ref">
      <WifiOff size={13} /> Đang mất kết nối mạng – số liệu có thể chưa cập nhật.
    </div>
  );
}

/** Thanh mời cài ứng dụng lên màn hình chính. Ẩn khi đã cài hoặc người dùng đã tắt. */
export function InstallBanner() {
  const { env, canPrompt, install } = useInstallState();
  const dismissed = useSyncExternalStore(noop, () => window.localStorage.getItem(DISMISS_KEY) === "1", () => true);
  const [closed, setClosed] = useState(false);
  if (closed || dismissed || !env || env === "standalone" || (env === "other" && !canPrompt)) return null;

  const close = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* bỏ qua */
    }
    setClosed(true);
  };

  return (
    <div className="mx-3 mb-2 flex items-center gap-3 rounded-xl border border-brand/40 bg-card px-3 py-2.5 text-sm shadow-lg md:mx-0">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand/20 text-brand"><Download size={18} /></span>
      <div className="min-w-0 flex-1">
        <div className="font-medium">Cài {APP_NAME} lên màn hình chính</div>
        {env === "ios" ? (
          <div className="text-xs text-muted">Bấm <Share size={12} className="inline -mt-0.5" /> Chia sẻ trong Safari → <b>Thêm vào MH chính</b>. <Link href="/install" className="text-brand hover:underline">Xem hướng dẫn</Link></div>
        ) : (
          <div className="text-xs text-muted">Mở nhanh như ứng dụng, toàn màn hình.</div>
        )}
      </div>
      {env !== "ios" && <button className="btn-primary shrink-0 text-xs" onClick={() => void install().then((ok) => ok && setClosed(true))}>Cài đặt</button>}
      <button className="shrink-0 p-1 text-muted hover:text-text" onClick={close} aria-label="Đóng lời mời cài đặt"><X size={16} /></button>
    </div>
  );
}
