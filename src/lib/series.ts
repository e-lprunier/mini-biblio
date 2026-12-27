/** Sagas : détection dans les titres, regroupement des tomes, tome suivant. */
import type { Book } from "./types";
import { normalize } from "./normalize";

export type SeriesInfo = { name: string; index: number };

const ROMAN: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15 };
const WORDS: Record<string, number> = { un: 1, premier: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10 };
const KEYWORD = String.raw`(?:tome|tomes|t\.|vol\.?|volume|livre|book|n°|no\.|episode|épisode|cycle|partie)`;
const NUMBER = String.raw`(\d{1,3}(?:[.,]5)?|[ivx]{1,4}|un|premier|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)`;

function toNumber(raw: string): number | null {
  const s = raw.toLowerCase().replace(",", ".");
  if (/^\d/.test(s)) return Number(s);
  return ROMAN[s] ?? WORDS[s] ?? null;
}

/** Nettoie un nom de saga : ponctuation de fin, articles de liaison (« Harry Potter, » → « Harry Potter »). */
function cleanName(s: string): string {
  return s
    .replace(/[\s,;:.\-–—(\[]+$/u, "")
    .replace(/^[\s,;:.\-–—)\]]+/u, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Saga et numéro de tome lus dans un titre, ou null.
 *  « Bleus, Blancs, Rouges Tome 1 », « Le chat du bibliothécaire (Tome 1) - Succès mortel »,
 *  « Dune - Tome 2 : Le messie de Dune », « The Fellowship of the Ring (The Lord of the Rings, #1) » (Goodreads), « Astérix T3 ». */
export function parseSeries(title: string): SeriesInfo | null {
  const t = title.trim();
  // Goodreads : « Titre (Saga, #3) »
  let m = t.match(/\(([^()#]+?),?\s*#\s*(\d{1,3}(?:\.\d)?)\)\s*$/);
  if (m) return valid(m[1], Number(m[2]));
  // « Saga (Tome 3) … » ou « Saga, tome 3 : sous-titre »
  m = t.match(new RegExp(String.raw`^(.+?)[\s,;:.\-–—(\[]+${KEYWORD}\s*${NUMBER}(?=$|[\s,;:.)\]\-–—])`, "iu"));
  if (m) return valid(m[1], toNumber(m[2]));
  // « Astérix T3 », « Blacksad T.2 »
  m = t.match(/^(.+?)\s+T\.?\s?(\d{1,3})(?=$|[\s,;:.)\-–—])/u);
  if (m) return valid(m[1], Number(m[2]));
  return null;
}

function valid(rawName: string, index: number | null): SeriesInfo | null {
  const name = cleanName(rawName);
  if (index == null || !Number.isFinite(index) || index < 0 || index > 999) return null;
  if (normalize(name).length < 2 || /^\d+$/.test(normalize(name))) return null;
  return { name, index };
}

/** Saga d'un livre : celle choisie par le lecteur, sinon celle lue dans le titre. `series === ""` : « pas une saga ». */
export function seriesOf(b: Pick<Book, "title" | "series" | "seriesIndex">): (SeriesInfo & { detected: boolean }) | null {
  if (b.series === "") return null;
  if (b.series) return { name: b.series, index: b.seriesIndex ?? 0, detected: false };
  const p = parseSeries(b.title);
  return p ? { ...p, detected: true } : null;
}

export const seriesKey = (name: string) => normalize(name);

export interface Saga {
  key: string;
  name: string;
  author: string;
  tomes: { book: Book; index: number }[];
  /** Plus grand numéro de tome présent dans la bibliothèque (wishlist comprise). */
  last: number;
  /** Lecteur engagé : au moins un tome lu, en cours ou dans la pile, et aucun abandonné. */
  ongoing: boolean;
}

/** Regroupe les livres en sagas (au moins un tome reconnu). */
export function groupSagas(books: Book[]): Saga[] {
  const map = new Map<string, Saga>();
  for (const b of books) {
    const s = seriesOf(b);
    if (!s) continue;
    const key = seriesKey(s.name);
    const g = map.get(key) ?? { key, name: s.name, author: b.author, tomes: [], last: 0, ongoing: false };
    g.tomes.push({ book: b, index: s.index });
    if (!s.detected) g.name = s.name; // le nom saisi par le lecteur l'emporte
    map.set(key, g);
  }
  return [...map.values()]
    .map((g) => {
      g.tomes.sort((a, b) => a.index - b.index);
      g.last = Math.max(...g.tomes.map((t) => t.index));
      g.ongoing =
        g.tomes.some((t) => ["lu", "en_cours", "pile"].includes(t.book.status)) && !g.tomes.some((t) => t.book.status === "abandonne");
      return g;
    })
    .sort((a, b) => Number(b.ongoing) - Number(a.ongoing) || a.name.localeCompare(b.name, "fr"));
}

/** Les deux auteurs partagent-ils un nom de famille ? (« J.K. Rowling » ~ « Rowling, J. K. ») */
export function sameAuthor(a: string, b: string): boolean {
  const words = (s: string) => new Set(normalize(s).split(" ").filter((w) => w.length > 2));
  const wa = words(a);
  if (!wa.size) return true;
  for (const w of words(b)) if (wa.has(w)) return true;
  return false;
}

/** Parmi des résultats de recherche, le tome `index` de la saga, du même auteur. */
export function pickTome<T extends { title: string; author: string }>(results: T[], saga: Pick<Saga, "key" | "author">, index: number): T | null {
  return (
    results.find((r) => {
      const s = parseSeries(r.title);
      return s && seriesKey(s.name) === saga.key && s.index === index && sameAuthor(r.author, saga.author);
    }) ?? null
  );
}
