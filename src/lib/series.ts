/** Sagas : détection dans les titres, regroupement des tomes, tome suivant. */
import type { Book } from "./types";
import { normalize, sagaKey, sameAuthor, volumeNumbers } from "./normalize";

export { sameAuthor };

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
  // « Dune 2/6 » (tome 2 sur 6)
  m = t.match(/^(.+?)\s+(\d{1,3})\s*\/\s*\d{1,3}(?=$|[\s,;:.)\-–—])/u);
  if (m && Number(m[2]) >= 1) return valid(m[1], Number(m[2]));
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

/** Numéros couverts par un tome : [3, 4] pour « La chronique des Bridgerton, Tomes 3 & 4 », sinon [index]. */
export function tomeNumbers(title: string, index: number): number[] {
  const all = volumeNumbers(title).filter((n) => n >= index && n <= index + 5).sort((a, b) => a - b);
  const run = [index];
  for (const n of all) if (n === run[run.length - 1] + 1) run.push(n);
  return all.includes(index) || all[0] === index + 1 ? run : [index];
}

/** Clé d'une saga (normalisation commune, article en tête retiré : « Les Rougon-Macquart » = « Rougon-Macquart »). */
export const seriesKey = (name: string) => sagaKey(name);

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
      // un volume double (« Tomes 3 & 4 ») compte pour ses deux numéros
      g.last = Math.max(...g.tomes.flatMap((t) => tomeNumbers(t.book.title, t.index)));
      g.ongoing =
        g.tomes.some((t) => ["lu", "en_cours", "pile"].includes(t.book.status)) && !g.tomes.some((t) => t.book.status === "abandonne");
      return g;
    })
    .sort((a, b) => Number(b.ongoing) - Number(a.ongoing) || a.name.localeCompare(b.name, "fr"));
}

/** Noms des sagas du lecteur, une seule fois chacune malgré la casse ou les accents (« Dune » = « dune »),
 *  avec l'orthographe qu'il a choisie de préférence à celle lue dans un titre. */
export function knownSagaNames(books: Book[]): string[] {
  return groupSagas(books)
    .map((g) => g.name)
    .sort((a, b) => a.localeCompare(b, "fr"));
}

/** Sagas proposées pendant la saisie : début de mot d'abord, puis le reste ; jamais le nom déjà tapé tel quel. */
export function suggestSagas(known: string[], typed: string, max = 6): string[] {
  const q = seriesKey(typed);
  if (!q) return known.slice(0, max);
  const starts = known.filter((n) => seriesKey(n).startsWith(q) || seriesKey(n).includes(" " + q));
  const contains = known.filter((n) => !starts.includes(n) && seriesKey(n).includes(q));
  return [...starts, ...contains].filter((n) => n !== typed.trim()).slice(0, max);
}

