import { NextResponse, type NextRequest } from "next/server";
import { recommend, seedsSummary, type SeedBook } from "@/lib/recommend";

/** POST /api/recommandations  { books: SeedBook[], dismissed: string[] }
    Le navigateur envoie sa bibliothèque (il l'a déjà) : pas besoin d'accès à la base ici. */
export async function POST(req: NextRequest) {
  let body: { books?: SeedBook[]; dismissed?: string[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }
  const books = (body.books ?? []).slice(0, 500).map((b) => ({
    title: String(b.title ?? ""),
    author: String(b.author ?? ""),
    isbn: b.isbn ? String(b.isbn) : null,
    categories: Array.isArray(b.categories) ? b.categories.slice(0, 8).map(String) : [],
    status: b.status,
    rating: typeof b.rating === "number" ? b.rating : null,
  })) as SeedBook[];
  const dismissed = (body.dismissed ?? []).slice(0, 2000).map(String);
  const recs = await recommend(books, dismissed);
  return NextResponse.json({ recs, seeds: seedsSummary(books) });
}
