"use client";

/**
 * Luồng dữ liệu trực tiếp qua WebSocket công khai của Binance (không cần khóa, chỉ nghe):
 *  - future:    wss://fstream.binance.com/market/ws  (nhóm luồng "market" – địa chỉ /ws cũ vẫn mở nhưng không còn đẩy giá)
 *  - giao ngay: wss://stream.binance.com/ws, dự phòng data-stream.binance.vision
 * Ứng dụng chỉ gửi yêu cầu đăng ký/hủy luồng. Tự nối lại khi rớt mạng, tự ngắt khi ứng dụng bị ẩn để đỡ tốn pin và dữ liệu.
 * Giá được gom lại và báo cho giao diện tối đa mỗi giây một lần.
 */
import { useEffect, useRef, useSyncExternalStore } from "react";

export type Venue = "fut" | "spot";
/** c: giá mới nhất, o: giá 24 giờ trước, q: giá trị giao dịch 24 giờ (USDT), t: lúc nhận, d: hướng của lần đổi giá gần nhất. */
export type Tick = { c: number; o: number; q: number; t: number; d: -1 | 0 | 1 };
export type StreamStatus = "off" | "connecting" | "live";
export type LiveStatus = { enabled: boolean; fut: StreamStatus; spot: StreamStatus };
export type StreamMessage = Record<string, unknown>;
type Handler = (msg: StreamMessage) => void;

const URLS: Record<Venue, string[]> = {
  fut: ["wss://fstream.binance.com/market/ws"],
  spot: ["wss://stream.binance.com:443/ws", "wss://data-stream.binance.vision/ws"],
};
const VENUES: Venue[] = ["fut", "spot"];
const BACKOFF = [1000, 2000, 5000, 15_000, 30_000];
const FRESH_MS = 90_000;
const STALE_MS = 60_000;

type Conn = {
  ws: WebSocket | null; want: Map<string, number>; sent: Set<string>; handlers: Map<string, Set<Handler>>; status: StreamStatus;
  retry: number; urlIdx: number; timer: ReturnType<typeof setTimeout> | null; sync: ReturnType<typeof setTimeout> | null; lastMsg: number; id: number;
};
const mk = (): Conn => ({ ws: null, want: new Map(), sent: new Set(), handlers: new Map(), status: "off", retry: 0, urlIdx: 0, timer: null, sync: null, lastMsg: 0, id: 0 });

const conns: Record<Venue, Conn> = { fut: mk(), spot: mk() };
const ticks: Record<Venue, Map<string, Tick>> = { fut: new Map(), spot: new Map() };
const listeners = new Set<() => void>();
const SERVER_STATUS: LiveStatus = { enabled: true, fut: "off", spot: "off" };
let statusSnap: LiveStatus = SERVER_STATUS;
let enabled = true, visible = true, version = 0, dirty = false, inited = false;

const bump = () => {
  version++;
  listeners.forEach((l) => l());
};

function setStatus(v: Venue, s: StreamStatus) {
  if (conns[v].status === s) return;
  conns[v].status = s;
  statusSnap = { ...statusSnap, [v]: s };
  bump();
}

/** Tên luồng mà một tin thuộc về – để chuyển đúng tới nơi đã đăng ký. */
function streamOf(msg: StreamMessage): string | null {
  const e = msg.e, s = typeof msg.s === "string" ? msg.s.toLowerCase() : "";
  if (e === "24hrMiniTicker") return `${s}@miniTicker`;
  if (e === "aggTrade") return `${s}@aggTrade`;
  if (e === "forceOrder") return "!forceOrder@arr";
  if (e === "kline") return `${s}@kline_${(msg.k as { i?: string } | undefined)?.i ?? ""}`;
  return null;
}

function route(v: Venue, msg: StreamMessage) {
  if (!msg || typeof msg !== "object" || typeof msg.e !== "string") return;
  if (msg.e === "24hrMiniTicker" && typeof msg.s === "string") {
    const c = Number(msg.c), prev = ticks[v].get(msg.s);
    if (Number.isFinite(c) && c > 0) {
      ticks[v].set(msg.s, { c, o: Number(msg.o), q: Number(msg.q), t: Date.now(), d: prev && c !== prev.c ? (c > prev.c ? 1 : -1) : prev?.d ?? 0 });
      dirty = true;
    }
  }
  const name = streamOf(msg);
  if (name) conns[v].handlers.get(name)?.forEach((h) => h(msg));
}

