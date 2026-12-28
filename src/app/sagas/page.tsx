"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { Check, Layers, Loader2, Plus, Search } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { groupSagas, type Saga } from "@/lib/series";
import { nextIndex, refuseGuess, useNextTomes, type NextTome } from "@/lib/sagaCheck";
import { STATUSES, statusLabel, type Book, type BookCandidate, type SagaHit, type Status } from "@/lib/types";
import { addTomes, MAX_TOMES, placeholderTitle, tomeRows, type TomeRow, type TomesProgress } from "@/lib/addTomes";
import { searchSaga } from "@/lib/lookup";
import { BookCover } from "@/components/BookCover";
import { SameBookPrompt } from "@/components/SameBookPrompt";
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
  const { addOrAttach, reportError } = useLibrary();
  const [added, setAdded] = useState<"added" | "attached" | false>(false);
  const [doubt, setDoubt] = useState<{ candidate: BookCandidate; existing: Book } | null>(null);
  const [refused, setRefused] = useState<NextTome | null>(null);
  const [manual, setManual] = useState(false);
  const index = nextIndex(saga);
  const next = refused ?? found;

  /** Range le tome dans la saga même si son titre ne la nomme pas (« L'étendard sanglant est levé »).
   *  S'il est déjà dans la bibliothèque, c'est cette fiche qui est rattachée à la saga (son statut ne change pas) :
   *  jamais de seconde fiche. En cas de doute, on demande « C'est ce livre ? ». */
  async function addTome(book: BookCandidate, decision?: Book | "new") {
    try {
      const placed = await addOrAttach(
        { ...book, author: book.author || saga.author, status: "wishlist", owned: false, series: saga.name, seriesIndex: index },
        decision,
      );
      if (placed.kind === "doubt") return setDoubt({ candidate: book, existing: placed.book });
      setDoubt(null);
      setAdded(placed.kind);
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Ajout impossible pour l'instant.");
    }
  }

  if (doubt) {
    return (
      <SameBookPrompt
        existing={doubt.existing}
        onSame={() => addTome(doubt.candidate, doubt.existing)}
        onOther={() => addTome(doubt.candidate, "new")}
      />
    );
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
        <Check size={15} />{" "}
        {added === "attached" ? `Tome ${index} rangé dans la saga : il était déjà dans ta bibliothèque.` : `Tome ${index} ajouté à ta wishlist, dans la saga.`}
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
        {manual && <ManualTome saga={saga} index={index} onAdd={(b) => addTome(b)} />}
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
  const { books, addOrAttach, reportError } = useLibrary();
  const [open, setOpen] = useState(false);
  /** Résultats des catalogues ; null pendant la recherche. */
  const [hits, setHits] = useState<SagaHit[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [upTo, setUpTo] = useState<number | undefined>(undefined);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [decisions, setDecisions] = useState<Record<number, "same" | "other">>({});
  const [status, setStatus] = useState<Status>("wishlist");
  const [from, setFrom] = useState("1");
  const [to, setTo] = useState("");
  const [progress, setProgress] = useState<TomesProgress | null>(null);
  const [result, setResult] = useState<{ added: number; attached: number; placeholders: number; skipped: number; stopped: boolean } | null>(null);
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const rows = useMemo(() => (hits ? tomeRows(hits, saga, books, upTo) : []), [hits, saga, books, upTo]);
  const selectable = (r: TomeRow, d = decisions) => !r.inSaga && (!r.doubt || !!d[r.n]);
  const chosen = rows.filter((r) => checked.has(r.n) && selectable(r));
  const allOn = rows.some((r) => selectable(r)) && rows.filter((r) => selectable(r)).every((r) => checked.has(r.n));
  const long = rows.length > 20;

  async function start() {
    setOpen(true);
    setHits(null);
    setUnavailable(false);
    let found: SagaHit[] = [];
    try {
      found = await searchSaga(saga.name, saga.author, nextIndex(saga));
    } catch {
      setUnavailable(true);
    }
    const list = tomeRows(found, saga, books);
    setHits(found);
    setUpTo(undefined);
    setDecisions({});
    // Par défaut : tout ce qui manque, sauf les doutes (on demande d'abord) ; pour une longue série, les 20 suivants.
    const missing = list.filter((r) => selectable(r, {}));
    setChecked(new Set((missing.length > 20 ? missing.slice(0, 20) : missing).map((r) => r.n)));
    setFrom(String(missing[0]?.n ?? 1));
    setTo(String(list.at(-1)?.n ?? nextIndex(saga)));
  }

  function toggle(n: number) {
    setChecked((c) => {
      const next = new Set(c);
      if (next.has(n)) next.delete(n);
      else next.add(n);
      return next;
    });
  }

  function selectRange() {
    const lo = Math.max(1, Math.min(Number(from) || 1, Number(to) || 1));
    const hi = Math.min(MAX_TOMES, Math.max(Number(from) || 1, Number(to) || 1));
    const extended = hits ? tomeRows(hits, saga, books, Math.max(hi, upTo ?? 0)) : [];
    if (hi > (rows.at(-1)?.n ?? 0)) setUpTo(hi);
    setChecked(new Set(extended.filter((r) => r.n >= lo && r.n <= hi && selectable(r)).map((r) => r.n)));
  }

  async function save() {
    const list = chosen;
    if (!list.length) return;
    const ctrl = new AbortController();
    abort.current = ctrl;
    setRunning(true);
    const tally = { added: 0, attached: 0, placeholders: 0, skipped: 0, stopped: false };
    const total = list.length;
    const put = async (b: BookCandidate, n: number, decision?: Book | "new") => {
      const placed = await addOrAttach({ ...b, author: b.author || saga.author, series: saga.name, seriesIndex: n, status, owned: status !== "wishlist" }, decision);
      tally[placed.kind === "added" ? "added" : placed.kind === "attached" ? "attached" : "skipped"]++;
    };
    const withHit = list.filter((r) => r.hit);
    const without = list.filter((r) => !r.hit);
    setProgress({ total, done: 0, current: list[0].n, found: 0, placeholders: 0, searchStopped: false });
    try {
      let done = 0;
      for (const r of withHit) {
        if (ctrl.signal.aborted) break;
        setProgress((p) => p && { ...p, current: r.n });
        const { volume: _v, seriesName: _s, ...b } = r.hit!; // eslint-disable-line @typescript-eslint/no-unused-vars
        // déjà dans la bibliothèque : on range cette fiche-là ; doute tranché par le lecteur
        const decision = r.mine ? r.mine : r.doubt ? (decisions[r.n] === "same" ? r.doubt : "new") : undefined;
        await put(b, r.n, decision);
        done++;
        setProgress((p) => p && { ...p, done, found: done });
      }
      if (without.length && !ctrl.signal.aborted) {
        // Pas trouvés d'un coup : chaque tome est cherché à part ; sinon « {Saga} — Tome N », à compléter.
        const p = await addTomes({
          saga,
          indices: without.map((r) => r.n),
          books: saga.tomes.map((t) => t.book),
          signal: ctrl.signal,
          search: (n) => searchSaga(saga.name, saga.author, n),
          save: (b, n) => put(b, n),
          onProgress: (q) => setProgress({ ...q, total, done: done + q.done, found: done + q.found }),
        });
        tally.placeholders = p.placeholders;
        tally.stopped = p.searchStopped;
      }
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Ajout impossible pour l'instant.");
    } finally {
      setRunning(false);
      abort.current = null;
      setProgress(null);
      setResult(tally);
    }
  }

  function close() {
    setOpen(false);
    setResult(null);
    setHits(null);
  }

  if (!open)
    return (
      <button onClick={start} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
        <Layers size={15} /> Ajouter les tomes…
      </button>
    );

  if (result) {
    const parts = [
      Math.max(0, result.added - result.placeholders) > 0 && `${result.added - result.placeholders} ajouté${result.added - result.placeholders > 1 ? "s" : ""} (${statusLabel(status)})`,
      result.attached > 0 && `${result.attached} déjà dans ta bibliothèque, rangé${result.attached > 1 ? "s" : ""} dans la saga`,
      result.placeholders > 0 && `${result.placeholders} à compléter (couverture grise)`,
      result.skipped > 0 && `${result.skipped} non ajouté${result.skipped > 1 ? "s" : ""} : peut-être déjà dans ta bibliothèque, à vérifier`,
    ].filter(Boolean);
    return (
      <div className="space-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/20" aria-live="polite">
        <p className="flex items-start gap-1.5 text-sm text-brass-light">
          <Check size={15} className="mt-0.5 shrink-0" />
          <span>{parts.length ? `${parts.join(" ; ")}.` : "Aucun tome ajouté."}</span>
        </p>
        {result.stopped && (
          <p className="text-xs italic text-parchment-mute">Trop de recherches d&apos;un coup : les derniers tomes ont été créés sans les catalogues.</p>
        )}
        <button onClick={close} className="btn-ghost px-3 py-1.5 text-sm">
          Fermer
        </button>
      </div>
    );
  }

  if (progress)
    return (
      <div className="space-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/20" aria-live="polite">
        <div className="h-1.5 overflow-hidden rounded-full bg-black/40" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done}>
          <div className="h-full bg-brass transition-[width]" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }} />
        </div>
        <p className="flex items-center gap-1.5 text-sm text-parchment-dim">
          <Loader2 size={15} className="animate-spin text-brass" />
          Tome {progress.current ?? "…"} ({Math.min(progress.done + 1, progress.total)} sur {progress.total})…
        </p>
        <button onClick={() => abort.current?.abort()} disabled={!running} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute">
          Arrêter
        </button>
      </div>
    );

  if (!hits)
    return (
      <p className="flex items-center gap-1.5 rounded-lg bg-black/20 p-3 text-sm text-parchment-dim ring-1 ring-brass/20" aria-live="polite">
        <Loader2 size={15} className="animate-spin text-brass" /> Recherche des tomes de « {saga.name} » dans les catalogues…
      </p>
    );

  return (
    <form
      className="space-y-3 rounded-lg bg-black/20 p-3 ring-1 ring-brass/20"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="smallcaps text-xs text-brass">Ajouter les tomes</p>
        <button
          type="button"
          onClick={() => setChecked(allOn ? new Set() : new Set(rows.filter((r) => selectable(r)).map((r) => r.n)))}
          className="text-sm text-brass underline-offset-2 hover:underline"
        >
          {allOn ? "Tout désélectionner" : "Tout sélectionner"}
        </button>
      </div>
      {unavailable && <p className="text-xs italic text-parchment-mute">Catalogues indisponibles pour l&apos;instant : chaque tome sera cherché à l&apos;ajout.</p>}

      <ul className="max-h-96 space-y-1 overflow-y-auto pr-1" aria-label={`Tomes de ${saga.name}`}>
        {rows.map((r) => {
          const label = r.numbers.length > 1 ? `Tomes ${r.numbers.join(" & ")}` : `Tome ${r.n}`;
          const shown = r.inSaga ? r.mine! : r.hit ?? { title: placeholderTitle(saga.name, r.n), author: saga.author, coverUrl: null };
          const can = selectable(r);
          return (
            <li key={r.n} className={`rounded-md px-1.5 py-1 ${r.inSaga ? "opacity-60" : ""}`}>
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={r.inSaga || (can && checked.has(r.n))}
                  disabled={!can}
                  onChange={() => toggle(r.n)}
                  className="size-4 shrink-0 accent-[var(--color-brass)]"
                />
                <BookCover book={shown} className="w-9 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-brass">{label}</span>
                  <span className="block truncate text-sm text-parchment">{r.hit || r.inSaga ? shown.title : "Pas trouvé dans les catalogues"}</span>
                  <span className="block text-xs text-parchment-mute">
                    {r.inSaga
                      ? `Dans ta bibliothèque · ${statusLabel(r.mine!.status)}`
                      : r.mine
                        ? `Déjà dans ta bibliothèque (${statusLabel(r.mine.status)}) : sera rangé dans la saga`
                        : r.hit
                          ? [r.hit.publishedYear, r.hit.publisher].filter(Boolean).join(" · ")
                          : "Sera cherché à l'ajout, sinon créé à compléter"}
                  </span>
                </span>
              </label>
              {r.doubt && !r.inSaga && (
                <div className="ml-7 mt-1 flex flex-wrap items-center gap-2 text-xs text-parchment-dim">
                  <span>C&apos;est « {r.doubt.title} », déjà dans ta bibliothèque ?</span>
                  {(["same", "other"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setDecisions((x) => ({ ...x, [r.n]: d }));
                        setChecked((c) => new Set(c).add(r.n));
                      }}
                      className={`rounded-full px-2 py-0.5 ring-1 ${decisions[r.n] === d ? "bg-brass/20 text-brass-light ring-brass/50" : "ring-brass/20"}`}
                    >
                      {d === "same" ? "Oui, c'est lui" : "Non, un autre"}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-2 text-sm text-parchment-dim">
        <span>{long ? "Ou une plage :" : "Plage :"}</span>
        <label className="flex items-center gap-1.5 whitespace-nowrap">
          du tome
          <input type="number" inputMode="numeric" min={1} max={MAX_TOMES} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Premier tome" className="field w-16 py-1 text-sm" />
        </label>
        <label className="flex items-center gap-1.5 whitespace-nowrap">
          au tome
          <input type="number" inputMode="numeric" min={1} max={MAX_TOMES} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Dernier tome" className="field w-16 py-1 text-sm" />
        </label>
        <button type="button" onClick={selectRange} className="btn-ghost px-2.5 py-1 text-sm">
          Cocher
        </button>
      </div>

      <label className="flex flex-wrap items-center gap-2 text-sm text-parchment-dim">
        Statut des tomes ajoutés
        <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className="field w-auto py-1.5 text-sm">
          {STATUSES.filter((s) => BULK_STATUSES.includes(s.id)).map((s) => (
            <option key={s.id} value={s.id}>{s.label}</option>
          ))}
        </select>
      </label>
      <p className="text-xs text-parchment-mute">
        Un tome déjà dans ta bibliothèque garde son statut : il est seulement rangé dans la saga. {MAX_TOMES} tomes au plus par ajout.
      </p>
      <div className="flex flex-wrap gap-2">
        <button disabled={!chosen.length} className="btn-brass px-4 py-1.5 text-sm disabled:opacity-40">
          {chosen.length ? `Ajouter ${chosen.length > 1 ? `${chosen.length} tomes` : "le tome"}` : "Coche des tomes"}
        </button>
        <button type="button" onClick={close} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute">
          Annuler
        </button>
      </div>
    </form>
  );
}
