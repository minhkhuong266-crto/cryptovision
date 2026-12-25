"use client";

/** Dữ liệu cá nhân: chỉ nằm trong bộ nhớ của trình duyệt trên máy này (localStorage), không gửi đi đâu. */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Holding = { id: string; base: string; qty: number; cost: number; note?: string };
export type AlertKind = "price_above" | "price_below" | "funding_above" | "funding_below" | "score_above" | "score_below";
export type Alert = { id: string; base: string; kind: AlertKind; value: number; createdAt: number; firedAt?: number; firedValue?: number; seen?: boolean };

export const ALERT_LABELS: Record<AlertKind, string> = {
  price_above: "Giá vượt lên trên", price_below: "Giá xuống dưới",
  funding_above: "Funding cao hơn (%)", funding_below: "Funding thấp hơn (%)",
  score_above: "Điểm cao hơn", score_below: "Điểm thấp hơn",
};

type Backup = { app: "cryptovision"; version: 1; exportedAt: string; watch: string[]; holdings: Holding[]; alerts: Alert[] };

type LocalState = {
  watch: string[];
  holdings: Holding[];
  alerts: Alert[];
  toggleWatch: (base: string) => void;
  addHolding: (h: Omit<Holding, "id">) => void;
  removeHolding: (id: string) => void;
  addAlert: (a: Pick<Alert, "base" | "kind" | "value">) => void;
  removeAlert: (id: string) => void;
  fireAlert: (id: string, value: number) => void;
  rearmAlert: (id: string) => void;
  markSeen: () => void;
  exportBackup: () => Backup;
  importBackup: (raw: unknown) => { ok: true; counts: string } | { ok: false; reason: string };
};

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const isBase = (x: unknown): x is string => typeof x === "string" && /^[A-Z0-9]{1,20}$/.test(x);
const KINDS = Object.keys(ALERT_LABELS);

export const useLocal = create<LocalState>()(
  persist(
    (set, get) => ({
      watch: [],
      holdings: [],
      alerts: [],
      toggleWatch: (base) => set({ watch: get().watch.includes(base) ? get().watch.filter((b) => b !== base) : [...get().watch, base] }),
      addHolding: (h) => set({ holdings: [...get().holdings, { ...h, id: uid() }] }),
      removeHolding: (id) => set({ holdings: get().holdings.filter((h) => h.id !== id) }),
      addAlert: (a) => set({ alerts: [{ ...a, id: uid(), createdAt: Date.now() }, ...get().alerts] }),
      removeAlert: (id) => set({ alerts: get().alerts.filter((a) => a.id !== id) }),
      fireAlert: (id, value) => set({ alerts: get().alerts.map((a) => (a.id === id && !a.firedAt ? { ...a, firedAt: Date.now(), firedValue: value, seen: false } : a)) }),
      rearmAlert: (id) => set({ alerts: get().alerts.map((a) => (a.id === id ? { ...a, firedAt: undefined, firedValue: undefined, seen: undefined } : a)) }),
      markSeen: () => set({ alerts: get().alerts.map((a) => (a.firedAt && !a.seen ? { ...a, seen: true } : a)) }),
      exportBackup: () => ({ app: "cryptovision", version: 1, exportedAt: new Date().toISOString(), watch: get().watch, holdings: get().holdings, alerts: get().alerts }),
      importBackup: (raw) => {
        const b = raw as Partial<Backup> | null;
        if (!b || b.app !== "cryptovision" || !Array.isArray(b.watch) || !Array.isArray(b.holdings) || !Array.isArray(b.alerts)) return { ok: false, reason: "Tệp này không phải bản sao lưu của CryptoVision." };
        // Chỉ nhận đúng các trường đã biết, đúng kiểu – bỏ mọi thứ khác trong tệp.
        const watch = b.watch.filter(isBase);
        const holdings = b.holdings.filter((h) => h && isBase(h.base) && isNum(h.qty) && isNum(h.cost)).map((h) => ({ id: uid(), base: h.base, qty: h.qty, cost: h.cost, note: typeof h.note === "string" ? h.note.slice(0, 200) : undefined }));
        const alerts = b.alerts.filter((a) => a && isBase(a.base) && KINDS.includes(a.kind) && isNum(a.value)).map((a) => ({ id: uid(), base: a.base, kind: a.kind, value: a.value, createdAt: isNum(a.createdAt) ? a.createdAt : Date.now() }));
        set({ watch, holdings, alerts });
        return { ok: true, counts: `${holdings.length} khoản nắm giữ, ${watch.length} coin theo dõi, ${alerts.length} cảnh báo` };
      },
    }),
    { name: "cv-local", version: 1 },
  ),
);
