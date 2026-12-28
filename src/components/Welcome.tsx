"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FileUp, Loader2, ScanBarcode, Search, Sparkles, X } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { searchBooks } from "@/lib/lookup";
import { findMatch, findSure } from "@/lib/normalize";
import type { Book, BookCandidate } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { PseudoChooser } from "@/components/PseudoChooser";

const GOAL = 3;

/** Premier usage : trois coups de cœur suffisent pour remplir la pièce et débloquer les recommandations.
    `onStart` est appelé au premier ajout (la page garde alors cet écran jusqu'à `onFinish`). */
export function Welcome({ onStart, onFinish }: { onStart: () => void; onFinish: () => void }) {
  const { books, add, remove } = useLibrary();
  const [picked, setPicked] = useState<Book[]>([]);
  const [busy, setBusy] = useState<string | null>(null); // clé du résultat en cours d'ajout
  const [error, setError] = useState<string | null>(null);
  // Livres choisis ici, tels qu'ils sont encore dans la bibliothèque (une suppression ailleurs les retire)
  const chosen = picked.filter((p) => books.some((b) => b.id === p.id));
  const done = chosen.length >= GOAL;

  async function choose(c: BookCandidate, key: string) {
    setError(null);
    const already = findSure(c, books);
    if (already) {
      // Déjà dans la bibliothèque : on le compte sans créer de doublon
      if (!chosen.some((p) => p.id === already.book.id)) setPicked((xs) => [...xs, already.book]);
      return;
    }
    setBusy(key);
    onStart(); // avant l'ajout : sinon la page passerait à la pièce dès le premier livre, en plein accueil
    try {
      const book = await add({ ...c, status: "lu", rating: 5, owned: false });
      setPicked((xs) => [...xs, book]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ajout impossible pour l'instant. Réessaie.");
    } finally {
      setBusy(null);
    }
  }

  async function unpick(book: Book) {
    setPicked((xs) => xs.filter((x) => x.id !== book.id));
    await remove(book.id); // en cas d'échec, `remove` remet le livre et affiche l'erreur
  }

  return (
    <div className="rise mx-auto max-w-md space-y-6 py-8">
      <header className="space-y-3 text-center">
        <h1 className="gilt text-4xl leading-tight">{done ? "Tes rayonnages prennent vie" : "Tes coups de cœur"}</h1>
        <p className="fleuron text-lg">❦</p>
        <p className="text-parchment-dim">
          {done
            ? "Ces livres t'attendent sur tes étagères, et le libraire a déjà des idées de lecture pour toi."
            : "Cite trois livres que tu as adorés. Ils rejoindront tes étagères, notés 5★, et le libraire pourra te conseiller."}
        </p>
      </header>

      {/* Les trois places, remplies au fur et à mesure */}
      <ol className="flex justify-center gap-3" aria-label={`${Math.min(chosen.length, GOAL)} livre(s) sur ${GOAL}`}>
        {Array.from({ length: Math.max(GOAL, chosen.length) }, (_, i) => {
          const b = chosen[i];
          return (
            <li key={b?.id ?? `vide-${i}`} className="relative w-20">
              {b ? (
                <>
                  <BookCover book={b} className="w-20 shadow-[0_10px_20px_-8px_rgba(0,0,0,0.9)]" />
                  {!done && (
                    <button
                      onClick={() => unpick(b)}
                      aria-label={`Retirer ${b.title}`}
                      className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-wood-950 text-parchment-dim ring-1 ring-brass/40"
                    >
                      <X size={14} />
                    </button>
                  )}
                </>
              ) : (
                <div className="flex aspect-[2/3] w-20 items-center justify-center rounded-[3px] border border-dashed border-brass/35 text-2xl text-brass/50">
                  {i + 1}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {done ? (
        <div className="flex flex-col items-center gap-3">
          <div className="w-full pb-2">
            <PseudoChooser title="Dernière étape : ton pseudo" />
          </div>
          <Link href="/recommandations" className="btn-brass flex items-center gap-2 px-6 py-3">
            <Sparkles size={18} /> Voir mes recommandations
          </Link>
          <button onClick={onFinish} className="text-brass underline-offset-4 hover:underline">
            Entrer dans ma bibliothèque
          </button>
        </div>
      ) : (
        <>
          <FavoriteSearch onChoose={choose} busy={busy} exclude={chosen} />
          {error && (
            <p role="alert" className="text-center text-sm text-alert">
              {error}
            </p>
          )}
          <div className="flex flex-col items-center gap-2 pt-2 text-sm">
            {chosen.length > 0 && (
              <button onClick={onFinish} className="text-brass underline-offset-4 hover:underline">
                Continuer avec {chosen.length === 1 ? "ce livre" : "ces livres"}
              </button>
            )}
            <Link href="/ajouter" className="flex items-center gap-1.5 text-parchment-mute underline-offset-4 hover:underline">
              <ScanBarcode size={15} /> Je préfère scanner mes livres
            </Link>
            <Link href="/importer" className="flex items-center gap-1.5 text-parchment-mute underline-offset-4 hover:underline">
              <FileUp size={15} /> J&apos;ai déjà mes livres sur Goodreads
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

function FavoriteSearch({
  onChoose,
  busy,
  exclude,
}: {
  onChoose: (c: BookCandidate, key: string) => void;
  busy: string | null;
  exclude: Book[];
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<BookCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    if (q.trim().length < 3) return;
    const t = setTimeout(async () => {
      const r = await searchBooks(q, 6).catch(() => [] as BookCandidate[]);
      if (id === seq.current) {
        setResults(r);
        setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const shown = q.trim().length < 3 ? [] : results.filter((r) => !findMatch(r, exclude));

  return (
    <div className="space-y-3">
      <label className="relative block">
        <span className="sr-only">Chercher un livre que tu as adoré</span>
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-parchment-mute" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLoading(e.target.value.trim().length >= 3);
          }}
          placeholder="Titre ou auteur d'un livre adoré"
          className="field !pl-10 text-lg"
        />
        {loading && <Loader2 size={18} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-brass" />}
      </label>

      <ul className="space-y-2">
        {shown.map((r, i) => {
          const key = `${r.isbn ?? r.title}-${i}`;
          return (
            <li key={key}>
              <button
                onClick={() => onChoose(r, key)}
                disabled={busy !== null}
                className="panel flex w-full items-center gap-3 p-2.5 text-left hover:border-brass/50 disabled:opacity-60"
              >
                <BookCover book={r} className="w-12 shrink-0" />
                <span className="min-w-0 flex-1 py-0.5">
                  <span className="block leading-tight text-parchment line-clamp-2">{r.title}</span>
                  <span className="block text-sm italic text-parchment-mute line-clamp-1">{r.author}</span>
                </span>
                <span className="shrink-0 pr-1 text-sm text-brass">
                  {busy === key ? <Loader2 size={16} className="animate-spin" /> : "Adoré"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
