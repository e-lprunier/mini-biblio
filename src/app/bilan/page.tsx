"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, Share2 } from "lucide-react";
import { useLibrary } from "@/lib/library";
import type { Book } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { Stars } from "@/components/Stars";
import { Loading } from "@/components/ClassicLibrary";
import { ProgressBar } from "@/components/ReadingProgress";

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const MONTH_NAMES = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const fmt = (n: number) => n.toLocaleString("fr-FR");
const plural = (n: number, one: string, many = one + "s") => `${fmt(n)} ${n > 1 ? many : one}`;

function yearReview(books: Book[], year: number) {
  const read = books
    .filter((b) => b.status === "lu" && b.finishedAt?.startsWith(String(year)))
    .sort((a, b) => (a.finishedAt! < b.finishedAt! ? -1 : 1));
  const withPages = read.filter((b) => b.pageCount);
  const pages = withPages.reduce((s, b) => s + (b.pageCount ?? 0), 0);
  const rated = read.filter((b) => b.rating);
  const months = MONTHS.map((_, m) => read.filter((b) => Number(b.finishedAt!.slice(5, 7)) === m + 1).length);
  const byAuthor = new Map<string, number>();
  for (const b of read) if (b.author) byAuthor.set(b.author, (byAuthor.get(b.author) ?? 0) + 1);
  const [author, authorCount] = [...byAuthor].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return {
    read,
    pages,
    pagesComplete: withPages.length === read.length,
    avg: rated.length ? rated.reduce((s, b) => s + b.rating!, 0) / rated.length : null,
    favorites: [...rated].sort((a, b) => b.rating! - a.rating!).slice(0, 3),
    months,
    bestMonth: Math.max(...months) > 0 ? months.indexOf(Math.max(...months)) : -1,
    author: authorCount >= 2 ? { name: author!, count: authorCount } : null,
    longest: withPages.length ? withPages.reduce((a, b) => ((b.pageCount ?? 0) > (a.pageCount ?? 0) ? b : a)) : null,
  };
}

