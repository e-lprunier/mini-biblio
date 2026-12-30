import { NextResponse, type NextRequest } from "next/server";
import { guardUser } from "@/lib/apiGuard";
import { isPremium, premiumBackendReady, stripeCustomerOf } from "@/lib/premiumServer";
import { createCheckout, priceId, stripeReady } from "@/lib/stripeServer";

/* POST /api/premium/checkout  { plan: "monthly" | "yearly" } → { url } de la page de paiement Stripe.
   Éteint tant que PREMIUM_PAYMENTS_ENABLED ne vaut pas « true ». Le compte ne passe Premium qu'à la réception du webhook. */
export async function POST(req: NextRequest) {
  const g = await guardUser(req, { name: "premium-paiement", limit: 5, windowMs: 60_000 });
  if ("denied" in g) return g.denied;
  const ready = stripeReady();
  if (!ready.ok || !premiumBackendReady() || !g.userId)
    return NextResponse.json({ error: ready.ok ? "Le paiement n'est pas configuré." : ready.reason }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { plan?: unknown } | null;
  const plan = body?.plan === "yearly" ? "yearly" : body?.plan === "monthly" ? "monthly" : null;
  const price = plan && priceId(plan);
  if (!plan || !price) return NextResponse.json({ error: "Formule inconnue." }, { status: 400 });
  try {
    if (await isPremium(g.userId)) return NextResponse.json({ error: "Tu es déjà Premium." }, { status: 409 });
    const url = await createCheckout(ready.key, { userId: g.userId, price, customer: await stripeCustomerOf(g.userId), origin: req.nextUrl.origin });
    return NextResponse.json({ url });
  } catch {
    return NextResponse.json({ error: "Le paiement est indisponible. Réessaie dans un instant." }, { status: 502 });
  }
}
