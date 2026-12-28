import { NextResponse, type NextRequest } from "next/server";
import { byIsbn, sagaSearch, search, seriesByIsbn } from "@/lib/sources";
import { guard } from "@/lib/apiGuard";

const MAX_QUERY = 200;
/** La recherche de saga attend la BnF jusqu'à 20 s (notices complètes). */
export const maxDuration = 30;

/** GET /api/livres?isbn=978…, /api/livres?q=titre auteur, /api/livres?saga=nom&auteur=nom&tome=2, ou /api/livres?serie=978… (saga d'une édition) */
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
  const serie = params.get("serie")?.slice(0, 20);
  if (serie) return NextResponse.json({ series: await seriesByIsbn(serie) }, { headers });
  if (q) return NextResponse.json({ books: await search(q, max) }, { headers });
  const saga = params.get("saga")?.trim().slice(0, 120);
  const author = params.get("auteur")?.trim().slice(0, 120);
  const tome = Math.trunc(Number(params.get("tome")));
  if (saga && author && tome >= 1 && tome <= 999) return NextResponse.json({ books: await sagaSearch(saga, author, tome) }, { headers });
  return NextResponse.json({ error: "Paramètre isbn, q ou saga (avec auteur et tome) requis" }, { status: 400 });
}
