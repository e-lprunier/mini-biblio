import type { BookCandidate, WithLanguage } from "./types";
import { cleanIsbn, editDistance, normalize, sameBook, titleKey, toIsbn13 } from "./normalize";

/* Résultats de recherche : on regroupe les éditions d'un même livre trouvées par Google Books, la BnF et
   Open Library, puis on les classe par pertinence. Sans réseau : testé dans ranking.test.ts. */

export type Hit = BookCandidate & WithLanguage & { sources?: number };

/** Complète `a` avec ce qui lui manque dans `b`. */
export function fill(a: Hit, b?: Hit | null): Hit {
  if (!b) return a;
  const pick = <K extends keyof BookCandidate>(k: K) =>
    (Array.isArray(a[k]) ? ((a[k] as unknown[]).length ? a[k] : b[k]) : (a[k] ?? b[k])) as BookCandidate[K];
  return {
    isbn: pick("isbn"),
    title: a.title || b.title,
    author: a.author || b.author,
    categories: pick("categories"),
    summary: pick("summary"),
    // une vraie couverture (Google, Open Library par id) passe avant l'URL « au cas où » par ISBN
    coverUrl: a.coverUrl && !a.coverUrl.includes("default=false") ? a.coverUrl : (b.coverUrl ?? a.coverUrl),
    publisher: pick("publisher"),
    publishedYear: pick("publishedYear"),
    pageCount: pick("pageCount"),
    language: a.language === "fr" || b.language === "fr" ? "fr" : (a.language ?? b.language ?? null),
    sources: (a.sources ?? 1) + (b.sources ?? 1),
  };
}

/** Regroupe les résultats : même ISBN, puis même titre normalisé et même auteur (les tomes restent séparés). */
export function mergeHits(list: Hit[]): Hit[] {
  const out: Hit[] = [];
  for (const h of list) {
    if (!h.title?.trim()) continue;
    const isbn = toIsbn13(cleanIsbn(h.isbn));
    const i = out.findIndex((o) => {
      const oi = toIsbn13(cleanIsbn(o.isbn));
      if (isbn && oi) return isbn === oi || (sameBook(o, h) === "edition" && !!o.author && !!h.author);
      return sameBook(o, h) === "edition" && !!o.author && !!h.author;
    });
    if (i >= 0) out[i] = fill(out[i], h);
    else out.push({ ...h, sources: h.sources ?? 1 });
  }
  return out;
}

// Mots vides de la recherche : ils ne disent rien du livre cherché.
const STOP = new Set(["le", "la", "les", "l", "un", "une", "des", "de", "du", "d", "et", "a", "au", "aux", "en", "the", "of", "an", "and"]);

export const queryWords = (q: string) => normalize(q).split(" ").filter((w) => w && !STOP.has(w));

/** 1 = même mot ; 0,8 = début de mot (recherche partielle) ; 0,7 = faute de frappe ; 0 = absent. */
function wordMatch(q: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === q) return 1;
    if (q.length >= 3 && w.startsWith(q)) best = Math.max(best, 0.8);
    else if (/^\d+$/.test(q) || /^\d+$/.test(w)) continue; // pas de faute de frappe sur un numéro de tome
    else {
      const tol = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
      if (tol && Math.abs(w.length - q.length) <= tol && editDistance(q, w, tol) <= tol) best = Math.max(best, 0.7);
    }
  }
  return best;
}

/** Pertinence d'un résultat pour la recherche `q`. */
export function relevance(q: string, h: Hit, now = new Date().getFullYear()): number {
  const qw = queryWords(q);
  if (!qw.length) return 0;
  const titleWords = normalize(h.title).split(" ").filter(Boolean);
  const authorWords = normalize(h.author).split(" ").filter(Boolean);
  let found = 0;
  let inAuthor = 0;
  const usedForTitle: string[] = [];
  for (const w of qw) {
    const t = wordMatch(w, titleWords);
    const a = wordMatch(w, authorWords);
    if (t >= a && t > 0) {
      found += t;
      usedForTitle.push(w);
    } else if (a > 0) {
      found += a;
      inAuthor++;
    }
  }
  const coverage = found / qw.length; // les mots cherchés sont-ils dans le titre ou l'auteur ?
  // Titre exact : les mots du titre (sans le sous-titre) sont tous dans la recherche.
  const core = titleKey(h.title).split(" ").filter((w) => w && !STOP.has(w));
  const precision = core.length ? core.filter((w) => wordMatch(w, usedForTitle) > 0).length / core.length : 0;
  const recent = h.publishedYear ? Math.min(1, Math.max(0, (h.publishedYear - 1950) / (now - 1950))) : 0;
  return (
    3 * coverage +
    1.5 * precision +
    (inAuthor ? 0.5 : 0) +
    (h.language === "fr" ? 0.4 : 0) +
    0.2 * recent +
    (h.coverUrl && !h.coverUrl.includes("default=false") ? 0.3 : h.coverUrl ? 0.1 : 0) +
    (h.summary ? 0.2 : 0) +
    0.2 * Math.min(2, (h.sources ?? 1) - 1) // trouvé par plusieurs catalogues : un livre connu, pas une notice isolée
  );
}

/** Regroupe puis classe ; à pertinence égale, l'ordre des catalogues est gardé. */
export function rankHits(q: string, list: Hit[], max = 10): Hit[] {
  return mergeHits(list)
    .map((h, i) => ({ h, s: relevance(q, h) - i * 0.001 }))
    .sort((x, y) => y.s - x.s)
    .slice(0, max)
    .map((x) => x.h);
}
