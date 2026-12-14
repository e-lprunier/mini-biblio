import type { NewBook, Status } from "./types";
import { searchBooks } from "./lookup";
import { normalize } from "./normalize";

/** Format de l'ancienne version Flask (data/<user>/books.json). */
interface LegacyBook {
  title: string;
  author?: string;
  status?: "a_acheter" | "achete" | "lu";
  rating?: number;
  summary?: string;
  created_at?: string;
}

const STATUS_MAP: Record<string, { status: Status; owned: boolean }> = {
  a_acheter: { status: "wishlist", owned: false },
  achete: { status: "pile", owned: true },
  lu: { status: "lu", owned: true },
};

export function parseLegacy(json: string): LegacyBook[] {
  const data = JSON.parse(json);
  if (!Array.isArray(data)) throw new Error("Le fichier doit contenir une liste de livres.");
  return data.filter((b) => b && typeof b.title === "string" && b.title.trim());
}

/** Convertit un ancien livre et complète ses infos (ISBN, couverture, résumé) via Google Books. */
export async function convertLegacy(b: LegacyBook): Promise<NewBook> {
  const s = STATUS_MAP[b.status ?? "a_acheter"] ?? STATUS_MAP.a_acheter;
  const base: NewBook = {
    isbn: null,
    title: b.title.trim(),
    author: (b.author ?? "").trim(),
    categories: [],
    summary: b.summary?.trim() || null,
    coverUrl: null,
    publisher: null,
    publishedYear: null,
    pageCount: null,
    status: s.status,
    owned: s.owned,
    rating: b.rating ? Math.round(b.rating * 2) / 2 : null,
    createdAt: b.created_at ? new Date(b.created_at).toISOString() : undefined,
  };
  try {
    const results = await searchBooks(`intitle:${b.title} ${b.author ? `inauthor:${b.author}` : ""}`, 5);
    const t = normalize(b.title);
    const hit = results.find((r) => normalize(r.title).startsWith(t) || t.startsWith(normalize(r.title)));
    if (hit) {
      return {
        ...base,
        isbn: hit.isbn,
        author: base.author || hit.author,
        categories: hit.categories,
        summary: base.summary ?? hit.summary,
        coverUrl: hit.coverUrl,
        publisher: hit.publisher,
        publishedYear: hit.publishedYear,
        pageCount: hit.pageCount,
      };
    }
  } catch {
    /* on garde le livre sans enrichissement */
  }
  return base;
}
