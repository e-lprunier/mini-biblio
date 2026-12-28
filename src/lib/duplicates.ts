import type { Book, Status } from "./types";

/* Fusion de doublons (écran « Doublons » du Profil) : on garde la fiche la plus complète et on y reprend
   ce que les autres savent (statut le plus avancé, dates, note, avis, saga, progression). Rien n'est perdu. */

/** Points de complétude d'une fiche : ISBN, couverture, résumé, éditeur, année, pages, thèmes, saga, lecture. */
export function completeness(b: Book): number {
  return (
    (b.isbn ? 4 : 0) +
    (b.coverUrl ? 3 : 0) +
    (b.summary ? 2 : 0) +
    (b.publisher ? 1 : 0) +
    (b.publishedYear ? 1 : 0) +
    (b.pageCount ? 1 : 0) +
    (b.categories.length ? 1 : 0) +
    (b.series ? 1 : 0) +
    (b.rating ? 1 : 0) +
    (b.review ? 1 : 0) +
    (b.startedAt || b.finishedAt ? 1 : 0)
  );
}

/** La fiche à garder : la plus complète ; à égalité, la plus ancienne (c'est celle que les amis ont vue). */
export function pickKeeper(books: Book[]): Book {
  return [...books].sort((a, b) => completeness(b) - completeness(a) || a.createdAt.localeCompare(b.createdAt))[0];
}

// Du moins avancé au plus avancé : le statut gardé est le plus avancé des fiches fusionnées.
const STATUS_RANK: Record<Status, number> = { wishlist: 0, collection: 1, pile: 2, abandonne: 3, en_cours: 4, lu: 5 };

const first = <T,>(xs: (T | null | undefined)[]) => xs.find((x) => x != null && x !== "") ?? null;
const minDate = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort()[0] ?? null;
const maxDate = (xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort().at(-1) ?? null;

/** Ce que la fiche gardée reprend des autres. Ne contient que les champs qui changent. */
export function mergePatch(keep: Book, others: Book[]): Partial<Book> {
  const all = [keep, ...others];
  const status = all.reduce((s, b) => (STATUS_RANK[b.status] > STATUS_RANK[s] ? b.status : s), keep.status);
  const sagaFrom = all.find((b) => b.series && b.seriesIndex != null) ?? all.find((b) => b.series);
  const reviews = [...new Set(all.map((b) => b.review?.trim()).filter((r): r is string => !!r))];
  const merged: Partial<Book> = {
    status,
    owned: all.some((b) => b.owned),
    rating: keep.rating ?? first(others.map((b) => b.rating)),
    review: reviews.length ? reviews.join("\n\n") : null,
    startedAt: minDate(all.map((b) => b.startedAt)),
    finishedAt: status === "lu" ? maxDate(all.map((b) => b.finishedAt)) : keep.finishedAt,
    currentPage: Math.max(...all.map((b) => b.currentPage ?? 0)) || null,
    series: sagaFrom?.series ?? keep.series,
    seriesIndex: sagaFrom?.series ? sagaFrom.seriesIndex : keep.seriesIndex,
    isbn: keep.isbn ?? first(others.map((b) => b.isbn)),
    coverUrl: keep.coverUrl ?? first(others.map((b) => b.coverUrl)),
    summary: keep.summary ?? first(others.map((b) => b.summary)),
    publisher: keep.publisher ?? first(others.map((b) => b.publisher)),
    publishedYear: keep.publishedYear ?? first(others.map((b) => b.publishedYear)),
    pageCount: keep.pageCount || first(others.map((b) => b.pageCount || null)),
    categories: keep.categories.length ? keep.categories : (others.find((b) => b.categories.length)?.categories ?? []),
    createdAt: minDate(all.map((b) => b.createdAt)) ?? keep.createdAt,
  };
  const patch: Partial<Book> = {};
  for (const [k, v] of Object.entries(merged) as [keyof Book, unknown][]) {
    if (JSON.stringify(v) !== JSON.stringify(keep[k])) (patch as Record<string, unknown>)[k] = v;
  }
  return patch;
}
