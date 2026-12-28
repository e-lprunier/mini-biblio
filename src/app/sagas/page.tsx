"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { groupSagas, type Saga } from "@/lib/series";
import { nextIndex, refuseGuess, useNextTomes, type NextTome } from "@/lib/sagaCheck";
import { statusLabel, type BookCandidate } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { Loading } from "@/components/ClassicLibrary";
import { EmptyState } from "@/components/EmptyState";

const fmtIndex = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString("fr-FR"));

export default function SagasPage() {
  const { ready, books } = useLibrary();
  const sagas = useMemo(() => groupSagas(books), [books]);
  const next = useNextTomes(sagas, books);

  if (!ready) return <Loading />;

  return (
    <div className="rise mx-auto max-w-3xl space-y-8 py-4">
      <header className="space-y-2">
        <h1 className="gilt text-4xl">Mes sagas</h1>
        <p className="italic text-parchment-mute">
          Les séries reconnues dans tes titres. Pour celles que tu suis, le libraire cherche le tome suivant une fois par semaine ;
          il cherche par auteur et nom de saga, et te demande confirmation quand un catalogue ne donne pas le numéro du tome.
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

function NextBlock({ saga, next: found }: { saga: Saga; next: NextTome | "recherche" | undefined }) {
  const { add, update, reportError } = useLibrary();
  const [added, setAdded] = useState(false);
  const [refused, setRefused] = useState<NextTome | null>(null);
  const [manual, setManual] = useState(false);
  const index = nextIndex(saga);
  const next = refused ?? found;

  /** Ajoute le tome à la wishlist, rangé dans la saga même si son titre ne la nomme pas (« L'étendard sanglant est levé »). */
  async function addTome(book: BookCandidate) {
    try {
      const b = await add({ ...book, author: book.author || saga.author, status: "wishlist", owned: false });
      await update(b.id, { series: saga.name, seriesIndex: index });
      setAdded(true);
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Ajout impossible pour l'instant.");
    }
  }

  if (!saga.ongoing) {
    return saga.tomes.some((t) => t.book.status === "abandonne") ? (
      <p className="text-sm italic text-parchment-mute">Saga mise de côté : pas de recherche du tome suivant.</p>
    ) : null;
  }
  if (next === "recherche") return <div className="skeleton h-12 rounded" aria-label={`Recherche du tome ${index}…`} />;
  if (added) {
    return (
      <p className="flex items-center gap-1.5 text-sm text-brass-light">
        <Check size={15} /> Tome {index} ajouté à ta wishlist, dans la saga.
      </p>
    );
  }

  if (!next?.book) {
    const surname = saga.author.split(/[,;]/)[0].trim().split(" ").pop() ?? "";
    return (
      <div className="space-y-2">
        <p className="text-sm italic text-parchment-mute">
          {next ? "Tome suivant non trouvé automatiquement." : `Le tome ${index} sera cherché lors de ta prochaine visite.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/ajouter?mode=search&q=${encodeURIComponent(`${saga.name} ${surname}`.trim())}`}
            className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm"
          >
            <Search size={15} /> Le chercher
          </Link>
          {!manual && (
            <button onClick={() => setManual(true)} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
              <Plus size={15} /> L&apos;ajouter à la main
            </button>
          )}
        </div>
        {manual && <ManualTome saga={saga} index={index} onAdd={addTome} />}
      </div>
    );
  }

  const book = next.book;
  const upcoming = (book.publishedYear ?? 0) > new Date().getFullYear();
  if (next.sure === false) {
    return (
      <div className="space-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/20">
        <p className="smallcaps text-xs text-brass">Est-ce la suite ?</p>
        <div className="flex items-center gap-3">
          <BookCover book={book} className="w-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="leading-tight text-parchment line-clamp-2">{book.title}</p>
            <p className="text-xs text-parchment-mute">
              {saga.author}
              {book.publishedYear ? ` · ${book.publishedYear}` : ""} · paru depuis le tome {fmtIndex(saga.last)}, sans numéro de tome
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => addTome(book)} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
            <Check size={15} /> Oui, tome {index} à ma wishlist
          </button>
          <button onClick={() => setRefused(refuseGuess(saga, book.title))} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute">
            Non
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-lg bg-black/20 p-3 ring-1 ring-brass/30">
      <BookCover book={book} className="w-12 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="smallcaps text-xs text-brass">{upcoming ? `Tome ${index} à paraître` : `Tome ${index} disponible`}</p>
        <p className="leading-tight text-parchment line-clamp-2">{book.title}</p>
        {book.publishedYear && <p className="text-xs text-parchment-mute">{book.publishedYear}</p>}
      </div>
      <button onClick={() => addTome(book)} className="btn-ghost flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-sm">
        <Plus size={15} /> Wishlist
      </button>
    </div>
  );
}

/** Tome que les catalogues ne connaissent pas : son titre suffit, l'auteur et la saga sont repris. */
function ManualTome({ saga, index, onAdd }: { saga: Saga; index: number; onAdd: (b: BookCandidate) => Promise<void> }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!title.trim() || busy) return;
        setBusy(true);
        await onAdd({ isbn: null, title: title.trim(), author: saga.author, categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null, pageCount: null });
        setBusy(false);
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={`Titre du tome ${index}`}
        aria-label={`Titre du tome ${index} de ${saga.name}`}
        className="field min-w-0 flex-1 py-1.5 text-sm"
        maxLength={300}
      />
      <button disabled={!title.trim() || busy} className="btn-brass shrink-0 px-3 py-1.5 text-sm disabled:opacity-40">
        Ajouter
      </button>
    </form>
  );
}
