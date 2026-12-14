"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { LayoutGrid, LibraryBig, ScanBarcode, Search } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { STATUSES, type Status } from "@/lib/types";
import { normalize } from "@/lib/normalize";
import { Shelf } from "@/components/Shelf";
import { BookCover } from "@/components/BookCover";
import { Stars } from "@/components/Stars";

type Tab = Status | "tout";

export default function LibraryPage() {
  const { books, ready, error } = useLibrary();
  const [tab, setTab] = useState<Tab>("tout");
  const [view, setView] = useState<"etagere" | "grille">("etagere");
  const [q, setQ] = useState("");

  const counts = useMemo(() => {
    const c: Record<string, number> = { tout: books.length };
    for (const b of books) c[b.status] = (c[b.status] ?? 0) + 1;
    return c;
  }, [books]);

  const shown = useMemo(() => {
    const nq = normalize(q);
    return books
      .filter((b) => tab === "tout" || b.status === tab)
      .filter((b) => !nq || normalize(`${b.title} ${b.author}`).includes(nq));
  }, [books, tab, q]);

  const reading = books.filter((b) => b.status === "en_cours");

  if (!ready) return <Loading />;

  if (books.length === 0) return <Empty />;

  return (
    <div className="rise space-y-6">
      {error && <p className="panel border-leather p-3 text-sm text-leather-light">{error}</p>}

      {reading.length > 0 && tab === "tout" && !q && (
        <section>
          <h2 className="smallcaps mb-3 text-brass">Sur la table de lecture</h2>
          <div className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-2">
            {reading.map((b) => (
              <Link key={b.id} href={`/livre/${b.id}`} className="panel flex w-[300px] shrink-0 gap-4 p-3 hover:border-brass/50">
                <BookCover book={b} className="w-20 shrink-0" />
                <div className="min-w-0 py-1">
                  <p className="font-display text-xl leading-tight text-parchment line-clamp-2">{b.title}</p>
                  <p className="mt-1 text-sm italic text-parchment-mute line-clamp-1">{b.author}</p>
                  {b.startedAt && (
                    <p className="mt-3 text-xs text-parchment-mute">
                      Commencé le {new Date(b.startedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
          {([{ id: "tout", short: "Tout" }, ...STATUSES] as { id: Tab; short: string }[]).map((s) => (
            <button
              key={s.id}
              onClick={() => setTab(s.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-[0.95rem] transition-colors ${
                tab === s.id ? "bg-brass/15 text-brass-light ring-1 ring-brass/50" : "text-parchment-mute hover:text-parchment-dim"
              }`}
            >
              {s.short}
              <span className="ml-1.5 text-xs opacity-60">{counts[s.id] ?? 0}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label className="relative flex-1">
            <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-parchment-mute" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher dans ma bibliothèque" className="field !pl-9 !py-2" />
          </label>
          <div className="flex rounded-full border border-brass/25 p-0.5">
            {(["etagere", "grille"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-label={v === "etagere" ? "Vue étagère" : "Vue grille"}
                className={`rounded-full p-2 ${view === v ? "bg-brass/20 text-brass-light" : "text-parchment-mute"}`}
              >
                {v === "etagere" ? <LibraryBig size={18} /> : <LayoutGrid size={18} />}
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <p className="py-16 text-center italic text-parchment-mute">Aucun livre ici pour l&apos;instant.</p>
        ) : view === "etagere" ? (
          <Shelf books={shown} />
        ) : (
          <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5">
            {shown.map((b) => (
              <Link key={b.id} href={`/livre/${b.id}`} className="group">
                <BookCover book={b} className="transition-transform group-hover:-translate-y-1" />
                <p className="mt-2 text-[0.9rem] leading-tight text-parchment line-clamp-2">{b.title}</p>
                {b.rating ? <Stars value={b.rating} size={12} /> : <p className="text-xs italic text-parchment-mute line-clamp-1">{b.author}</p>}
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Loading() {
  return <p className="py-24 text-center italic text-parchment-mute">On allume la lampe…</p>;
}

function Empty() {
  return (
    <div className="rise mx-auto max-w-md py-16 text-center">
      <p className="gilt text-4xl">Les rayonnages sont vides</p>
      <p className="fleuron my-5 text-lg">❦</p>
      <p className="text-parchment-dim">Scanne le code-barres d&apos;un livre ou cherche-le par son titre pour commencer ta bibliothèque.</p>
      <div className="mt-8 flex flex-col items-center gap-3">
        <Link href="/ajouter" className="btn-brass flex items-center gap-2 px-6 py-3"><ScanBarcode size={20} /> Ajouter un livre</Link>
        <Link href="/profil#import" className="text-sm text-brass underline-offset-4 hover:underline">Importer mon ancienne bibliothèque</Link>
      </div>
    </div>
  );
}
