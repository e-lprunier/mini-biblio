import { NextResponse, type NextRequest } from "next/server";
import { byIsbn, search } from "@/lib/sources";
import { guard } from "@/lib/apiGuard";

const MAX_QUERY = 200;

/** GET /api/livres?isbn=978…  ou  /api/livres?q=titre auteur */
export async function GET(req: NextRequest) {
  const denied = await guard(req, { name: "livres", limit: 60, windowMs: 60_000 });
  if (denied) return denied;

  const params = req.nextUrl.searchParams;
  const isbn = params.get("isbn")?.slice(0, 20);
  const q = params.get("q")?.trim().slice(0, MAX_QUERY);
  const asked = Math.trunc(Number(params.get("max") ?? 10));
  const max = Number.isFinite(asked) ? Math.min(Math.max(asked, 1), 20) : 10;
  // Réponse propre à l'utilisateur connecté : cache du navigateur seulement.
  // Les appels aux sources sont déjà mis en cache côté serveur (fetch + revalidate, voir sources.ts).
  const headers = { "Cache-Control": "private, max-age=86400" };
  if (isbn) return NextResponse.json({ book: await byIsbn(isbn) }, { headers });
  if (q) return NextResponse.json({ books: await search(q, max) }, { headers });
  return NextResponse.json({ error: "Paramètre isbn ou q requis" }, { status: 400 });
}
