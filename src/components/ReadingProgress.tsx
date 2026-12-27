"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";

/** Part lue, de 0 à 1, ou null si on ne la connaît pas. */
export function progressOf(book: Pick<Book, "currentPage" | "pageCount">): number | null {
  if (!book.pageCount || book.currentPage == null) return null;
  return Math.min(1, Math.max(0, book.currentPage / book.pageCount));
}

/** Fine barre dorée, comme un signet. */
export function ProgressBar({ value, className = "" }: { value: number; className?: string }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-label="Progression de la lecture"
      className={`h-1.5 overflow-hidden rounded-full bg-black/40 ring-1 ring-brass/20 ${className}`}
    >
      <div className="h-full rounded-full bg-gradient-to-r from-brass to-brass-light transition-[width] duration-500" style={{ width: `${value * 100}%` }} />
    </div>
  );
}

/** Où j'en suis : page atteinte, nombre de pages si inconnu, et « Terminé » à la dernière page. */
export function ProgressEditor({ book, compact = false }: { book: Book; compact?: boolean }) {
  const { update, setStatus } = useLibrary();
  const [page, setPage] = useState(book.currentPage?.toString() ?? "");
  const [total, setTotal] = useState(book.pageCount?.toString() ?? "");
  const p = progressOf(book);
  const atEnd = book.pageCount != null && book.currentPage != null && book.currentPage >= book.pageCount;

  function savePage(v: string) {
    const n = v.trim() === "" ? null : Math.max(0, Math.min(100000, Math.round(Number(v))));
    if (n !== null && Number.isNaN(n)) return setPage(book.currentPage?.toString() ?? "");
    const capped = n !== null && book.pageCount ? Math.min(n, book.pageCount) : n;
    setPage(capped?.toString() ?? "");
    if (capped !== book.currentPage) update(book.id, { currentPage: capped });
  }
  function saveTotal(v: string) {
    const n = Math.round(Number(v));
    if (!v.trim() || !(n > 0) || n > 100000) return setTotal(book.pageCount?.toString() ?? "");
    if (n !== book.pageCount) update(book.id, { pageCount: n });
  }

  return (
    <div id="progression" className="space-y-2 scroll-mt-24">
      <div className="flex flex-wrap items-center gap-2 text-parchment-dim">
        <label className="flex items-center gap-2">
          {compact ? "Page" : "J'en suis à la page"}
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={book.pageCount ?? undefined}
            value={page}
            onChange={(e) => setPage(e.target.value)}
            onBlur={(e) => savePage(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            className="field !w-20 !py-1.5 text-center"
          />
        </label>
        {book.pageCount ? (
          <span>sur {book.pageCount}</span>
        ) : (
          <label className="flex items-center gap-2">
            sur
            <input
              type="number"
              inputMode="numeric"
              min={1}
              placeholder="?"
              value={total}
              onChange={(e) => setTotal(e.target.value)}
              onBlur={(e) => saveTotal(e.target.value)}
              aria-label="Nombre de pages du livre"
              className="field !w-20 !py-1.5 text-center"
            />
          </label>
        )}
        {p != null && <span className="ml-auto font-semibold text-brass-light">{Math.round(p * 100)} %</span>}
      </div>
      {p != null && <ProgressBar value={p} />}
      {atEnd && book.status === "en_cours" && (
        <button onClick={() => setStatus(book, "lu")} className="btn-brass flex items-center gap-2 px-4 py-2 text-sm">
          <Check size={16} /> Dernière page : je l&apos;ai terminé
        </button>
      )}
    </div>
  );
}
