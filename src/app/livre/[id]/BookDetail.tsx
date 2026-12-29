"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Sparkles, Trash2, X } from "lucide-react";
import { lookupIsbn, searchBooks } from "@/lib/lookup";
import { findSure } from "@/lib/normalize";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { BookCover } from "@/components/BookCover";
import { StatusPicker } from "@/components/StatusPicker";
import { ProgressEditor } from "@/components/ReadingProgress";
import { Quotes } from "@/components/Quotes";
import { LoanBox } from "@/components/LoanBox";
import { SeriesField } from "@/components/SeriesField";
import { Stars } from "@/components/Stars";
import { Readings } from "@/components/Readings";
import { BuyLinks } from "@/components/BuyLinks";

export function BookDetail() {
  const { id } = useParams<{ id: string }>();
  const { books, ready, update, setStatus, removeWithUndo, readingsReady } = useLibrary();
  const router = useRouter();
  const book = books.find((b) => b.id === id);
  const [fullSummary, setFullSummary] = useState(false);
  useDocumentTitle(book?.title);


  if (!ready) return null;
  if (!book)
    return (
      <div className="py-20 text-center">
        <p className="italic text-parchment-mute">Ce livre n&apos;est pas (ou plus) sur tes étagères.</p>
        <Link href="/" className="mt-4 inline-block text-brass">← Retour à la bibliothèque</Link>
      </div>
    );

  // Une date saisie reste visible (donc effaçable) même si le statut a changé depuis.
  const showStart = book.status === "en_cours" || book.status === "lu" || book.status === "abandonne" || !!book.startedAt;
  // Livre « Lu » : ses dates de fin sont dans « Mes lectures » (la première lecture est sa date de fin).
  const journal = book.status === "lu" && readingsReady;
  const showEnd = !journal && (book.status === "lu" || book.status === "abandonne" || !!book.finishedAt);

  return (
    <article className="rise mx-auto max-w-3xl space-y-7">
      {book.status === "wishlist" ? (
        <Link href="/wishlist" className="hit inline-block py-2 text-sm text-brass">← Wishlist</Link>
      ) : (
        <Link href="/" className="hit inline-block py-2 text-sm text-brass">← Biblio</Link>
      )}

      <header className="flex flex-col gap-6 sm:flex-row">
        <BookCover book={book} className="mx-auto w-44 shrink-0 sm:mx-0 sm:w-52" />
        <div className="min-w-0 text-center sm:text-left">
          <h1 className="font-display text-4xl font-semibold leading-[1.05] text-parchment sm:text-5xl">{book.title}</h1>
          <p className="mt-2 text-xl italic text-brass-light">{book.author}</p>
          <p className="mt-2 text-sm text-parchment-mute">
            {[book.publisher, book.publishedYear, book.pageCount && `${book.pageCount} pages`, book.isbn && `ISBN ${book.isbn}`]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {book.categories.length > 0 && (
            <div className="mt-3 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {book.categories.map((c) => (
                <span key={c} className="rounded-full bg-bottle/60 px-2.5 py-0.5 text-xs text-parchment-dim ring-1 ring-bottle-light/50">{c}</span>
              ))}
            </div>
          )}
          <div className="mt-4 flex justify-center sm:justify-start">
            <Stars value={book.rating} onChange={(rating) => update(book.id, { rating })} size={36} />
          </div>
        </div>
      </header>

      <section className="panel space-y-4 p-4">
        <StatusPicker value={book.status} onChange={(s) => setStatus(book, s)} />
        {book.status === "en_cours" && <ProgressEditor key={`${book.id}-${book.pageCount}`} book={book} />}
        <label className="flex items-center gap-3 text-parchment-dim">
          <input
            type="checkbox"
            checked={book.owned}
            onChange={(e) => update(book.id, { owned: e.target.checked })}
            className="h-5 w-5 accent-[#c9a45c]"
          />
          Je le possède
        </label>
        {book.owned && book.status !== "wishlist" && <LoanBox book={book} />}
        <SeriesField key={`${book.id}-${book.series}-${book.seriesIndex}`} book={book} />
        {(showStart || showEnd) && (
          <div className="grid grid-cols-2 gap-3">
            {showStart && (
              <DateField
                label="Commencé le"
                value={book.startedAt}
                max={book.finishedAt ?? undefined}
                onChange={(startedAt) => update(book.id, { startedAt })}
              />
            )}
            {showEnd && (
              <DateField
                label={book.status === "abandonne" ? "Abandonné le" : "Terminé le"}
                value={book.finishedAt}
                min={book.startedAt ?? undefined}
                onChange={(finishedAt) => update(book.id, { finishedAt })}
              />
            )}
          </div>
        )}
      </section>

      <Readings book={book} />

      {(!book.coverUrl || !book.summary || !book.isbn) && <Enrich book={book} onPatch={(p) => update(book.id, p)} />}

      {(book.status === "wishlist" || !book.owned) && (
        <section>
          <h2 className="smallcaps mb-3 text-brass">Se le procurer</h2>
          <BuyLinks book={book} />
        </section>
      )}

      {book.summary && (
        <section>
          <h2 className="smallcaps mb-2 text-brass">Résumé</h2>
          <p className={`leading-relaxed text-parchment-dim ${fullSummary ? "" : "line-clamp-5"}`}>{book.summary}</p>
          {book.summary.length > 320 && (
            <button onClick={() => setFullSummary(!fullSummary)} className="mt-1 text-sm text-brass">
              {fullSummary ? "Réduire" : "Lire la suite"}
            </button>
          )}
        </section>
      )}

      <section>
        <h2 className="smallcaps mb-2 text-brass">Mon avis</h2>
        <ReviewBox key={book.id} initial={book.review ?? ""} onSave={(review) => update(book.id, { review })} />
      </section>

      <Quotes key={book.id} book={book} />

      <p className="fleuron text-lg">❦</p>

      <div className="flex justify-center pb-4">
        {/* Pas de confirmation : le livre est retiré tout de suite et « Annuler » le remet pendant 5 secondes. */}
        <button
          onClick={() => {
            router.push(book.status === "wishlist" ? "/wishlist" : "/");
            removeWithUndo(book);
          }}
          className="hit flex items-center gap-2 text-sm text-parchment-mute hover:text-leather-light"
        >
          <Trash2 size={15} /> Retirer de la bibliothèque
        </button>
      </div>
    </article>
  );
}

