import type { Book, BookCandidate } from "./types";

/* Normalisation UNIQUE de l'app : toutes les comparaisons de titres, d'auteurs et de sagas passent par ici
   (« tu l'as déjà », sagas, doublons, recherche, recos). Le moteur de recos Python en a une copie exacte
   (recos/minibiblio_recos/text.py) ; les deux sont vérifiées sur les mêmes cas : tests/normalisation.json. */

// Lettres que la décomposition Unicode ne sépare pas de leurs accents.
const LIGATURES: Record<string, string> = { "œ": "oe", "æ": "ae", "ß": "ss", "ø": "o", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };

/** Minuscules, sans accents, ligatures dépliées (œ → oe), toute ponctuation (apostrophes et guillemets
 *  typographiques, tirets, points…) remplacée par un espace, espaces compactés. */
export function normalize(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[œæßøłđðþı]/g, (c) => LIGATURES[c])
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Article en tête, retiré des clés de titre et de saga (« Les Misérables » = « Misérables », « L’Étranger » = « Étranger »).
const LEADING_ARTICLE = /^(?:le|la|les|l|un|une|des|du|the|a|an) (?=\S)/;
const dropArticle = (n: string) => n.replace(LEADING_ARTICLE, "");

/** Clé d'un nom de saga : « Les Rougon-Macquart » = « rougon macquart ». */
export const sagaKey = (name: string | null | undefined) => dropArticle(normalize(name));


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

/** Clé de titre pour dire « c'est le même livre » : sans sous-titre, sans numéro de tome, sans article en tête.
 *  « L’étendard sanglant est levé » = « L'étendard sanglant est levé » ; « Naruto - Tome 2 » → « naruto »
 *  (les numéros se comparent à part, avec `sameVolumes`). */
export const titleKey = (title: string | null | undefined) => dropArticle(coreTitle(title ?? ""));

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

// Particules et initiales : ne suffisent pas à dire que deux auteurs sont le même.
const NAME_PARTICLES = new Set(["de", "du", "des", "van", "von", "der", "den", "del", "della", "da", "di", "le", "la", "les", "and", "et"]);
/** Noms de famille probables : dernier mot de chaque auteur (« Victor Hugo » → hugo) ; un morceau d'un seul mot
 *  entre virgules est gardé tel quel (« Hugo, Victor », format BnF → hugo, victor). */
function surnames(a: string): Set<string> {
  const out = new Set<string>();
  for (const part of a.split(/[,;&/]| et | and /)) {
    const words = normalize(part).split(" ").filter((w) => w.length > 2 && !NAME_PARTICLES.has(w));
    if (words.length) out.add(words[words.length - 1]);
  }
  return out;
}

/** Les deux auteurs partagent-ils un nom ? Insensible à l'ordre (« Hugo, Victor » = « Victor Hugo »,
 *  format de la BnF), aux initiales (« J.K. Rowling » = « Rowling, J. K. ») ; un auteur inconnu ne contredit rien. */
export function sameAuthor(a: string | null | undefined, b: string | null | undefined): boolean {
  const wa = surnames(a ?? "");
  const wb = surnames(b ?? "");
  if (!wa.size || !wb.size) return true;
  for (const w of wb) if (wa.has(w)) return true;
  return false;
}

/** Distance d'édition (Levenshtein), bornée : au-delà de `max`, renvoie max + 1. */
export function editDistance(a: string, b: string, max = 3): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]);
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Titres proches sans être identiques : une faute de frappe (« Les Misérable »), un mot en plus ou en moins
 *  (« Le Comte de Monte Cristo » / « Le Comte de Monte-Cristo, intégrale »). Sert au doute « C'est ce livre ? ». */
export function similarTitles(a: string, b: string): boolean {
  const ka = titleKey(a);
  const kb = titleKey(b);
  if (!ka || !kb || ka === kb) return ka === kb && !!ka;
  const short = Math.min(ka.length, kb.length);
  if (short >= 8 && editDistance(ka, kb, 3) <= Math.max(1, Math.floor(short / 12))) return true;
  const wa = new Set(ka.split(" ").filter((w) => w.length > 2));
  const wb = new Set(kb.split(" ").filter((w) => w.length > 2));
  if (wa.size < 2 || wb.size < 2) return false;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size) >= 0.99 && common >= 2; // l'un contient tous les mots de l'autre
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

/** Même livre ? « exact » : même ISBN ; « edition » : même titre (normalisé) et même auteur, autre édition ;
 *  « maybe » : titre proche et même auteur, à faire confirmer (« C'est ce livre ? »), jamais décidé en silence. */
export type Match = { book: Book; kind: "exact" | "edition" | "maybe" };

