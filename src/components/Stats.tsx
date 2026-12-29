"use client";

import { useMemo } from "react";
import type { Book } from "@/lib/types";
import { readEntries, readsInYear, type Reading } from "@/lib/readings";

/** « Lus en 2026 » compte les lectures de l'année, relectures comprises. */
export function Stats({ books, readings = [] }: { books: Book[]; readings?: Reading[] }) {
  const s = useMemo(() => {
    const year = new Date().getFullYear();
    const read = books.filter((b) => b.status === "lu");
    const rated = read.filter((b) => b.rating);
    return {
      year,
      readThisYear: readsInYear(readEntries(books, readings), year).length,
      read: read.length,
      avg: rated.length ? rated.reduce((acc, b) => acc + (b.rating ?? 0), 0) / rated.length : null,
      owned: books.filter((b) => b.owned).length,
    };
  }, [books, readings]);
  return (
    <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Livres lus" value={s.read} />
      <Stat label={`Lus en ${s.year}`} value={s.readThisYear} />
      <Stat label="Note moyenne" value={s.avg ? s.avg.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " ★" : "—"} />
      <Stat label="Possédés" value={s.owned} />
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="panel p-4 text-center">
      <p className="gilt text-3xl">{value}</p>
      <p className="smallcaps mt-1 text-xs text-parchment-mute">{label}</p>
    </div>
  );
}
