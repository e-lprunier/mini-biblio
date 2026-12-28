import { ApiRefused } from "./apiFetch";
import { findMatch, normalize, sameAuthor } from "./normalize";
import { pickNext, placeholderTitle, tomeNumbers, volumeFor, type Saga } from "./series";
import type { Book, BookCandidate, SagaHit } from "./types";

/** Au plus 100 tomes par ajout. */
export const MAX_TOMES = 100;

export { isPlaceholderTome, placeholderTitle } from "./series";

/** Tomes de `from` à `to` (inclus) qui manquent, dans l'ordre ; ceux déjà présents sont sautés ; au plus MAX_TOMES. */
export function tomesToAdd(from: number, to: number, have: Iterable<number>): { indices: number[]; present: number[]; capped: boolean } {
  const owned = new Set([...have].map(Math.floor));
  const lo = Math.max(1, Math.floor(Math.min(from, to)));
  const hi = Math.floor(Math.max(from, to));
  const indices: number[] = [];
  const present: number[] = [];
  let capped = false;
  for (let n = lo; n <= hi; n++) {
    if (owned.has(n)) present.push(n);
    else if (indices.length < MAX_TOMES) indices.push(n);
    else capped = true;
  }
  return { indices, present, capped };
}

/** Pour chaque tome demandé, l'édition dont le catalogue (ou le titre) donne ce numéro ; jamais une supposition. */
export function assignTomes<T extends SagaHit>(hits: T[], saga: Pick<Saga, "key" | "author" | "tomes">, indices: number[], mine: Book[]): Map<number, T> {
  const out = new Map<number, T>();
  const taken = new Set<string>();
  for (const n of indices) {
    const pick = pickNext(hits, saga, n, (h) => !!findMatch(h, mine) || taken.has(h.isbn ?? normalize(h.title)));
    if (pick?.sure) {
      out.set(n, pick.book);
      taken.add(pick.book.isbn ?? normalize(pick.book.title));
    }
  }
  return out;
}

/** Une ligne de la liste « Ajouter les tomes » : un tome (ou un volume double, « Tomes 3 & 4 »). */
export type TomeRow = {
  /** Premier numéro couvert ; `numbers` les contient tous. */
  n: number;
  numbers: number[];
  /** Édition trouvée dans les catalogues ; null : rien trouvé, on cherchera encore tome par tome à l'ajout. */
  hit: SagaHit | null;
  /** Déjà dans la bibliothèque. `inSaga` : déjà rangé dans cette saga (rien à faire). Sinon la fiche sera rangée dans la saga. */
  mine: Book | null;
  inSaga: boolean;
  /** Peut-être déjà dans la bibliothèque (titre proche) : on demande « C'est ce livre ? ». */
  doubt: Book | null;
};

/** Liste des tomes de la saga, du tome 1 à `upTo` (au moins jusqu'au plus grand numéro trouvé, au plus MAX_TOMES),
 *  avec pour chacun l'édition trouvée et ce que la bibliothèque en a déjà. */
export function tomeRows(hits: SagaHit[], saga: Pick<Saga, "key" | "author" | "tomes" | "last">, books: Book[], upTo?: number): TomeRow[] {
  const same = hits.filter((h) => !h.author || sameAuthorOrEmpty(h.author, saga.author));
  const foundMax = Math.max(0, ...same.map((h) => volumeFor(h, saga.key) ?? 0).filter((n) => n <= 999));
  const last = Math.min(MAX_TOMES, Math.max(upTo ?? 0, Math.floor(saga.last) + 1, foundMax));
  const owned = new Map<number, { book: Book; numbers: number[] }>();
  for (const t of saga.tomes) {
    const numbers = tomeNumbers(t.book.title, t.index);
    for (const n of numbers) if (!owned.has(n)) owned.set(n, { book: t.book, numbers });
  }
  const rows: TomeRow[] = [];
  const taken = new Set<string>();
  const covered = new Set<number>();
  for (let n = 1; n <= last; n++) {
    if (covered.has(n)) continue;
    const own = owned.get(n);
    if (own) {
      const numbers = own.numbers.filter((x) => x >= n);
      numbers.forEach((x) => covered.add(x));
      rows.push({ n, numbers, hit: null, mine: own.book, inSaga: true, doubt: null });
      continue;
    }
    const pick = pickNext(same, saga, n, (h) => taken.has(h.isbn ?? normalize(h.title)));
    const hit = pick?.sure ? pick.book : null;
    if (hit) taken.add(hit.isbn ?? normalize(hit.title));
    const numbers = hit ? tomeNumbers(hit.title, n).filter((x) => x === n || (!owned.has(x) && x <= last)) : [n];
    numbers.forEach((x) => covered.add(x));
    const m = hit ? findMatch(hit, books) : null;
    rows.push({ n, numbers, hit, mine: m && m.kind !== "maybe" ? m.book : null, inSaga: false, doubt: m?.kind === "maybe" ? m.book : null });
  }
  return rows;
}

