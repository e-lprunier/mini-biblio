"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Sparkle, X } from "lucide-react";
import { findMatch } from "@/lib/normalize";
import { statusLabel, type Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { BookCover } from "./BookCover";
import { SameBookPrompt } from "./SameBookPrompt";
import { Stars } from "./Stars";

/** Fiche en lecture seule d'un livre d'un autre lecteur : couverture, résumé, sa note, son statut,
 *  et « Ajouter à ma wishlist » (ou un lien vers ma fiche si je l'ai déjà). */
export function FriendBook({ book, owner, onClose }: { book: Book | null; owner: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { books, addOrAttach, notify, session, reportError } = useLibrary();
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(false);
  const [doubtDismissed, setDoubtDismissed] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (book && !d.open) d.showModal();
    if (!book && d.open) d.close();
  }, [book]);

  const match = book ? findMatch(book, books) : null;
  const mine = match && match.kind !== "maybe" ? match.book : undefined;
  const doubt = match?.kind === "maybe" && !doubtDismissed ? match.book : undefined;

  /** Ajoute le livre à ma wishlist, avec sa saga (« L'étendard sanglant est levé », tome 2 de « Bleus, blancs, rouges »).
   *  `decision` : réponse à « C'est ce livre ? » (ma fiche, ou "new" pour en créer une). */
  async function addToWishlist(decision?: Book | "new") {
    if (!book) return;
    setBusy(true);
    try {
      const placed = await addOrAttach(
        {
          isbn: book.isbn, title: book.title, author: book.author, categories: book.categories, summary: book.summary,
          coverUrl: book.coverUrl, publisher: book.publisher, publishedYear: book.publishedYear, pageCount: book.pageCount,
          status: "wishlist", owned: false, series: book.series || null, seriesIndex: book.series ? book.seriesIndex : null,
        },
        decision ?? (doubtDismissed ? "new" : undefined),
      );
      if (placed.kind === "doubt") return; // affiché ci-dessous : « C'est ce livre ? »
      notify(placed.kind === "attached" ? "Déjà dans ta bibliothèque : fiche complétée" : "Ajouté à ta wishlist");
    } catch {
      reportError("Impossible d'ajouter ce livre pour l'instant. Réessaie dans un moment.");
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setFull(false);
    onClose();
  }

  return (
    <dialog
      ref={ref}
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && close()} // tap sur le fond : fermer
      aria-label={book ? `${book.title}, chez ${owner}` : undefined}
      className="panel m-auto max-h-[85dvh] w-[min(32rem,calc(100vw_-_2rem))] overflow-y-auto p-0 text-parchment backdrop:bg-black/70"
    >
      {book && (
        <div className="space-y-4 p-5">
          <div className="flex justify-end">
            <button onClick={close} aria-label="Fermer" className="hit -m-2 p-2 text-parchment-mute hover:text-parchment">
              <X size={20} />
            </button>
          </div>
          <div className="flex gap-4">
            <BookCover book={book} className="w-28 shrink-0" />
            <div className="min-w-0 space-y-1.5">
              <h2 className="font-display text-2xl font-semibold leading-tight text-parchment">{book.title}</h2>
              <p className="italic text-brass-light">{book.author}</p>
              <p className="text-sm text-parchment-mute">
                Chez {owner} : <span className="text-parchment-dim">{statusLabel(book.status)}</span>
              </p>
              {book.rating ? <Stars value={book.rating} size={18} /> : null}
            </div>
          </div>

          {book.summary && (
            <section>
              <h3 className="smallcaps mb-1 text-brass">Résumé</h3>
              <p className={`leading-relaxed text-parchment-dim ${full ? "" : "line-clamp-5"}`}>{book.summary}</p>
              {book.summary.length > 320 && (
                <button onClick={() => setFull(!full)} className="mt-1 text-sm text-brass">
                  {full ? "Réduire" : "Lire la suite"}
                </button>
              )}
            </section>
          )}

          <div className="pt-1">
            {doubt ? (
              <SameBookPrompt existing={doubt} busy={busy} onSame={() => addToWishlist(doubt)} onOther={() => setDoubtDismissed(true)} />
            ) : mine ? (
              <Link href={`/livre/${mine.id}`} className="btn-ghost flex w-full items-center justify-center gap-2 py-2.5">
                <Check size={16} /> {mine.status === "wishlist" ? "Déjà dans ta wishlist" : "Déjà dans ta bibliothèque"}
              </Link>
            ) : session ? (
              <button onClick={() => addToWishlist()} disabled={busy} className="btn-brass flex w-full items-center justify-center gap-2 py-2.5 disabled:opacity-60">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkle size={16} />} Ajouter à ma wishlist
              </button>
            ) : (
              <Link href="/connexion" className="btn-ghost block w-full py-2.5 text-center">
                Se connecter pour l&apos;ajouter à sa wishlist
              </Link>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
