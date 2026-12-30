import { NextResponse, type NextRequest } from "next/server";
import { guardUser } from "@/lib/apiGuard";
import { premiumBackendReady, stripeCustomerOf } from "@/lib/premiumServer";
import { createPortal, stripeReady } from "@/lib/stripeServer";

/* POST /api/premium/portal → { url } du portail client Stripe (carte, formule, résiliation). */
export async function POST(req: NextRequest) {
  const g = await guardUser(req, { name: "premium-portail", limit: 5, windowMs: 60_000 });
  if ("denied" in g) return g.denied;
  const ready = stripeReady();
  if (!ready.ok || !premiumBackendReady() || !g.userId)
    return NextResponse.json({ error: ready.ok ? "Le paiement n'est pas configuré." : ready.reason }, { status: 503 });
  try {
    const customer = await stripeCustomerOf(g.userId);
    if (!customer) return NextResponse.json({ error: "Aucun abonnement à gérer." }, { status: 404 });
    return NextResponse.json({ url: await createPortal(ready.key, customer, req.nextUrl.origin) });
  } catch {
    return NextResponse.json({ error: "Le portail est indisponible. Réessaie dans un instant." }, { status: 502 });
  }
}