function onMessage(v: Venue, raw: string) {
  conns[v].lastMsg = Date.now();
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  if (Array.isArray(msg)) msg.forEach((m) => route(v, m as StreamMessage));
  else route(v, msg as StreamMessage);
}

const shouldRun = (v: Venue) => enabled && visible && conns[v].want.size > 0 && typeof WebSocket !== "undefined";

function schedule(v: Venue) {
  const c = conns[v];
  if (c.timer) return;
  const delay = BACKOFF[Math.min(c.retry, BACKOFF.length - 1)];
  c.retry++;
  c.urlIdx++;
  c.timer = setTimeout(() => {
    c.timer = null;
    connect(v);
  }, delay);
}

function connect(v: Venue) {
  const c = conns[v];
  if (c.ws || !shouldRun(v)) return;
  if (c.timer) {
    clearTimeout(c.timer);
    c.timer = null;
  }
  setStatus(v, "connecting");
  let ws: WebSocket;
  try {
    ws = new WebSocket(URLS[v][c.urlIdx % URLS[v].length]);
  } catch {
    schedule(v);
    return;
  }
  c.ws = ws;
  c.sent = new Set();
  ws.onopen = () => {
    if (c.ws !== ws) return;
    c.lastMsg = Date.now();
    syncSubs(v);
  };
  ws.onmessage = (ev) => {
    if (c.ws !== ws) return;
    c.retry = 0;
    if (c.status !== "live") setStatus(v, "live");
    if (typeof ev.data === "string") onMessage(v, ev.data);
  };
  ws.onclose = () => {
    if (c.ws !== ws) return;
    c.ws = null;
    c.sent = new Set();
    if (shouldRun(v)) {
      setStatus(v, "connecting");
      schedule(v);
    } else setStatus(v, "off");
  };
  ws.onerror = () => {
    try {
      ws.close();
    } catch {
      /* bỏ qua */
    }
  };
}

function disconnect(v: Venue) {
  const c = conns[v];
  if (c.timer) {
    clearTimeout(c.timer);
    c.timer = null;
  }
  const ws = c.ws;
  c.ws = null;
  c.sent = new Set();
  if (ws) {
    try {
      ws.close();
    } catch {
      /* bỏ qua */
    }
  }
  setStatus(v, "off");
}

/** Đưa trạng thái kết nối và danh sách luồng đã đăng ký về đúng với những gì giao diện đang cần. */
function syncSubs(v: Venue) {
  const c = conns[v];
  if (!shouldRun(v)) {
    if (c.ws || c.timer || c.status !== "off") disconnect(v);
    return;
  }
  if (!c.ws) {
    connect(v);
    return;
  }
  if (c.ws.readyState !== WebSocket.OPEN) return; // onopen sẽ gọi lại
  const add = [...c.want.keys()].filter((s) => !c.sent.has(s));
  const del = [...c.sent].filter((s) => !c.want.has(s));
  const send = (method: string, params: string[]) => {
    for (let i = 0; i < params.length; i += 150) c.ws?.send(JSON.stringify({ method, params: params.slice(i, i + 150), id: ++c.id }));
  };
  if (add.length) {
    send("SUBSCRIBE", add);
    add.forEach((s) => c.sent.add(s));
  }
  if (del.length) {
    send("UNSUBSCRIBE", del);
    del.forEach((s) => c.sent.delete(s));
  }
}

function queueSync(v: Venue) {
  const c = conns[v];
  if (c.sync) return;
  c.sync = setTimeout(() => {
    c.sync = null;
    syncSubs(v);
  }, 120);
}

