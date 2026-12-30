import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { isCloud, supabaseAs } from "./supabase";

/* Garde des routes API qui consomment des quotas externes (Google Books, BnF, Open Library).

   - En mode cloud, l'appelant doit être connecté : le jeton Supabase est vérifié auprès de Supabase Auth.
   - Limite de débit par utilisateur (ou par IP en mode local), en mémoire.
     Sur Vercel, chaque instance a sa propre mémoire : c'est un premier rempart, pas une garantie.
     La vraie limite globale se règle dans le pare-feu Vercel et dans le quota Google Cloud (voir README). */

interface Counter {
  count: number;
  reset: number;
}

const counters = new Map<string, Counter>();

/** Compte une requête ; renvoie le délai d'attente en secondes si la limite est dépassée, sinon `null`. */
function hit(key: string, limit: number, windowMs: number): number | null {
  const now = Date.now();
  if (counters.size > 10_000) {
    for (const [k, c] of counters) if (c.reset <= now) counters.delete(k);
  }
  const c = counters.get(key);
  if (!c || c.reset <= now) {
    counters.set(key, { count: 1, reset: now + windowMs });
    return null;
  }
  c.count += 1;
  return c.count > limit ? Math.ceil((c.reset - now) / 1000) : null;
}

/** IP du client. Sur Vercel, `x-real-ip` est posé par la plateforme (le client ne peut pas le choisir) ;
    `x-forwarded-for` n'est qu'un repli, falsifiable derrière un proxy qui l'allonge au lieu de le remplacer. */
function clientIp(req: NextRequest) {
  return req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnu";
}

export interface GuardOptions {
  /** Nom de la route, pour séparer les compteurs. */
  name: string;
  /** Nombre de requêtes autorisées par fenêtre. */
  limit: number;
  windowMs: number;
  /** Message affiché quand la limite est atteinte (par défaut : « Trop de requêtes… »). */
  message?: string;
}

/** Renvoie une réponse d'erreur (401 / 429) si la requête doit être refusée, sinon `null`. */
export async function guard(req: NextRequest, options: GuardOptions): Promise<NextResponse | null> {
  const r = await guardUser(req, options);
  return "denied" in r ? r.denied : null;
}

/** Comme `guard`, et renvoie aussi l'identifiant du lecteur connecté (`null` en mode local). */
export async function guardUser(
  req: NextRequest,
  { name, limit, windowMs, message }: GuardOptions,
): Promise<{ denied: NextResponse } | { userId: string | null }> {
  let who: string;
  let userId: string | null = null;
  if (isCloud) {
    const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return { denied: NextResponse.json({ error: "Connexion requise" }, { status: 401 }) };
    const { data, error } = await supabaseAs(token).auth.getUser(token);
    // Panne de Supabase Auth (réseau, 5xx) : ce n'est pas la faute de la session.
    if (error && (!error.status || error.status >= 500))
      return { denied: NextResponse.json({ error: "Service d'authentification indisponible" }, { status: 503 }) };
    if (error || !data.user) return { denied: NextResponse.json({ error: "Session invalide" }, { status: 401 }) };
    userId = data.user.id;
    who = `u:${userId}`;
  } else {
    who = `ip:${clientIp(req)}`;
  }
  const retryAfter = hit(`${name}:${who}`, limit, windowMs);
  if (retryAfter !== null) {
    return {
      denied: NextResponse.json(
        { error: message ?? "Trop de requêtes, réessaie dans un instant" },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
      ),
    };
  }
  return { userId };
}
