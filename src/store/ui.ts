"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

type UIState = {
  theme: "dark" | "light";
  collapsed: boolean;
  setTheme: (t: "dark" | "light") => void;
  toggleTheme: () => void;
  toggleCollapsed: () => void;
};

function applyTheme(t: "dark" | "light") {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", t === "dark");
  try {
    localStorage.setItem("cv-theme", t);
  } catch {
    /* ignore */
  }
}

export const useUI = create<UIState>()(
  persist(
    (set, get) => ({
      theme: "dark",
      collapsed: false,
      setTheme: (t) => {
        applyTheme(t);
        set({ theme: t });
      },
      toggleTheme: () => get().setTheme(get().theme === "dark" ? "light" : "dark"),
      toggleCollapsed: () => set({ collapsed: !get().collapsed }),
    }),
    { name: "cv-ui", onRehydrateStorage: () => (state) => state && applyTheme(state.theme) },
  ),
);
