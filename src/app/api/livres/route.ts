import { NextResponse, type NextRequest } from "next/server";
import { byIsbn, search } from "@/lib/sources";

/** GET /api/livres?isbn=978…  ou  /api/livres?q=titre auteur */
export async function GET(req: NextRequest) {
  const isbn = req.nextUrl.searchParams.get("isbn");
  const q = req.nextUrl.searchParams.get("q");
  const max = Math.min(Number(req.nextUrl.searchParams.get("max") ?? 10) || 10, 20);
  const headers = { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" };
  if (isbn) return NextResponse.json({ book: await byIsbn(isbn) }, { headers });
  if (q) return NextResponse.json({ books: await search(q, max) }, { headers });
  return NextResponse.json({ error: "Paramètre isbn ou q requis" }, { status: 400 });
}