const sameAuthorOrEmpty = (a: string, b: string) => !a || !b || sameAuthor(a, b);

export type TomesProgress = {
  total: number;
  done: number;
  /** Tome en cours de recherche ou d'ajout. */
  current: number | null;
  found: number;
  placeholders: number;
  /** Recherche arrêtée (trop d'appels refusés) : les tomes restants sont créés sans les catalogues. */
  searchStopped: boolean;
};

export type AddTomesOptions = {
  saga: Pick<Saga, "key" | "name" | "author" | "tomes">;
  indices: number[];
  books: Book[];
  search: (index: number) => Promise<SagaHit[]>;
  save: (book: BookCandidate, index: number) => Promise<void>;
  onProgress?: (p: TomesProgress) => void;
  signal?: AbortSignal;
  /** Pause entre deux recherches (l'API accepte 60 appels par minute ; on reste loin en dessous). */
  gapMs?: number;
  /** Attente avant de réessayer après un refus « trop de recherches ». */
  retryMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Cherche chaque tome dans les catalogues (une recherche à la fois, chacune profitant des précédentes),
 *  puis l'ajoute ; un tome introuvable devient « {Saga} — Tome N ». S'arrête proprement si on annule. */
export async function addTomes(o: AddTomesOptions): Promise<TomesProgress> {
  const sleep = o.sleep ?? wait;
  const gap = o.gapMs ?? 1500;
  const retry = o.retryMs ?? 30_000;
  const p: TomesProgress = { total: o.indices.length, done: 0, current: null, found: 0, placeholders: 0, searchStopped: false };
  const pool: SagaHit[] = [];
  let found = new Map<number, SagaHit>();
  let searches = 0;
  const report = () => o.onProgress?.({ ...p });

  async function searchOnce(n: number): Promise<SagaHit[]> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (searches++ > 0) await sleep(gap);
        return await o.search(n);
      } catch (e) {
        if (!(e instanceof ApiRefused) || e.status !== 429) return [];
        if (attempt === 0) await sleep(retry);
      }
    }
    p.searchStopped = true;
    return [];
  }

  for (const n of o.indices) {
    if (o.signal?.aborted) break;
    p.current = n;
    report();
    if (!found.has(n) && !p.searchStopped) {
      pool.push(...(await searchOnce(n)));
      const left = o.indices.filter((i) => i >= n);
      found = new Map([...found, ...assignTomes(pool, o.saga, left.filter((i) => !found.has(i)), o.books)]);
    }
    if (o.signal?.aborted) break;
    const hit = found.get(n);
    if (hit) {
      const { volume: _v, seriesName: _s, ...book } = hit; // eslint-disable-line @typescript-eslint/no-unused-vars
      await o.save({ ...book, author: book.author || o.saga.author }, n);
      p.found++;
    } else {
      await o.save(
        { isbn: null, title: placeholderTitle(o.saga.name, n), author: o.saga.author, categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null, pageCount: null },
        n,
      );
      p.placeholders++;
    }
    p.done++;
    report();
  }
  p.current = null;
  report();
  return p;
}