const sameIsbn = (a: string | null | undefined, b: string | null | undefined) => {
  const x = toIsbn13(cleanIsbn(a));
  return !!x && x === toIsbn13(cleanIsbn(b));
};

/** Les deux fiches désignent-elles le même livre (même édition ou non) ? */
export function sameBook(
  a: Pick<BookCandidate, "isbn" | "title" | "author">,
  b: Pick<BookCandidate, "isbn" | "title" | "author">,
): Match["kind"] | null {
  if (sameIsbn(a.isbn, b.isbn)) return "exact";
  const ka = titleKey(a.title);
  const kb = titleKey(b.title);
  if (!ka || !kb || !sameVolumes(a.title, b.title) || !sameAuthor(a.author, b.author)) return null;
  const prefix = ka.length > 6 && kb.length > 6 && (ka.startsWith(`${kb} `) || kb.startsWith(`${ka} `));
  if (ka === kb || prefix) return "edition";
  return similarTitles(a.title, b.title) ? "maybe" : null;
}

/**
 * Le livre est-il déjà dans la bibliothèque ? Le plus sûr d'abord : même ISBN, puis même titre et auteur
 * (autre édition, sauf numéros de tome différents : « Tomes 3 & 4 » ≠ « Tomes 5 & 6 »), puis titre proche (doute).
 */
export function findMatch(c: Pick<BookCandidate, "isbn" | "title" | "author">, books: Book[]): Match | null {
  let edition: Book | undefined;
  let maybe: Book | undefined;
  for (const b of books) {
    const kind = sameBook(c, b);
    if (kind === "exact") return { book: b, kind };
    if (kind === "edition") edition ??= b;
    if (kind === "maybe") maybe ??= b;
  }
  if (edition) return { book: edition, kind: "edition" };
  return maybe ? { book: maybe, kind: "maybe" } : null;
}

/** Même livre à coup sûr (même ISBN, ou même titre et même auteur) ; un simple titre proche n'en est pas un. */
export function findSure(c: Pick<BookCandidate, "isbn" | "title" | "author">, books: Book[]): Match | null {
  const m = findMatch(c, books);
  return m && m.kind !== "maybe" ? m : null;
}

/** Groupes de fiches qui désignent sans doute le même livre (écran « Doublons »), les plus sûrs d'abord. */
export function findDuplicates(books: Book[]): { books: Book[]; kind: Match["kind"] }[] {
  const parent = new Map<string, string>();
  const kindOf = new Map<string, Match["kind"]>();
  const root = (id: string): string => {
    const p = parent.get(id) ?? id;
    return p === id ? id : root(p);
  };
  const rank = { exact: 0, edition: 1, maybe: 2 } as const;
  // On ne compare que les fiches qui partagent un ISBN ou un mot du titre : linéaire en pratique, même à 2 000 livres.
  const byToken = new Map<string, number[]>();
  books.forEach((b, i) => {
    const key = titleKey(b.title);
    // mots du titre, titre entier (« Ça », « 1984 »), ISBN
    const tokens = new Set([...key.split(" ").filter((w) => w.length > 2), `=${key}`, `#${toIsbn13(cleanIsbn(b.isbn)) ?? ""}`]);
    tokens.delete("=");
    tokens.delete("#");
    for (const t of tokens) byToken.set(t, [...(byToken.get(t) ?? []), i]);
  });
  const pairs = new Set<string>();
  for (const ids of byToken.values()) {
    if (ids.length > 200) continue; // mot trop courant (« tome », « histoire ») : les autres mots suffisent
    for (let x = 0; x < ids.length; x++) for (let y = x + 1; y < ids.length; y++) pairs.add(`${ids[x]},${ids[y]}`);
  }
  for (const pair of pairs) {
    const [i, j] = pair.split(",").map(Number);
    {
      const kind = sameBook(books[i], books[j]);
      if (!kind) continue;
      const ra = root(books[i].id);
      const rb = root(books[j].id);
      const merged = [kindOf.get(ra), kindOf.get(rb), kind].filter(Boolean).sort((x, y) => rank[y!] - rank[x!])[0]!;
      if (ra !== rb) parent.set(rb, ra);
      kindOf.set(ra, merged);
    }
  }
  const groups = new Map<string, Book[]>();
  for (const b of books) {
    const r = root(b.id);
    if (!kindOf.has(r)) continue;
    groups.set(r, [...(groups.get(r) ?? []), b]);
  }
  return [...groups.entries()]
    .filter(([, bs]) => bs.length > 1)
    .map(([r, bs]) => ({ books: bs, kind: kindOf.get(r)! }))
    .sort((x, y) => rank[x.kind] - rank[y.kind]);
}
