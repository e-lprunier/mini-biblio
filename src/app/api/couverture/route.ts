import { NextResponse, type NextRequest } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { guardUser } from "@/lib/apiGuard";
import { byIsbn, search } from "@/lib/sources";
import { cleanIsbn } from "@/lib/normalize";
import { readCover, type CoverReadResult } from "@/lib/coverReader";
import { photoModelFrom } from "@/lib/photoModels";
import { quotaReachedMessage, withPhotoQuota, type PhotoQuota } from "@/lib/premium";
import { isCloud } from "@/lib/supabase";
import { photoQuotaGiveBack, photoQuotaTake, premiumBackendReady } from "@/lib/premiumServer";
import type { BookCandidate } from "@/lib/types";

/* POST /api/couverture  { image: "<JPEG en base64>" }
   Claude lit la photo (couverture, dos ou page de titre) ; on cherche ensuite le livre dans nos catalogues.
   La photo n'est ni enregistrée ni journalisée ici. Service payant :
   - quota tenu en base : réservé à Premium, 100 par mois civil (aucune sans Premium) (réservé avant l'appel, atomiquement,
     et rendu si la lecture échoue) ;
   - plus les limites anti-abus par minute et par jour, en mémoire. */

const MAX_BASE64 = 2_000_000; // ≈ 1,5 Mo de JPEG ; l'app envoie une image réduite (~150 Ko)
const NOT_ENABLED = "L'identification par photo n'est pas activée sur ce site.";

type Outcome = { response: NextResponse } | { result: CoverReadResult };

export async function POST(req: NextRequest) {
  const g =
    (await guardUser(req, { name: "couverture", limit: 6, windowMs: 60_000, message: "Trop de photos d'un coup : attends une minute." }));
  if ("denied" in g) return g.denied;
  const day = await guardUser(req, {
    name: "couverture-jour",
    limit: 30,
    windowMs: 86_400_000,
    message: "Tu as identifié 30 livres par photo aujourd'hui : c'est la limite. Le scan et la recherche restent disponibles.",
  });
  if ("denied" in day) return day.denied;

  // En ligne, il faut la clé Claude ET la clé serveur Supabase (qui tient le compteur). En local : la clé Claude seule.
  if (!process.env.ANTHROPIC_API_KEY || (isCloud && (!premiumBackendReady() || !g.userId)))
    return NextResponse.json({ error: NOT_ENABLED }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { image?: unknown } | null;
  const image = typeof body?.image === "string" ? body.image : "";
  if (!image || image.length > MAX_BASE64 || !/^[A-Za-z0-9+/]+=*$/.test(image))
    return NextResponse.json({ error: "Photo illisible ou trop lourde." }, { status: 400 });

  const model = photoModelFrom(process.env.COUVERTURE_MODEL);
  const call = async (): Promise<{ ok: boolean; value: Outcome }> => {
    try {
      const client = new Anthropic({ maxRetries: 1, timeout: 45_000 });
      const result = await readCover(client, model, image);
      // Refus ou réponse hors format : la photo n'est pas décomptée.
      return { ok: result.read !== null, value: { result } };
    } catch (e) {
      return { ok: false, value: { response: claudeError(e) } };
    }
  };

  let outcome: Outcome;
  let quota: PhotoQuota | null = null;
  if (isCloud) {
    const userId = g.userId!;
    let r: Awaited<ReturnType<typeof withPhotoQuota<Outcome>>>;
    try {
      r = await withPhotoQuota(() => photoQuotaTake(userId), (bucket) => photoQuotaGiveBack(userId, bucket), async () => {
        const c = await call();
        return c.ok ? { ok: true as const, value: c.value } : { ok: false as const, value: c.value };
      });
    } catch {
      return NextResponse.json({ error: "Le compteur de photos est indisponible. Réessaie dans un instant." }, { status: 503 });
    }
    if ("refused" in r)
      return NextResponse.json(
        { error: quotaReachedMessage(r.refused), quota: r.refused, paywall: r.refused.plan === "free" },
        { status: 403 },
      );
    outcome = r.value;
    quota = r.quota;
  } else {
    outcome = (await call()).value;
  }

  if ("response" in outcome) return outcome.response;
  const read = outcome.result.read;
  if (!read?.found || (!read.title && !read.isbn)) return NextResponse.json({ read: null, books: [], quota });

  const isbn = cleanIsbn(read.isbn);
  const [exact, found] = await Promise.all([
    isbn ? byIsbn(isbn) : Promise.resolve(null),
    read.title ? search(`${read.title} ${read.author}`.trim(), 6) : Promise.resolve([] as BookCandidate[]),
  ]);
  const books = exact ? [exact, ...found.filter((b) => b.isbn !== exact.isbn)] : found;
  return NextResponse.json({ read: { title: read.title, author: read.author, isbn }, books: books.slice(0, 6), quota });
}

function claudeError(e: unknown) {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError)
    return NextResponse.json({ error: NOT_ENABLED }, { status: 503 });
  if (e instanceof Anthropic.RateLimitError)
    return NextResponse.json({ error: "Le service de lecture des photos est saturé : réessaie dans une minute." }, { status: 503 });
  if (e instanceof Anthropic.BadRequestError)
    return NextResponse.json({ error: "Cette photo n'a pas pu être lue. Essaie avec une autre." }, { status: 400 });
  return NextResponse.json({ error: "La lecture de la photo a échoué. Réessaie dans un instant." }, { status: 502 });
}
