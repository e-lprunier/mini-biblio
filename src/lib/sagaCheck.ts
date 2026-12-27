"use client";

/** Recherche du tome suivant d'une saga, mise en cache une semaine sur l'appareil. */
import { useEffect, useState } from "react";
import type { BookCandidate } from "./types";
import { searchBooks } from "./lookup";
import { ApiRefused } from "./apiFetch";
import { pickTome, type Saga } from "./series";

const KEY = "mini-biblio:sagas:v1";
const WEEK = 7 * 86_400_000;
/** Recherches au plus par visite de la page, pour ménager l'API. */
const MAX_CHECKS = 8;

export type NextTome = { index: number; book: BookCandidate | null; at: number };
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

/** Résultat en cache encore valable pour cette saga (même dernier tome, moins d'une semaine). */
export function cachedNext(s: Pick<Saga, "key" | "last">): NextTome | undefined {
  const c = read()[s.key];
  return c && c.index === nextIndex(s) && Date.now() - c.at < WEEK ? c : undefined;
}

async function findNext(s: Saga): Promise<BookCandidate | null> {
  const index = nextIndex(s);
  const surname = s.author.split(/[,;]/)[0].trim().split(" ").pop() ?? "";
  for (const q of [`${s.name} tome ${index} ${surname}`, `${s.name} ${index}`]) {
    const hit = pickTome(await searchBooks(q, 10), s, index);
    if (hit) return hit;
  }
  return null;
}

/** Tome suivant de chaque saga en cours : en cache, ou cherché (quelques-unes par visite). */
export function useNextTomes(sagas: Saga[]): Record<string, NextTome | "recherche"> {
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
        let book: BookCandidate | null = null;
        try {
          book = await findNext(s);
        } catch (e) {
          if (e instanceof ApiRefused) break; // limite atteinte ou session expirée : on réessaiera plus tard
        }
        const r: NextTome = { index: nextIndex(s), book, at: Date.now() };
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
    .filter((x): x is { saga: Saga; next: NextTome } => !!x.next?.book && (x.next.book.publishedYear ?? 0) <= year);
}
