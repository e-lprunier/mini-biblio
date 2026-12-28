"use client";

/** Recherche du tome suivant d'une saga, mise en cache une semaine sur l'appareil. */
import { useEffect, useState } from "react";
import type { Book, BookCandidate } from "./types";
import { searchBooks, searchSaga } from "./lookup";
import { ApiRefused } from "./apiFetch";
import { findMatch, normalize } from "./normalize";
import { pickNext, pickTome, type Saga } from "./series";

// v2 : recherche par auteur + saga et séries des catalogues (les résultats v1 sont recherchés à nouveau)
const KEY = "mini-biblio:sagas:v2";
const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** Recherches au plus par visite de la page, pour ménager l'API. */
const MAX_CHECKS = 8;

/** `sure: false` : livre du même auteur paru depuis, proposé avec « Est-ce la suite ? ».
 *  `refused` : titres que le lecteur a déjà écartés pour cette saga. */
export type NextTome = { index: number; book: BookCandidate | null; at: number; sure?: boolean; refused?: string[] };
type Cache = Record<string, NextTome>;

function read(): Cache {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}
function write(c: Cache) {
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* stockage plein ou indisponible */
  }
}

export const nextIndex = (s: Pick<Saga, "last">) => Math.floor(s.last) + 1;

/** Résultat en cache encore valable pour cette saga (même dernier tome) : une semaine pour un tome trouvé,
 *  un jour pour une supposition ou un « non trouvé » (un catalogue lent ou en panne ne doit pas compter une semaine). */
export function cachedNext(s: Pick<Saga, "key" | "last">): NextTome | undefined {
  const c = read()[s.key];
  const ttl = c?.book && c.sure !== false ? WEEK : DAY;
  return c && c.index === nextIndex(s) && Date.now() - c.at < ttl ? c : undefined;
}

/** Le lecteur répond « Non » à « Est-ce la suite ? » : ce titre ne sera plus proposé pour cette saga. */
export function refuseGuess(s: Pick<Saga, "key" | "last">, title: string): NextTome {
  const c = read()[s.key];
  const r: NextTome = { index: nextIndex(s), book: null, at: Date.now(), refused: [...(c?.refused ?? []), normalize(title)] };
  write({ ...read(), [s.key]: r });
  return r;
}

async function findNext(s: Saga, books: Book[], refused: string[]): Promise<{ book: BookCandidate; sure: boolean } | null> {
  const index = nextIndex(s);
  const skip = (h: BookCandidate) => refused.includes(normalize(h.title)) || !!findMatch(h, books);
  const pick = pickNext(await searchSaga(s.name, s.author, index), s, index, skip);
  if (pick?.sure) {
    const { volume: _v, seriesName: _n, ...book } = pick.book; // eslint-disable-line @typescript-eslint/no-unused-vars
    // Notice titrée du seul nom de la saga (« Naruto ») : on nomme le tome comme dans l'app.
    if (normalize(book.title) === s.key) book.title = `${s.name} - Tome ${index}`;
    return { book, sure: true };
  }
  // Ancienne recherche par titre (« Saga tome N »), au cas où le tome n'est connu que sous ce nom.
  const surname = s.author.split(/[,;]/)[0].trim().split(" ").pop() ?? "";
  const hit = pickTome(await searchBooks(`${s.name} tome ${index} ${surname}`, 10), s, index);
  if (hit && !skip(hit)) return { book: hit, sure: true };
  if (!pick) return null;
  const { volume: _v, seriesName: _n, ...book } = pick.book; // eslint-disable-line @typescript-eslint/no-unused-vars
  return { book, sure: false };
}

/** Tome suivant de chaque saga en cours : en cache, ou cherché (quelques-unes par visite). */
export function useNextTomes(sagas: Saga[], books: Book[] = []): Record<string, NextTome | "recherche"> {
  const [state, setState] = useState<Record<string, NextTome | "recherche">>({});
  const todo = sagas.filter((s) => s.ongoing).map((s) => `${s.key}:${s.last}`).join("|");

  useEffect(() => {
    let alive = true;
    const ongoing = sagas.filter((s) => s.ongoing);
    const initial: Record<string, NextTome | "recherche"> = {};
    const missing: Saga[] = [];
    for (const s of ongoing) {
      const c = cachedNext(s);
      if (c) initial[s.key] = c;
      else if (missing.length < MAX_CHECKS) {
        missing.push(s);
        initial[s.key] = "recherche";
      }
    }
    setState(initial); // eslint-disable-line react-hooks/set-state-in-effect -- état dérivé du cache local, puis complété par les recherches
    (async () => {
      for (const s of missing) {
        const refused = read()[s.key]?.refused ?? [];
        let found: Awaited<ReturnType<typeof findNext>> = null;
        try {
          found = await findNext(s, books, refused);
        } catch (e) {
          if (e instanceof ApiRefused) break; // limite atteinte ou session expirée : on réessaiera plus tard
        }
        const r: NextTome = { index: nextIndex(s), book: found?.book ?? null, sure: found?.sure, at: Date.now(), refused };
        write({ ...read(), [s.key]: r });
        if (!alive) return;
        setState((x) => ({ ...x, [s.key]: r }));
      }
      if (alive) setState((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== "recherche")));
    })();
    return () => {
      alive = false;
    };
    // `todo` résume les sagas en cours et leur dernier tome : on ne relance que s'il change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todo]);

  return state;
}

/** Tomes suivants déjà trouvés et sortis (cache seulement, aucune recherche). */
export function availableFromCache(sagas: Saga[]): { saga: Saga; next: NextTome }[] {
  const year = new Date().getFullYear();
  return sagas
    .filter((s) => s.ongoing)
    .map((s) => ({ saga: s, next: cachedNext(s) }))
    .filter((x): x is { saga: Saga; next: NextTome } => !!x.next?.book && x.next.sure !== false && (x.next.book.publishedYear ?? 0) <= year);
}
