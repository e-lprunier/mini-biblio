"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Armchair, ScanBarcode, Search } from "lucide-react";
import { Books, ViewToggle, useView } from "@/components/Books";
import { useLibrary } from "@/lib/library";
import { STATUSES, type Status } from "@/lib/types";
import { normalize } from "@/lib/normalize";
import { ProgressBar, progressOf } from "@/components/ReadingProgress";
import { LoansList } from "@/components/LoansList";
import { SagaNews } from "@/components/SagaNews";
import { BookCover } from "@/components/BookCover";

type Tab = Status | "tout";

export function ClassicLibrary({ onRoom }: { onRoom?: () => void }) {
  const { books, ready } = useLibrary();
  const [tab, setTab] = useState<Tab>("tout");
  const [view, setView] = useView();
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
  const owned = shown.filter((b) => b.status !== "wishlist");
  const wished = shown.filter((b) => b.status === "wishlist");

  if (!ready) return <Loading />;

  if (books.length === 0) return <Empty />;

  return (
    <div className="rise space-y-6">
      {reading.length > 0 && tab === "tout" && !q && (
        <section>
          <h2 className="smallcaps mb-3 text-brass">Sur la table de lecture</h2>
          <div className="no-scrollbar -mx-4 flex gap-4 overflow-x-auto px-4 pb-2">
            {reading.map((b) => (
              <Link key={b.id} href={`/livre/${b.id}#progression`} className="panel flex w-[300px] shrink-0 gap-4 p-3 hover:border-brass/50">
                <BookCover book={b} className="w-20 shrink-0" />
                <div className="min-w-0 py-1">
                  <p className="font-display text-xl leading-tight text-parchment line-clamp-2">{b.title}</p>
                  <p className="mt-1 text-sm italic text-parchment-mute line-clamp-1">{b.author}</p>
                  {progressOf(b) != null ? (
                    <div className="mt-3 space-y-1">
                      <ProgressBar value={progressOf(b)!} />
                      <p className="text-xs text-parchment-mute">
                        Page {b.currentPage} sur {b.pageCount} · {Math.round(progressOf(b)! * 100)} %
                      </p>
                    </div>
                  ) : (
                    b.startedAt && (
                      <p className="mt-3 text-xs text-parchment-mute">
                        Commencé le {new Date(b.startedAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}
                      </p>
                    )
                  )}
                  <span className="mt-2 inline-block text-sm font-semibold text-brass-light">Reprendre →</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {tab === "tout" && !q && <SagaNews />}
      {tab === "tout" && !q && <LoansList />}

      <section className="space-y-4">
        <div className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
          {([{ id: "tout", short: "Tout" }, ...STATUSES.filter((x) => x.id !== "wishlist")] as { id: Tab; short: string }[]).map((s) => (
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
          <ViewToggle view={view} onChange={setView} />
          {onRoom && (
            <button onClick={onRoom} aria-label="Vue pièce" className="btn-ghost p-2.5">
              <Armchair size={18} />
            </button>
          )}
        </div>

        {shown.length === 0 ? (
          <p className="py-16 text-center italic text-parchment-mute">Aucun livre ici pour l&apos;instant.</p>
        ) : tab === "tout" ? (
          <>
            {owned.length > 0 && <Books books={owned} view={view} />}
            {wished.length > 0 && (
              <div className="space-y-3 pt-4">
                <h2 className="flex items-baseline gap-2">
                  <span className="gilt text-2xl">Ma wishlist</span>
                  <span className="text-sm italic text-parchment-mute">— pas encore sur mes étagères</span>
                </h2>
                <Books books={wished} view={view} variant="wishlist" />
              </div>
            )}
          </>
        ) : (
          <Books books={shown} view={view} variant={tab === "wishlist" ? "wishlist" : "library"} />
        )}
      </section>
    </div>
  );
}

/** Chargement : des dos de livres en attente plutôt qu'un écran vide. */
export function Loading() {
  return (
    <div role="status" className="mx-auto max-w-5xl space-y-6 py-6">
      <div className="skeleton mx-auto h-9 w-56 rounded" aria-hidden />
      <div className="grid grid-cols-3 gap-4 sm:grid-cols-5 lg:grid-cols-6" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="skeleton aspect-[2/3] rounded-[3px]" />
        ))}
      </div>
      <p className="text-center text-sm italic text-parchment-mute">On allume la lampe…</p>
    </div>
  );
}

export function Empty() {
  return (
    <div className="rise mx-auto max-w-md py-16 text-center">
      <p className="gilt text-4xl">Les rayonnages sont vides</p>
      <p className="fleuron my-5 text-lg">❦</p>
      <p className="text-parchment-dim">Scanne le code-barres d&apos;un livre ou cherche-le par son titre pour commencer ta bibliothèque.</p>
      <div className="mt-8 flex flex-col items-center gap-3">
        <Link href="/ajouter" className="btn-brass flex items-center gap-2 px-6 py-3"><ScanBarcode size={20} /> Ajouter un livre</Link>
        <Link href="/recommandations" className="text-sm text-brass underline-offset-4 hover:underline">Ou laisse-toi inspirer par les recommandations</Link>
      </div>
    </div>
  );
}
