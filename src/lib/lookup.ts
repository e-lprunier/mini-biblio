import type { BookCandidate } from "./types";
import { cleanIsbn } from "./normalize";

/* Recherche de métadonnées : Google Books en priorité, Open Library en secours.
   Les deux API sont gratuites et appelables directement depuis le navigateur. */

const GB = "https://www.googleapis.com/books/v1/volumes";

interface GBVolume {
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    publisher?: string;
    publishedDate?: string;
    description?: string;
    categories?: string[];
    pageCount?: number;
    industryIdentifiers?: { type: string; identifier: string }[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
  };
}

const stripHtml = (s?: string) =>
  s ? s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : null;

function gbCover(v: GBVolume["volumeInfo"]): string | null {
  const url = v?.imageLinks?.thumbnail ?? v?.imageLinks?.smallThumbnail;
  if (!url) return null;
  return url.replace(/^http:/, "https:").replace("&edge=curl", "").replace("zoom=1", "zoom=2");
}

function fromGoogle(item: GBVolume): BookCandidate | null {
  const v = item.volumeInfo;
  if (!v?.title) return null;
  const ids = v.industryIdentifiers ?? [];
  const isbn =
    cleanIsbn(ids.find((i) => i.type === "ISBN_13")?.identifier) ??
    cleanIsbn(ids.find((i) => i.type === "ISBN_10")?.identifier);
  const year = v.publishedDate ? parseInt(v.publishedDate.slice(0, 4), 10) : NaN;
  return {
    isbn,
    title: v.subtitle && v.subtitle.length < 60 ? `${v.title} — ${v.subtitle}` : v.title,
    author: (v.authors ?? []).join(", "),
    categories: v.categories ?? [],
    summary: stripHtml(v.description),
    coverUrl: gbCover(v),
    publisher: v.publisher ?? null,
    publishedYear: Number.isFinite(year) ? year : null,
    pageCount: v.pageCount ?? null,
  };
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

interface OLBook {
  title?: string;
  subtitle?: string;
  authors?: { name: string }[];
  publishers?: { name: string }[];
  publish_date?: string;
  number_of_pages?: number;
  subjects?: { name: string }[];
  cover?: { large?: string; medium?: string };
  excerpts?: { text: string }[];
}

async function openLibraryByIsbn(isbn: string): Promise<BookCandidate | null> {
  const data = await getJson<Record<string, OLBook>>(
    `https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`,
  );
  const b = data?.[`ISBN:${isbn}`];
  if (!b?.title) return null;
  const year = b.publish_date?.match(/\d{4}/)?.[0];
  return {
    isbn,
    title: b.title,
    author: (b.authors ?? []).map((a) => a.name).join(", "),
    categories: (b.subjects ?? []).slice(0, 5).map((s) => s.name),
    summary: b.excerpts?.[0]?.text ?? null,
    coverUrl: b.cover?.large ?? b.cover?.medium ?? null,
    publisher: b.publishers?.[0]?.name ?? null,
    publishedYear: year ? Number(year) : null,
    pageCount: b.number_of_pages ?? null,
  };
}

/** Complète un résultat incomplet (pas de couverture, pas de résumé…). */
function merge(a: BookCandidate, b: BookCandidate | null): BookCandidate {
  if (!b) return a;
  return {
    isbn: a.isbn ?? b.isbn,
    title: a.title || b.title,
    author: a.author || b.author,
    categories: a.categories.length ? a.categories : b.categories,
    summary: a.summary ?? b.summary,
    coverUrl: a.coverUrl ?? b.coverUrl,
    publisher: a.publisher ?? b.publisher,
    publishedYear: a.publishedYear ?? b.publishedYear,
    pageCount: a.pageCount ?? b.pageCount,
  };
}

export async function lookupIsbn(raw: string): Promise<BookCandidate | null> {
  const isbn = cleanIsbn(raw);
  if (!isbn) return null;
  const [gb, ol] = await Promise.all([
    getJson<{ items?: GBVolume[] }>(`${GB}?q=isbn:${isbn}`),
    openLibraryByIsbn(isbn),
  ]);
  const g = gb?.items?.map(fromGoogle).find(Boolean) ?? null;
  if (g) return merge({ ...g, isbn }, ol);
  return ol;
}

export async function searchBooks(query: string, max = 8): Promise<BookCandidate[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const asIsbn = cleanIsbn(q);
  if (asIsbn && /^\d/.test(q)) {
    const one = await lookupIsbn(asIsbn);
    return one ? [one] : [];
  }
  const data = await getJson<{ items?: GBVolume[] }>(
    `${GB}?q=${encodeURIComponent(q)}&maxResults=${max}&printType=books`,
  );
  const seen = new Set<string>();
  return (data?.items ?? [])
    .map(fromGoogle)
    .filter((b): b is BookCandidate => !!b)
    .filter((b) => {
      const k = `${b.title}|${b.author}`.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}
