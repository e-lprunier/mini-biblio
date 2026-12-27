import { NextResponse, type NextRequest } from "next/server";
import { recommend, seedsSummary, type SeedBook } from "@/lib/recommend";
import { guard } from "@/lib/apiGuard";
import { STATUSES, type Status } from "@/lib/types";

const STATUS_IDS = new Set<string>(STATUSES.map((s) => s.id));
const str = (x: unknown, max: number) => (typeof x === "string" ? x.slice(0, max) : "");

/** Ne garde que des champs attendus, typés et bornés : le corps vient du navigateur. */
function toSeed(raw: unknown): SeedBook | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const title = str(b.title, 300);
  // Statut inconnu : le livre est ignoré (comme avant), plutôt que compté à tort comme une envie.
  if (!title || typeof b.status !== "string" || !STATUS_IDS.has(b.status)) return null;
  const rating = typeof b.rating === "number" && b.rating >= 0.5 && b.rating <= 5 ? b.rating : null;
  return {
    title,
    author: str(b.author, 200),
    isbn: typeof b.isbn === "string" && b.isbn ? b.isbn.slice(0, 20) : null,
    categories: Array.isArray(b.categories) ? b.categories.slice(0, 8).map((c) => str(c, 100)).filter(Boolean) : [],
    status: b.status as Status,
    rating,
  };
}

/** POST /api/recommandations  { books: SeedBook[], dismissed: string[] }
    Le navigateur envoie sa bibliothèque (il l'a déjà) : pas besoin d'accès à la base ici. */
export async function POST(req: NextRequest) {
  // Jusqu'à 10 appels Google Books par requête (mis en cache 24 h côté serveur quand les goûts ne changent pas).
  // La page recalcule à chaque changement de note ou de statut : 60 par heure laisse de la marge à un usage normal.
  const denied = await guard(req, { name: "recommandations", limit: 60, windowMs: 60 * 60_000 });
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide" }, { status: 400 });
  }
  const { books: rawBooks, dismissed: rawDismissed } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const books = (Array.isArray(rawBooks) ? rawBooks.slice(0, 500) : []).map(toSeed).filter((b): b is SeedBook => !!b);
  const dismissed = (Array.isArray(rawDismissed) ? rawDismissed.slice(0, 2000) : [])
    .filter((d): d is string => typeof d === "string")
    .map((d) => d.slice(0, 200));
  const recs = await recommend(books, dismissed);
  return NextResponse.json({ recs, seeds: seedsSummary(books) });
}
