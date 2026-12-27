import type { BookCandidate } from "./types";
import { cleanIsbn } from "./normalize";
import { apiFetch } from "./apiFetch";

/* Côté navigateur : on interroge notre propre API (/api/livres),
   qui combine Google Books, la BnF et Open Library côté serveur. */

export async function lookupIsbn(raw: string): Promise<BookCandidate | null> {
  const isbn = cleanIsbn(raw);
  if (!isbn) return null;
  try {
    const r = await apiFetch(`/api/livres?isbn=${isbn}`);
    return r.ok ? ((await r.json()).book as BookCandidate | null) : null;
  } catch {
    return null;
  }
}

export async function searchBooks(query: string, max = 8): Promise<BookCandidate[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const asIsbn = cleanIsbn(q);
  if (asIsbn && /^\d/.test(q)) {
    const one = await lookupIsbn(asIsbn);
    return one ? [one] : [];
  }
  try {
    const r = await apiFetch(`/api/livres?q=${encodeURIComponent(q)}&max=${max}`);
    return r.ok ? ((await r.json()).books as BookCandidate[]) : [];
  } catch {
    return [];
  }
}
