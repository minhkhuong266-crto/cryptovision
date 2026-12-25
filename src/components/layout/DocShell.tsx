"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { APP_NAME, withBase } from "@/lib/config";

/** Khung trang nội dung (hướng dẫn cài đặt): toàn màn hình, không có thanh điều hướng. */
export function DocShell({ title, updated, children }: { title: string; updated?: string; children: ReactNode }) {
  const router = useRouter();
  const back = () => (window.history.length > 1 ? router.back() : router.push("/"));
  return (
    <div className="min-h-[100dvh] safe-top safe-bottom">
      <header className="sticky top-0 z-30 border-b border-border bg-nav/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
          <button onClick={back} className="btn-ghost !px-2" aria-label="Quay lại"><ArrowLeft size={16} /></button>
          <Link href="/" className="flex min-w-0 items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={withBase("/icons/icon-192.png")} alt="" width={28} height={28} className="rounded-lg" />
            <span className="truncate text-sm font-semibold">{APP_NAME}</span>
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">
        <h1 className="text-2xl font-bold">{title}</h1>
        {updated && <p className="mt-1 text-xs text-muted">Cập nhật: {updated}</p>}
        <div className="doc mt-5 space-y-5 text-sm leading-relaxed">{children}</div>
      </main>
    </div>
  );
}

export function DocSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 text-base font-semibold">{title}</h2>
      <div className="space-y-2 text-muted [&_b]:text-text [&_li]:ml-5 [&_ol]:list-decimal [&_ul]:list-disc">{children}</div>
    </section>
  );
}