/** Date modifiable et effaçable : sur iPhone, le sélecteur de date n'a pas toujours de bouton pour vider le champ. */
function DateField({ label, value, min, max, onChange }: {
  label: string;
  value: string | null;
  min?: string;
  max?: string;
  onChange: (v: string | null) => void;
}) {
  return (
    <div className="text-sm text-parchment-mute">
      <label>
        {label}
        <input
          type="date"
          value={value ?? ""}
          min={min}
          max={max}
          onChange={(e) => onChange(e.target.value || null)}
          className="field mt-1 !py-2"
        />
      </label>
      {value && (
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={`Effacer la date (${label.toLowerCase()})`}
          className="hit mt-1 flex items-center gap-1 text-xs text-parchment-mute hover:text-brass-light"
        >
          <X size={13} /> Effacer la date
        </button>
      )}
    </div>
  );
}

/** Avis enregistré tout seul : 1 s après la dernière frappe, ou en quittant le champ (et la page). */
function ReviewBox({ initial, onSave }: { initial: string; onSave: (v: string | null) => Promise<void> }) {
  const [review, setReview] = useState(initial);
  const [state, setState] = useState<"idle" | "pending" | "saving" | "saved">("idle");
  const latest = useRef({ review, initial, onSave });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    latest.current = { review, initial, onSave };
  });

  const save = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const { review: r, initial: i, onSave: s } = latest.current;
    if (r === i) return setState((st) => (st === "pending" ? "idle" : st));
    setState("saving");
    await s(r.trim() || null);
    setState("saved");
  }, []);

  // En quittant la fiche avant la fin du délai : on enregistre quand même.
  useEffect(() => () => {
    if (timer.current) void save();
  }, [save]);

  return (
    <>
      <textarea
        value={review}
        onChange={(e) => {
          setReview(e.target.value);
          setState("pending");
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(save, 1000);
        }}
        onBlur={save}
        rows={4}
        maxLength={5000}
        aria-label="Mon avis"
        aria-describedby="review-state"
        placeholder="Ce que j'en ai pensé…"
        className="field resize-y leading-relaxed"
      />
      <p id="review-state" role="status" className="mt-1 h-5 px-1 text-sm italic text-parchment-mute">
        {state === "pending" || state === "saving" ? "Enregistrement…" : state === "saved" ? "Enregistré" : ""}
      </p>
    </>
  );
}

/** Récupère les infos manquantes (couverture, résumé, ISBN…) sans toucher à ce qui est déjà rempli. */
function Enrich({ book, onPatch }: { book: Book; onPatch: (p: Partial<Book>) => void }) {
  const [state, setState] = useState<"idle" | "loading" | "none" | "done">("idle");

  async function run() {
    setState("loading");
    let found;
    try {
      found = book.isbn ? await lookupIsbn(book.isbn) : null;
      if (!found) {
        const results = await searchBooks(`${book.title} ${book.author}`, 6);
        found = results.find((r) => findSure(r, [book])) ?? null;
      }
    } catch {
      return setState("idle"); // refus de l'API : le message s'affiche en haut, on pourra réessayer
    }
    if (!found) return setState("none");
    const patch: Partial<Book> = {};
    if (!book.coverUrl && found.coverUrl) patch.coverUrl = found.coverUrl;
    if (!book.summary && found.summary) patch.summary = found.summary;
    if (!book.isbn && found.isbn) patch.isbn = found.isbn;
    if (!book.categories.length && found.categories.length) patch.categories = found.categories;
    if (!book.publisher && found.publisher) patch.publisher = found.publisher;
    if (!book.publishedYear && found.publishedYear) patch.publishedYear = found.publishedYear;
    if (!book.pageCount && found.pageCount) patch.pageCount = found.pageCount;
    if (found.author && book.author && found.author.toLowerCase() === book.author.toLowerCase()) patch.author = found.author;
    if (Object.keys(patch).length) onPatch(patch);
    setState(Object.keys(patch).length ? "done" : "none");
  }

  if (state === "done") return null;
  return (
    <div className="flex items-center justify-center gap-3">
      <button onClick={run} disabled={state === "loading"} className="btn-ghost flex items-center gap-2 px-4 py-2 disabled:opacity-60">
        {state === "loading" ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
        Compléter les infos (couverture, résumé…)
      </button>
      {state === "none" && <span className="text-sm italic text-parchment-mute">Rien de plus trouvé.</span>}
    </div>
  );
}
