"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { groupSagas, type Saga } from "@/lib/series";
import { nextIndex, useNextTomes, type NextTome } from "@/lib/sagaCheck";
import { statusLabel } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { Loading } from "@/components/ClassicLibrary";
import { EmptyState } from "@/components/EmptyState";

const fmtIndex = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString("fr-FR"));

export default function SagasPage() {
  const { ready, books } = useLibrary();
  const sagas = useMemo(() => groupSagas(books), [books]);
  const next = useNextTomes(sagas);

  if (!ready) return <Loading />;

  return (
    <div className="rise mx-auto max-w-3xl space-y-8 py-4">
      <header className="space-y-2">
        <h1 className="gilt text-4xl">Mes sagas</h1>
        <p className="italic text-parchment-mute">
          Les séries reconnues dans tes titres. Pour celles que tu suis, le libraire cherche le tome suivant une fois par semaine ;
          il ne l&apos;annonce que si un catalogue le nomme clairement, alors pense aussi à chercher toi-même.
        </p>
      </header>

      {sagas.length === 0 ? (
        <EmptyState art="shelf" title="Aucune saga pour l'instant" className="panel px-6 py-8">
          <p className="max-w-sm text-parchment-dim">
            Les tomes sont reconnus dans les titres (« Dune - Tome 2 »). Pour un autre livre, indique sa saga depuis sa fiche.
          </p>
        </EmptyState>
      ) : (
        sagas.map((s) => <SagaCard key={s.key} saga={s} next={next[s.key]} />)
      )}
    </div>
  );
}

function SagaCard({ saga, next }: { saga: Saga; next: NextTome | "recherche" | undefined }) {
  const read = saga.tomes.filter((t) => t.book.status === "lu").length;
  const have = new Set(saga.tomes.map((t) => Math.floor(t.index)));
  const gaps = Array.from({ length: Math.floor(saga.last) }, (_, i) => i + 1).filter((i) => !have.has(i) && saga.tomes.some((t) => t.index > i));

  return (
    <section id={saga.key.replace(/ /g, "-")} className="panel space-y-4 p-4" aria-label={saga.name}>
      <div>
        <h2 className="font-display text-2xl text-parchment">{saga.name}</h2>
        <p className="text-sm italic text-parchment-mute">
          {saga.author && `${saga.author} · `}
          {saga.tomes.length} tome{saga.tomes.length > 1 ? "s" : ""} chez moi{read ? ` · ${read} lu${read > 1 ? "s" : ""}` : ""}
        </p>
      </div>

      <ul className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
        {saga.tomes.map(({ book, index }) => (
          <li key={book.id} className="w-20 shrink-0">
            <Link href={`/livre/${book.id}`} className="block space-y-1">
              <BookCover book={book} className="w-20" />
              <span className="block text-center text-xs text-parchment-dim">
                <span className="font-semibold text-brass-light">T{fmtIndex(index)}</span> · {statusLabel(book.status)}
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {gaps.length > 0 && (
        <p className="text-sm text-parchment-dim">
          Il te manque {gaps.length > 1 ? "les tomes" : "le tome"} {gaps.join(", ")}.
        </p>
      )}

      <NextBlock saga={saga} next={next} />
    </section>
  );
}

function NextBlock({ saga, next }: { saga: Saga; next: NextTome | "recherche" | undefined }) {
  const { add, reportError } = useLibrary();
  const [added, setAdded] = useState(false);
  const index = nextIndex(saga);

  if (!saga.ongoing) {
    return saga.tomes.some((t) => t.book.status === "abandonne") ? (
      <p className="text-sm italic text-parchment-mute">Saga mise de côté : pas de recherche du tome suivant.</p>
    ) : null;
  }
  if (next === "recherche") return <div className="skeleton h-12 rounded" aria-label={`Recherche du tome ${index}…`} />;
  if (!next?.book) {
    const surname = saga.author.split(/[,;]/)[0].trim().split(" ").pop() ?? "";
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm italic text-parchment-mute">
          {next
            ? `Aucun catalogue n'annonce encore un « tome ${index} » sous ce nom.`
            : `Le tome ${index} sera cherché lors de ta prochaine visite.`}
        </p>
        <Link
          href={`/ajouter?mode=search&q=${encodeURIComponent(`${saga.name} ${surname}`.trim())}`}
          className="btn-ghost flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-sm"
        >
          <Search size={15} /> Le chercher moi-même
        </Link>
      </div>
    );
  }

  const upcoming = (next.book.publishedYear ?? 0) > new Date().getFullYear();
  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/20 p-3 ring-1 ring-brass/30">
      <BookCover book={next.book} className="w-12 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="smallcaps text-xs text-brass">{upcoming ? `Tome ${index} à paraître` : `Tome ${index} disponible`}</p>
        <p className="leading-tight text-parchment line-clamp-2">{next.book.title}</p>
        {next.book.publishedYear && <p className="text-xs text-parchment-mute">{next.book.publishedYear}</p>}
      </div>
      {added ? (
        <span className="flex shrink-0 items-center gap-1 text-sm text-brass-light">
          <Check size={15} /> Dans ta wishlist
        </span>
      ) : (
        <button
          onClick={async () => {
            try {
              await add({ ...next.book!, status: "wishlist", owned: false });
              setAdded(true);
            } catch (e) {
              reportError(e instanceof Error ? e.message : "Ajout impossible pour l'instant.");
            }
          }}
          className="btn-ghost flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-sm"
        >
          <Plus size={15} /> Wishlist
        </button>
      )}
    </div>
  );
}
