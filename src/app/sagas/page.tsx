"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Check, Layers, Loader2, Plus, Search } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { groupSagas, type Saga } from "@/lib/series";
import { nextIndex, refuseGuess, useNextTomes, type NextTome } from "@/lib/sagaCheck";
import { STATUSES, statusLabel, type BookCandidate, type Status } from "@/lib/types";
import { addTomes, MAX_TOMES, tomesToAdd, type TomesProgress } from "@/lib/addTomes";
import { searchSaga } from "@/lib/lookup";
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

      <AddTomes saga={saga} />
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

const BULK_STATUSES: Status[] = ["wishlist", "pile", "lu", "collection"];

/** « Ajouter les tomes… » : une plage de tomes, un statut commun ; chaque tome est cherché dans les catalogues,
 *  ceux qu'on ne trouve pas sont créés « {Saga} — Tome N » (couverture grisée), ceux déjà là sont sautés. */
function AddTomes({ saga }: { saga: Saga }) {
  const { books, add, update, reportError } = useLibrary();
  const have = saga.tomes.map((t) => t.index);
  const firstMissing = (() => {
    for (let n = 1; ; n++) if (!have.some((h) => Math.floor(h) === n)) return n;
  })();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(String(firstMissing));
  const [to, setTo] = useState(String(Math.max(firstMissing, Math.floor(saga.last) + 1)));
  const [status, setStatus] = useState<Status>("wishlist");
  const [progress, setProgress] = useState<TomesProgress | null>(null);
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const plan = tomesToAdd(Number(from) || 1, Number(to) || 1, have);

  async function run() {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setRunning(true);
    setProgress({ total: plan.indices.length, done: 0, current: plan.indices[0] ?? null, found: 0, placeholders: 0, searchStopped: false });
    try {
      await addTomes({
        saga,
        indices: plan.indices,
        books,
        signal: ctrl.signal,
        search: (n) => searchSaga(saga.name, saga.author, n),
        save: async (book, n) => {
          const b = await add({ ...book, status, owned: status !== "wishlist" });
          await update(b.id, { series: saga.name, seriesIndex: n });
        },
        onProgress: setProgress,
      });
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Ajout impossible pour l'instant.");
    } finally {
      setRunning(false);
      abort.current = null;
    }
  }

  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
        <Layers size={15} /> Ajouter les tomes…
      </button>
    );

  if (progress) {
    const finished = !running;
    return (
      <div className="space-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/20" aria-live="polite">
        <div className="h-1.5 overflow-hidden rounded-full bg-black/40" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
          <div className="h-full bg-brass transition-[width]" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} />
        </div>
        {finished ? (
          <p className="flex items-start gap-1.5 text-sm text-brass-light">
            <Check size={15} className="mt-0.5 shrink-0" />
            <span>
              {progress.done} tome{progress.done > 1 ? "s" : ""} ajouté{progress.done > 1 ? "s" : ""} ({statusLabel(status)})
              {progress.found ? ` : ${progress.found} trouvé${progress.found > 1 ? "s" : ""} dans les catalogues` : ""}
              {progress.placeholders
                ? `${progress.found ? "," : " :"} ${progress.placeholders} à compléter (couverture grise)`
                : ""}
              .{progress.done < progress.total ? ` ${progress.total - progress.done} non ajouté${progress.total - progress.done > 1 ? "s" : ""}.` : ""}
            </span>
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-sm text-parchment-dim">
            <Loader2 size={15} className="animate-spin text-brass" />
            Tome {progress.current ?? "…"} ({progress.done + 1} sur {progress.total}) : recherche dans les catalogues…
          </p>
        )}
        {progress.searchStopped && (
          <p className="text-xs italic text-parchment-mute">Trop de recherches d&apos;un coup : les derniers tomes ont été créés sans les catalogues.</p>
        )}
        {finished ? (
          <button
            onClick={() => {
              setProgress(null);
              setOpen(false);
            }}
            className="btn-ghost px-3 py-1.5 text-sm"
          >
            Fermer
          </button>
        ) : (
          <button onClick={() => abort.current?.abort()} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute">
            Arrêter
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      className="space-y-3 rounded-lg bg-black/20 p-3 ring-1 ring-brass/20"
      onSubmit={(e) => {
        e.preventDefault();
        if (plan.indices.length) run();
      }}
    >
      <p className="smallcaps text-xs text-brass">Ajouter les tomes</p>
      <div className="flex flex-wrap items-center gap-2 text-sm text-parchment-dim">
        <label className="flex items-center gap-2 whitespace-nowrap">
          Du tome
          <input type="number" inputMode="numeric" min={1} max={999} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Premier tome" className="field w-16 py-1.5 text-sm" />
        </label>
        <label className="flex items-center gap-2 whitespace-nowrap">
          au tome
          <input type="number" inputMode="numeric" min={1} max={999} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Dernier tome" className="field w-16 py-1.5 text-sm" />
        </label>
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm text-parchment-dim">
        Statut
        <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className="field w-auto py-1.5 text-sm">
          {STATUSES.filter((s) => BULK_STATUSES.includes(s.id)).map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </label>
      <p className="text-xs text-parchment-mute">
        {plan.indices.length
          ? `${plan.indices.length} tome${plan.indices.length > 1 ? "s" : ""} à ajouter`
          : "Aucun tome à ajouter"}
        {plan.present.length ? ` · déjà là : ${plan.present.join(", ")}` : ""}
        {plan.capped ? ` · ${MAX_TOMES} au plus par ajout` : ""}. Chaque tome est cherché dans les catalogues ; sinon il est créé
        « {saga.name} — Tome N », à compléter.
      </p>
      <div className="flex flex-wrap gap-2">
        <button disabled={!plan.indices.length} className="btn-brass px-4 py-1.5 text-sm disabled:opacity-40">
          Ajouter {plan.indices.length > 1 ? `${plan.indices.length} tomes` : plan.indices.length ? "le tome" : ""}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute">
          Annuler
        </button>
      </div>
    </form>
  );
}
