import { NextResponse, type NextRequest } from "next/server";
import { applyStripeSubscription, premiumBackendReady } from "@/lib/premiumServer";
import { fetchSubscription, stripeReady } from "@/lib/stripeServer";
import { SUBSCRIPTION_EVENTS, subscriptionRef, subscriptionState, verifyStripeSignature } from "@/lib/stripeEvents";

/* POST /api/premium/webhook : Stripe prévient d'un changement d'abonnement.
   SEULE source de vérité des abonnements payés : la signature est vérifiée (STRIPE_WEBHOOK_SECRET), puis l'abonnement
   est relu chez Stripe (état frais, l'ordre d'arrivée des événements n'importe pas) et écrit en base.
   Actif → Premium ; fin d'abonnement, échec de paiement → gratuit. Une erreur renvoie 500 : Stripe réessaie. */
export async function POST(req: NextRequest) {
  const ready = stripeReady();
  const secret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
  if (!ready.ok || !secret || !premiumBackendReady()) return NextResponse.json({ error: "Paiement éteint" }, { status: 503 });

  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), secret))
    return NextResponse.json({ error: "Signature invalide" }, { status: 400 });

  let event: { type: string; data: { object: Record<string, unknown> } };
  try {
    event = JSON.parse(payload);
  } catch {
    return NextResponse.json({ error: "Corps illisible" }, { status: 400 });
  }
  if (!SUBSCRIPTION_EVENTS.has(event.type)) return NextResponse.json({ received: true });
  const ref = subscriptionRef(event);
  if (!ref.subscription) return NextResponse.json({ received: true });

  try {
    const state = subscriptionState(await fetchSubscription(ready.key, ref.subscription));
    const applied = await applyStripeSubscription({ ...state, userId: ref.userId ?? state.userId });
    return NextResponse.json({ received: true, applied });
  } catch {
    return NextResponse.json({ error: "Échec temporaire" }, { status: 500 });
  }
}