function init() {
  if (inited || typeof window === "undefined") return;
  inited = true;
  try {
    enabled = localStorage.getItem("cv-live") !== "0";
  } catch {
    /* bỏ qua */
  }
  statusSnap = { ...statusSnap, enabled };
  visible = document.visibilityState !== "hidden";
  document.addEventListener("visibilitychange", () => {
    visible = document.visibilityState !== "hidden";
    VENUES.forEach(syncSubs);
  });
  window.addEventListener("online", () => VENUES.forEach((v) => {
    conns[v].retry = 0;
    if (!conns[v].ws) {
      if (conns[v].timer) clearTimeout(conns[v].timer);
      conns[v].timer = null;
      connect(v);
    }
  }));
  setInterval(() => {
    if (dirty) {
      dirty = false;
      bump();
    }
    // Kết nối còn mở mà im lặng quá lâu (mạng chập chờn): đóng để nối lại.
    for (const v of VENUES) {
      const c = conns[v];
      if (c.ws && c.sent.size > 0 && Date.now() - c.lastMsg > STALE_MS) {
        const ws = c.ws;
        c.ws = null;
        c.sent = new Set();
        try {
          ws.close();
        } catch {
          /* bỏ qua */
        }
        setStatus(v, "connecting");
        schedule(v);
      }
    }
  }, 1000);
}

/** Đăng ký nghe một số luồng; trả về hàm hủy. Nhiều nơi cùng nghe một luồng thì chỉ đăng ký với sàn một lần. */
export function subscribe(v: Venue, streams: string[], handler?: Handler): () => void {
  init();
  const c = conns[v];
  for (const s of streams) {
    c.want.set(s, (c.want.get(s) ?? 0) + 1);
    if (handler) {
      let hs = c.handlers.get(s);
      if (!hs) c.handlers.set(s, (hs = new Set()));
      hs.add(handler);
    }
  }
  queueSync(v);
  return () => {
    for (const s of streams) {
      const n = (c.want.get(s) ?? 1) - 1;
      if (n <= 0) c.want.delete(s);
      else c.want.set(s, n);
      if (handler) c.handlers.get(s)?.delete(handler);
    }
    queueSync(v);
  };
}

/** Nghe các luồng trong lúc thành phần còn hiển thị. `handler` nhận từng tin (dùng cho lệnh lớn, thanh lý, nến). */
export function useStream(v: Venue, streams: string[], handler?: Handler) {
  const key = streams.join(",");
  const ref = useRef<Handler | undefined>(handler);
  const hasHandler = !!handler;
  useEffect(() => {
    ref.current = handler;
  });
  useEffect(() => {
    if (!key) return;
    return subscribe(v, key.split(","), hasHandler ? (m) => ref.current?.(m) : undefined);
  }, [v, key, hasHandler]);
}

const subscribeStore = (cb: () => void) => {
  init();
  listeners.add(cb);
  return () => void listeners.delete(cb);
};

/** Số tăng dần mỗi khi có giá mới (tối đa mỗi giây một lần) – dùng làm tín hiệu vẽ lại. */
export const useLiveVersion = (): number => useSyncExternalStore(subscribeStore, () => version, () => 0);
export const useLiveStatus = (): LiveStatus => useSyncExternalStore(subscribeStore, () => statusSnap, () => SERVER_STATUS);

/** Giá trực tiếp mới nhất của một mã; undefined nếu chưa có hoặc đã cũ quá 90 giây. */
export function liveTick(v: Venue, symbol: string): Tick | undefined {
  const t = ticks[v].get(symbol);
  return t && Date.now() - t.t < FRESH_MS ? t : undefined;
}

export function setLiveEnabled(on: boolean) {
  init();
  enabled = on;
  try {
    localStorage.setItem("cv-live", on ? "1" : "0");
  } catch {
    /* bỏ qua */
  }
  statusSnap = { ...statusSnap, enabled: on };
  VENUES.forEach(syncSubs);
  bump();
}

/** Mã giao ngay ứng với một hợp đồng future: cùng tên, hoặc bỏ tiền tố 1000 (khi đó giá giao ngay phải nhân lên). */
export function spotRef(symbol: string, has: (s: string) => boolean): { symbol: string; mult: number } | null {
  if (has(symbol)) return { symbol, mult: 1 };
  const m = /^(1000000|1000)(.+)$/.exec(symbol);
  if (m && has(m[2])) return { symbol: m[2], mult: Number(m[1]) };
  return null;
}
