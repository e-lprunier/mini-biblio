import type { BookCandidate, SagaHit } from "./types";
import { cleanIsbn } from "./normalize";
import { apiFetch, ApiRefused, isRefusal } from "./apiFetch";

/* Côté navigateur : on interroge notre propre API (/api/livres),
   qui combine Google Books, la BnF et Open Library côté serveur.
   Un refus de l'API (401, 429) lève `ApiRefused` ; une panne réseau donne simplement « rien trouvé ». */

async function getJson(url: string, signal?: AbortSignal): Promise<Record<string, unknown> | null> {
  let r: Response;
  try {
    r = await apiFetch(url, { signal });
  } catch (e) {
    if (signal?.aborted) throw e; // annulé : ce n'est pas « rien trouvé », l'appelant ne doit pas le mémoriser
    return null;
  }
  if (isRefusal(r)) throw new ApiRefused(r.status);
  return r.ok ? r.json().catch(() => null) : null;
}

export async function lookupIsbn(raw: string, signal?: AbortSignal): Promise<BookCandidate | null> {
  const isbn = cleanIsbn(raw);
  if (!isbn) return null;
  const data = await getJson(`/api/livres?isbn=${isbn}`, signal);
  return (data?.book as BookCandidate | null) ?? null;
}

export async function searchBooks(query: string, max = 8): Promise<BookCandidate[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const asIsbn = cleanIsbn(q);
  if (asIsbn && /^\d/.test(q)) {
    const one = await lookupIsbn(asIsbn);
    return one ? [one] : [];
  }
  const data = await getJson(`/api/livres?q=${encodeURIComponent(q)}&max=${max}`);
  return (data?.books as BookCandidate[] | undefined) ?? [];
}

/** Saga et numéro de tome d'une édition selon les catalogues (BnF, Google Books), ou null. */
export async function lookupSeries(raw: string, signal?: AbortSignal): Promise<{ name: string; index: number; source: string } | null> {
  const isbn = cleanIsbn(raw);
  if (!isbn) return null;
  const data = await getJson(`/api/livres?serie=${isbn}`, signal);
  return (data?.series as { name: string; index: number; source: string } | null) ?? null;
}

/** Livres d'une saga (auteur + nom de saga), avec le numéro de tome quand un catalogue le donne. */
export async function searchSaga(name: string, author: string, index: number): Promise<SagaHit[]> {
  const p = new URLSearchParams({ saga: name, auteur: author, tome: String(index) });
  const data = await getJson(`/api/livres?${p}`);
  return (data?.books as SagaHit[] | undefined) ?? [];
}