/** Nom à enregistrer : celui d'une saga existante s'il n'en diffère que par la casse ou les accents. */
export function canonicalSagaName(typed: string, known: string[]): string {
  const k = seriesKey(typed);
  return known.find((n) => seriesKey(n) === k) ?? typed.trim();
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

type Hit = { title: string; author: string; publishedYear: number | null; volume?: number | null; seriesName?: string | null };

/** Numéro de tome d'un résultat pour cette saga : la série du catalogue d'abord, sinon le titre
 *  (« Naruto - Tome 2 », « Naruto 02 »). Null si rien ne le rattache à la saga. */
export function volumeFor(hit: Hit, sagaKey: string): number | null {
  // Le catalogue rattache ce livre à une série : on s'y fie, y compris quand c'est une autre
  // (« Naruto, Konoha shinden » tome 2 n'est pas Naruto tome 2, même titré « Naruto »).
  if (hit.volume != null && hit.seriesName) return seriesKey(hit.seriesName) === sagaKey ? hit.volume : null;
  const s = parseSeries(hit.title);
  if (s && seriesKey(s.name) === sagaKey) return s.index;
  const m = normalize(hit.title).match(/^(.+?) (\d{1,3})$/);
  return m && seriesKey(m[1]) === sagaKey ? Number(m[2]) : null;
}

export type NextPick<T> = { book: T; sure: boolean } | null;

/** Tome `index` de la saga parmi les résultats d'une recherche « auteur + saga ».
 *  - sûr : un résultat du même auteur porte ce numéro (série du catalogue ou titre) ;
 *  - à confirmer (« Est-ce la suite ? ») : sinon, le premier livre du même auteur paru depuis le dernier tome connu,
 *    qui n'est ni un tome déjà numéroté, ni une réédition d'un tome qu'on a, ni écarté (`skip`). */
export function pickNext<T extends Hit>(
  hits: T[],
  saga: Pick<Saga, "key" | "author" | "tomes">,
  index: number,
  skip: (h: T) => boolean = () => false,
): NextPick<T> {
  const mine = hits.filter((h) => sameAuthor(h.author, saga.author) && !skip(h));
  const exact = mine
    .filter((h) => volumeFor(h, saga.key) === index)
    .sort((a, b) => Number(b.volume != null) - Number(a.volume != null) || (a.publishedYear ?? 9999) - (b.publishedYear ?? 9999));
  if (exact.length) return { book: exact[0], sure: true };

  const years = saga.tomes.map((t) => t.book.publishedYear).filter((y): y is number => !!y);
  if (!years.length) return null;
  const lastYear = Math.max(...years);
  // Titres des tomes connus : les miens, et ceux que les catalogues numérotent (une réédition sans série n'est pas la suite).
  const known = [...saga.tomes.map((t) => t.book.title), ...mine.filter((h) => volumeFor(h, saga.key) != null).map((h) => h.title)].map(normalize);
  const guess = mine
    .filter((h) => volumeFor(h, saga.key) == null && (h.publishedYear ?? 0) >= lastYear)
    .filter((h) => {
      const t = normalize(h.title);
      return seriesKey(h.title) !== saga.key && !known.some((k) => t === k || t.startsWith(`${k} `) || k.startsWith(`${t} `));
    })
    .sort((a, b) => (a.publishedYear ?? 0) - (b.publishedYear ?? 0));
  return guess.length ? { book: guess[0], sure: false } : null;
}

/** Tome qu'aucun catalogue ne connaît (« Ajouter les tomes… ») : « {Saga} — Tome N », couverture grisée, à compléter. */
export const placeholderTitle = (saga: string, n: number) => `${saga} — Tome ${n}`;
const PLACEHOLDER = / — Tome \d+$/;
export const isPlaceholderTome = (b: { title: string; coverUrl?: string | null }) => !b.coverUrl && PLACEHOLDER.test(b.title);

export type SagaGuess = { name: string; index: number; from: "catalogue" | "titre" | "auteur"; source?: string };

/** Saga d'un livre qu'on ajoute : la série donnée par un catalogue (sûr), sinon un motif du titre (« Tome 3 », « T.3 »,
 *  « vol. 3 », « 3/6 »), sinon une saga en cours du même auteur dans la bibliothèque, au tome suivant (à confirmer). */
export function guessSaga(
  b: { title: string; author: string },
  fromCatalogue: { name: string; index: number; source?: string } | null,
  books: Book[],
): SagaGuess | null {
  const known = knownSagaNames(books);
  if (fromCatalogue) return { name: canonicalSagaName(fromCatalogue.name, known), index: fromCatalogue.index, from: "catalogue", source: fromCatalogue.source };
  const p = parseSeries(b.title);
  if (p) return { name: canonicalSagaName(p.name, known), index: p.index, from: "titre" };
  if (!b.author.trim()) return null;
  const saga = groupSagas(books).find((g) => sameAuthor(g.author, b.author) && !g.tomes.some((t) => normalize(t.book.title) === normalize(b.title)));
  return saga ? { name: saga.name, index: Math.floor(saga.last) + 1, from: "auteur" } : null;
}
