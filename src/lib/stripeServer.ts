import "server-only";
import { paymentsEnabled } from "./premiumServer";
import type { PlanChoice } from "./premium";
import type { StripeSubscription } from "./stripeEvents";

/* Appels à l'API Stripe (sans dépendance). Éteint tant que PREMIUM_PAYMENTS_ENABLED ne vaut pas « true ».
   Clés de TEST seulement (sk_test_…) tant que PREMIUM_LIVE ne vaut pas « true » : voir la procédure de lancement du README. */

export type StripeReady = { ok: true; key: string } | { ok: false; reason: string };

export function stripeReady(): StripeReady {
  if (!paymentsEnabled()) return { ok: false, reason: "Le paiement n'est pas encore ouvert." };
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!key) return { ok: false, reason: "Le paiement n'est pas configuré." };
  if (!key.startsWith("sk_test_") && process.env.PREMIUM_LIVE !== "true")
    return { ok: false, reason: "Le paiement réel n'est pas encore ouvert." };
  return { ok: true, key };
}

export const priceId = (plan: PlanChoice) =>
  (plan === "yearly" ? process.env.STRIPE_PRICE_YEARLY : process.env.STRIPE_PRICE_MONTHLY) || null;

async function stripe<T>(key: string, method: "GET" | "POST", path: string, params?: Record<string, string>): Promise<T> {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: params ? new URLSearchParams(params).toString() : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${path} : ${res.status} ${data.error?.message ?? ""}`.trim());
  return data;
}

/** Page de paiement Stripe pour un abonnement mensuel ou annuel. */
export async function createCheckout(key: string, o: { userId: string; price: string; customer: string | null; origin: string }) {
  const params: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": o.price,
    "line_items[0][quantity]": "1",
    client_reference_id: o.userId,
    "subscription_data[metadata][user_id]": o.userId,
    "metadata[user_id]": o.userId,
    success_url: `${o.origin}/premium?merci=1`,
    cancel_url: `${o.origin}/premium`,
    locale: "fr",
  };
  if (o.customer) params.customer = o.customer;
  return (await stripe<{ url: string }>(key, "POST", "checkout/sessions", params)).url;
}

/** Portail client Stripe : changer de carte, de formule, résilier. */
export async function createPortal(key: string, customer: string, origin: string) {
  return (await stripe<{ url: string }>(key, "POST", "billing_portal/sessions", { customer, return_url: `${origin}/premium` })).url;
}

export async function fetchSubscription(key: string, id: string) {
  return stripe<StripeSubscription>(key, "GET", `subscriptions/${encodeURIComponent(id)}`);
}