export default function YearPage() {
  const { ready, books, update, profile, readingGoal } = useLibrary();
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => {
    const ys = new Set([thisYear]);
    for (const b of books) if (b.status === "lu" && b.finishedAt) ys.add(Number(b.finishedAt.slice(0, 4)));
    return [...ys].filter((y) => y > 1900).sort((a, b) => b - a);
  }, [books, thisYear]);
  const [year, setYear] = useState(thisYear);
  const r = useMemo(() => yearReview(books, year), [books, year]);
  const undated = books.filter((b) => b.status === "lu" && !b.finishedAt);
  const [shared, setShared] = useState(false);

  if (!ready) return <Loading />;

  async function share() {
    const fav = r.favorites[0];
    const text =
      `Mon année de lecture ${year} : ${plural(r.read.length, "livre")}` +
      (r.pages ? `, ${r.pagesComplete ? "" : "au moins "}${plural(r.pages, "page")}` : "") +
      "." +
      (fav ? ` Coup de cœur : ${fav.title}${fav.author ? ` (${fav.author})` : ""}.` : "");
    const url = profile?.isPublic ? `${location.origin}/u/${profile.username}` : undefined;
    try {
      if (navigator.share) await navigator.share({ title: `Mon année de lecture ${year}`, text, url });
      else {
        await navigator.clipboard.writeText(url ? `${text} ${url}` : text);
        setShared(true);
        setTimeout(() => setShared(false), 2500);
      }
    } catch {
      /* partage annulé */
    }
  }

  const max = Math.max(1, ...r.months);

  return (
    <div className="rise mx-auto max-w-2xl space-y-8 py-4">
      <header className="space-y-3 text-center">
        <p className="smallcaps text-sm text-parchment-mute">Mon année de lecture</p>
        <h1 className="gilt text-5xl leading-tight">{year}</h1>
        <p className="fleuron text-lg">❦</p>
        {years.length > 1 && (
          <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Choisir l'année">
            {years.map((y) => (
              <button
                key={y}
                onClick={() => setYear(y)}
                aria-pressed={y === year}
                className={`rounded-full px-3 py-1 text-sm ${y === year ? "bg-brass/20 text-brass-light ring-1 ring-brass/50" : "text-parchment-mute hover:text-brass-light"}`}
              >
                {y}
              </button>
            ))}
          </div>
        )}
      </header>

      {r.read.length === 0 ? (
        <p className="panel p-5 text-center text-parchment-dim">
          Aucun livre terminé en {year} pour l&apos;instant.
          {year === thisYear && " Passe un livre en « Lu » et il apparaîtra ici."}
        </p>
      ) : (
        <>
          <section className="space-y-2 text-center">
            <p className="text-xl text-parchment">
              <span className="gilt text-6xl">{r.read.length}</span>
              <br />
              {r.read.length > 1 ? "livres lus" : "livre lu"}
            </p>
            {readingGoal && year === thisYear && (
              <div className="mx-auto max-w-xs space-y-1.5 pt-1">
                <ProgressBar value={Math.min(1, r.read.length / readingGoal)} />
                <p className="text-sm text-parchment-mute">
                  {r.read.length >= readingGoal ? `Objectif de ${readingGoal} livres atteint ✦` : `Objectif : ${readingGoal} livres`}
                </p>
              </div>
            )}
            {r.pages > 0 && (
              <p className="text-parchment-dim">
                {r.pagesComplete ? "soit " : "soit au moins "}
                {plural(r.pages, "page")}
                {r.read.length > 1 && year === thisYear && ` · ${fmt(Math.round(r.pages / Math.max(1, new Date().getMonth() + 1)))} par mois`}
              </p>
            )}
          </section>

          {/* Livres par mois : chaque colonne donne son nombre, lisible sans la couleur */}
          <section className="panel p-5">
            <h2 className="smallcaps mb-4 text-center text-xs text-parchment-mute">Mois par mois</h2>
            <ol className="flex h-32 items-end gap-1.5">
              {r.months.map((n, m) => (
                <li key={m} className="flex h-full flex-1 flex-col items-center justify-end gap-1" aria-label={`${MONTH_NAMES[m]} : ${plural(n, "livre")}`}>
                  <span className="text-xs text-parchment-mute" aria-hidden>{n || ""}</span>
                  <span className="w-full rounded-t-sm bg-brass/70" style={{ height: `${(n / max) * 70}%`, minHeight: n ? 4 : 1, opacity: n ? 1 : 0.25 }} aria-hidden />
                  <span className="text-xs text-parchment-mute" aria-hidden>{MONTHS[m]}</span>
                </li>
              ))}
            </ol>
            {r.bestMonth >= 0 && r.read.length > 1 && (
              <p className="mt-3 text-center text-sm text-parchment-dim">
                Ton plus beau mois : {MONTH_NAMES[r.bestMonth]}, avec {plural(r.months[r.bestMonth], "livre")}.
              </p>
            )}
          </section>

          <section className="grid gap-3 sm:grid-cols-3">
            {r.avg !== null && (
              <Fact label="Note moyenne" value={`${r.avg.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ★`} />
            )}
            {r.author && <Fact label="Auteur de l'année" value={r.author.name} note={plural(r.author.count, "livre")} />}
            {r.longest && <Fact label="Le plus long" value={r.longest.title} note={plural(r.longest.pageCount ?? 0, "page")} />}
          </section>

          {r.favorites.length > 0 && (
            <section className="space-y-3">
              <h2 className="smallcaps text-center text-xs text-parchment-mute">Coups de cœur</h2>
              <ul className="flex justify-center gap-4">
                {r.favorites.map((b) => (
                  <li key={b.id} className="w-24 text-center">
                    <Link href={`/livre/${b.id}`} className="block space-y-1.5">
                      <BookCover book={b} className="w-24 shadow-[0_10px_20px_-8px_rgba(0,0,0,0.9)]" />
                      <span className="block text-sm leading-tight text-parchment line-clamp-2">{b.title}</span>
                      <Stars value={b.rating} size={12} />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="smallcaps text-center text-xs text-parchment-mute">Tous les livres de l&apos;année</h2>
            <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {r.read.map((b) => (
                <li key={b.id}>
                  <Link href={`/livre/${b.id}`} aria-label={b.title}>
                    <BookCover book={b} className="w-full" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          <div className="flex justify-center">
            <button onClick={share} className="btn-brass flex items-center gap-2 px-6 py-3">
              {shared ? <Check size={18} /> : <Share2 size={18} />} {shared ? "Copié" : "Partager mon année"}
            </button>
          </div>
        </>
      )}

      {undated.length > 0 && <Undated books={undated} onDate={(b, d) => update(b.id, { finishedAt: d })} />}
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="panel p-4 text-center">
      <p className="gilt text-2xl leading-tight line-clamp-2">{value}</p>
      {note && <p className="text-sm text-parchment-dim">{note}</p>}
      <p className="smallcaps mt-1 text-xs text-parchment-mute">{label}</p>
    </div>
  );
}

/** Livres « Lu » sans date de fin : ils ne comptent dans aucune année tant qu'on ne les date pas. */
function Undated({ books, onDate }: { books: Book[]; onDate: (b: Book, d: string) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? books : books.slice(0, 8);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="panel space-y-3 p-5">
      <h2 className="text-lg text-parchment">{plural(books.length, "livre lu", "livres lus")} sans date</h2>
      <p className="text-sm text-parchment-dim">
        Ils ne comptent dans aucune année. Indique quand tu les as terminés pour les ajouter à ton bilan — ou laisse vide si tu ne sais plus.
      </p>
      <ul className="divide-y divide-brass/10">
        {shown.map((b) => (
          <li key={b.id} className="flex items-center gap-3 py-2">
            <BookCover book={b} className="w-9 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm leading-tight text-parchment line-clamp-1">{b.title}</span>
              <span className="block text-xs italic text-parchment-mute line-clamp-1">{b.author}</span>
            </span>
            <input
              type="date"
              max={today}
              defaultValue=""
              aria-label={`Date de fin de lecture de ${b.title}`}
              onChange={(e) => e.currentTarget.value && onDate(b, e.currentTarget.value)}
              className="field !w-auto !px-2 !py-1 text-sm"
            />
          </li>
        ))}
      </ul>
      {books.length > shown.length && (
        <button onClick={() => setAll(true)} className="text-sm text-brass underline-offset-4 hover:underline">
          Voir les {books.length - shown.length} autres
        </button>
      )}
    </section>
  );
}
