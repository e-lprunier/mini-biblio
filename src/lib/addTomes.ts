import { ApiRefused } from "./apiFetch";
import { findMatch, normalize } from "./normalize";
import { pickNext, placeholderTitle, type Saga } from "./series";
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
