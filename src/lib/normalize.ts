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


const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15 };
const NUM = String.raw`(\d{1,4}|[ivx]{1,4}(?![a-z]))`;
// « Tome 3 », « Tomes 3 & 4 », « vol. 2 », « Volume II », « livre 1 », « partie 2 », « n° 5 », « #3 », « T3 », « T.12 »
const VOLUME = new RegExp(
  String.raw`(?:\b(?:tomes?|vol(?:ume)?s?|livres?|book|parties?|part|episodes?)\b\.?|\bt\.?(?=\s?\d)|\bno\.?(?=\s?\d)|n°|#)\s*` +
    NUM + String.raw`((?:\s*(?:&|et|and|,|-|à|a|to)\s*` + NUM + String.raw`(?![\d/]))*)`,
  "g",
);
// « 3/72 » : numéro sur le nombre de tomes ; « Harry Potter, II : … » : chiffre romain après une virgule
const OF_TOTAL = /(?:^|[^\d/])(\d{1,4})\s*\/\s*\d{1,4}(?![\d/])/g;
const ROMAN_AFTER_COMMA = /,\s+([ivx]{1,4})\s*(?=[:\-–—(]|$)/g;

function toNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw);
  return ROMAN[raw] ?? null;
}

/** Numéros de tome lus dans un titre, triés (« Tomes 5 & 6 » → [5, 6]) ; [] si aucun. */
export function volumeNumbers(title: string | null | undefined): number[] {
  const t = fold(title ?? "");
  const found = new Set<number>();
  const add = (raw: string) => {
    const n = toNumber(raw);
    if (n != null && n <= 9999) found.add(n);
  };
  for (const m of t.matchAll(VOLUME)) {
    add(m[1]);
    for (const more of m[2].matchAll(new RegExp(NUM, "g"))) add(more[1]);
  }
  for (const m of t.matchAll(OF_TOTAL)) add(m[1]);
  for (const m of t.matchAll(ROMAN_AFTER_COMMA)) add(m[1]);
  return [...found].sort((x, y) => x - y);
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Titre sans sous-titre ni numéro de tome (« La crise, et après ? : ... » → « la crise et apres » ;
 *  « Naruto, Vol. 1 » → « naruto »). Les numéros sont comparés à part, par `sameVolumes`. */
function coreTitle(t: string) {
  const head = fold(t.split(/\s[:\-–—]\s|\s\(/)[0]);
  return normalize(head.replace(VOLUME, " ").replace(OF_TOTAL, " ").replace(ROMAN_AFTER_COMMA, " "));
}

/** Deux titres peuvent-ils désigner le même tome ? Non dès que leurs numéros diffèrent.
 *  Un titre sans numéro n'équivaut qu'au tome 1 (« Dune » ≈ « Dune, tome 1 », mais ≠ « Dune, tome 2 »). */
export function sameVolumes(a: string, b: string): boolean {
  const va = volumeNumbers(a);
  const vb = volumeNumbers(b);
  if (!va.length || !vb.length) {
    const other = va.length ? va : vb;
    return other.length === 0 || (other.length === 1 && other[0] === 1);
  }
  return va.length === vb.length && va.every((n, i) => n === vb[i]);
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
 * 1) même ISBN → même édition ; 2) même titre + même auteur → autre édition,
 * sauf si les numéros de tome diffèrent (« Tomes 3 & 4 » ≠ « Tomes 5 & 6 »).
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
    if (!titleOk || !sameVolumes(c.title, b.title)) return false;
    const ba = authorKey(b.author);
    return !a || !ba || ba === a;
  });
  return same ? { book: same, kind: "edition" } : null;
}
