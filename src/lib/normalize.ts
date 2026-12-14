import type { Book, BookCandidate } from "./types";

/** Minuscules, sans accents ni ponctuation, espaces compactés. */
export function normalize(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Titre sans sous-titre (« La crise, et après ? : ... » → « la crise et apres »). */
function coreTitle(t: string) {
  return normalize(t.split(/\s[:\-–—]\s|\s\(/)[0]);
}

/** Nom de famille approximatif : le mot le plus long du premier auteur. */
function authorKey(a: string) {
  const first = normalize(a.split(/,|&| et /)[0]);
  return first.split(" ").sort((x, y) => y.length - x.length)[0] ?? "";
}

export function cleanIsbn(raw: string | null | undefined): string | null {
  const d = (raw ?? "").replace(/[^0-9Xx]/g, "").toUpperCase();
  if (d.length === 13 || d.length === 10) return d;
  return null;
}

/** ISBN-10 → ISBN-13 pour comparer des éditions identiques. */
export function toIsbn13(isbn: string | null): string | null {
  if (!isbn) return null;
  if (isbn.length === 13) return isbn;
  const core = "978" + isbn.slice(0, 9);
  const sum = core.split("").reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
  return core + ((10 - (sum % 10)) % 10);
}

export type Match = { book: Book; kind: "exact" | "edition" };

/**
 * Le livre est-il déjà dans la bibliothèque ?
 * 1) même ISBN → même édition ; 2) même titre + même auteur → autre édition.
 */
export function findMatch(c: Pick<BookCandidate, "isbn" | "title" | "author">, books: Book[]): Match | null {
  const isbn = toIsbn13(cleanIsbn(c.isbn));
  if (isbn) {
    const exact = books.find((b) => toIsbn13(cleanIsbn(b.isbn)) === isbn);
    if (exact) return { book: exact, kind: "exact" };
  }
  const t = coreTitle(c.title);
  const a = authorKey(c.author);
  if (!t) return null;
  const same = books.find((b) => {
    const bt = coreTitle(b.title);
    const titleOk = bt === t || (bt.length > 6 && t.length > 6 && (bt.startsWith(t) || t.startsWith(bt)));
    if (!titleOk) return false;
    const ba = authorKey(b.author);
    return !a || !ba || ba === a;
  });
  return same ? { book: same, kind: "edition" } : null;
}
