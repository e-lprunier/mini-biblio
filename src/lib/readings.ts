/** Journal des lectures d'un livre : la première lecture, puis les relectures (migration 0016).
 *  Les règles ici sont celles des triggers de la base ; le mode local (navigateur) les applique lui-même. */
import type { Book } from "./types";

export interface Reading {
  id: string;
  bookId: string;
  readOn: string; // AAAA-MM-JJ
  rating: number | null;
  review: string | null;
  /** Date déduite de la date d'ajout (reprise de l'existant) : approximative, hors bilan tant qu'elle n'est pas corrigée. */
  estimated: boolean;
  createdAt: string;
}

export type ReadingInput = Pick<Reading, "readOn" | "rating" | "review">;

export const READING_TAKEN = "Une lecture de ce livre existe déjà à cette date.";
export const LAST_READING = "C'est la seule lecture de ce livre : changez d'abord son statut pour la supprimer.";

/** Du plus ancien au plus récent (même jour : dans l'ordre d'ajout). */
export const byDate = (a: Reading, b: Reading) =>
  a.readOn.localeCompare(b.readOn) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** Les lectures d'un livre, de la première à la plus récente. */
export const journalOf = (readings: Reading[], bookId: string) => readings.filter((r) => r.bookId === bookId).sort(byDate);

/** Ce que la fiche du livre doit refléter : note de la lecture la plus récente, date de fin = première lecture. */
export function bookPatchFromReadings(book: Book, readings: Reading[]): Partial<Book> {
  const j = journalOf(readings, book.id);
  if (!j.length) return {};
  const latest = j[j.length - 1];
  const first = j[0];
  const p: Partial<Book> = {};
  if (book.rating !== latest.rating) p.rating = latest.rating;
  if (!first.estimated && book.finishedAt !== first.readOn) p.finishedAt = first.readOn;
  return p;
}

const newReading = (bookId: string, r: ReadingInput, estimated = false, createdAt = new Date().toISOString()): Reading => ({
  id: crypto.randomUUID(),
  bookId,
  readOn: r.readOn,
  rating: r.rating,
  review: r.review,
  estimated,
  createdAt,
});

/** Lectures après une modification de la fiche (mêmes règles que le trigger books_readings). */
export function readingsAfterBookUpdate(before: Book | null, after: Book, readings: Reading[], today: string): Reading[] {
  const j = journalOf(readings, after.id);
  if (after.status === "lu" && (!before || before.status !== "lu") && !j.length) {
    return [...readings, newReading(after.id, { readOn: after.finishedAt ?? today, rating: after.rating, review: null })];
  }
  if (!before || !j.length) return readings;
  let out = readings;
  if (after.rating !== before.rating) {
    const latest = j[j.length - 1];
    out = out.map((r) => (r.id === latest.id ? { ...r, rating: after.rating } : r));
  }
  if (after.finishedAt && after.finishedAt !== before.finishedAt && !j.some((r) => r.readOn === after.finishedAt)) {
    const first = j[0];
    out = out.map((r) => (r.id === first.id ? { ...r, readOn: after.finishedAt!, estimated: false } : r));
  }
  return out;
}

/** Première lecture des livres « Lu » qui n'en ont pas (reprise de l'existant, comme la migration 0016). */
export function backfill(books: Book[], readings: Reading[]): Reading[] {
  const has = new Set(readings.map((r) => r.bookId));
  const added = books
    .filter((b) => b.status === "lu" && !has.has(b.id))
    .map((b) =>
      newReading(b.id, { readOn: b.finishedAt ?? b.createdAt.slice(0, 10), rating: b.rating, review: null }, !b.finishedAt, b.createdAt),
    );
  return added.length ? [...readings, ...added] : readings;
}

/** Vérifie une lecture ajoutée ou corrigée ; renvoie un message d'erreur, ou null. */
export function checkReading(readings: Reading[], bookId: string, readOn: string, selfId?: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(readOn)) return "Date invalide.";
  if (readings.some((r) => r.bookId === bookId && r.readOn === readOn && r.id !== selfId)) return READING_TAKEN;
  return null;
}

/** La dernière lecture d'un livre « Lu » ne se supprime pas (il faut d'abord changer son statut). */
export const canRemove = (book: Book, readings: Reading[]) =>
  book.status !== "lu" || journalOf(readings, book.id).length > 1;

/** Une lecture comptée dans le bilan : le livre, sa date, sa note, et si c'est une relecture. */
export interface ReadEntry {
  book: Book;
  readOn: string;
  rating: number | null;
  reread: boolean;
}

/** Toutes les lectures datées des livres « Lu ». Un livre sans journal (base pas encore migrée) compte une lecture,
 *  à sa date de fin. Les dates estimées ne comptent pas (elles restent dans « Lus sans date »). */
export function readEntries(books: Book[], readings: Reading[]): ReadEntry[] {
  const byBook = new Map<string, Reading[]>();
  for (const r of readings) byBook.set(r.bookId, [...(byBook.get(r.bookId) ?? []), r]);
  const out: ReadEntry[] = [];
  for (const book of books) {
    if (book.status !== "lu") continue;
    const j = (byBook.get(book.id) ?? []).sort(byDate);
    if (!j.length) {
      if (book.finishedAt) out.push({ book, readOn: book.finishedAt, rating: book.rating, reread: false });
      continue;
    }
    j.forEach((r, i) => {
      if (!r.estimated) out.push({ book, readOn: r.readOn, rating: r.rating, reread: i > 0 });
    });
  }
  return out.sort((a, b) => a.readOn.localeCompare(b.readOn));
}

/** Les lectures d'une année (« 2026 »), dans l'ordre. */
export const readsInYear = (entries: ReadEntry[], year: number | string) =>
  entries.filter((e) => e.readOn.startsWith(`${year}-`));

/** Nombre de lectures par livre (une relecture compte comme un goût affirmé pour les recommandations). */
export function readCounts(readings: Reading[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of readings) m.set(r.bookId, (m.get(r.bookId) ?? 0) + 1);
  return m;
}
