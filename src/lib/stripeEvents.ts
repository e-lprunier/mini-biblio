/* Stripe, sans dépendance : vérification de la signature des webhooks et lecture d'un abonnement.
   Pur (pas de réseau, pas de secret en dur) : testé dans stripeEvents.test.ts. */
import { createHmac, timingSafeEqual } from "node:crypto";

/** Tolérance de Stripe par défaut : un événement signé il y a plus de 5 minutes est refusé (rejeu). */
export const SIGNATURE_TOLERANCE_S = 300;

/** Vérifie l'en-tête Stripe-Signature (« t=…,v1=…[,v1=…] ») : HMAC-SHA256 de « t.corps » avec le secret du webhook. */
export function verifyStripeSignature(payload: string, header: string | null, secret: string, nowS = Math.floor(Date.now() / 1000)) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!Number.isFinite(t) || signatures.length === 0) return false;
  if (Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest("hex"), "utf8");
  return signatures.some((s) => {
    const got = Buffer.from(s, "utf8");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Les champs d'un abonnement Stripe qui nous servent (le reste est ignoré). */
export interface StripeSubscription {
  id: string;
  customer: string | { id: string };
  status: string;
  current_period_end?: number | null;
  items?: { data?: { current_period_end?: number | null }[] };
  metadata?: Record<string, string>;
}

const KNOWN_STATUSES = new Set(["active", "trialing", "past_due", "canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]);

/** Ce qu'on écrit en base pour un abonnement : Premium seulement s'il est actif (ou en essai).
    Un échec de paiement (past_due, unpaid) ou une fin d'abonnement (canceled) repasse le compte en gratuit. */
export function subscriptionState(sub: StripeSubscription) {
  const status = KNOWN_STATUSES.has(sub.status) ? sub.status : "incomplete";
  // Selon la version de l'API Stripe, la fin de période est sur l'abonnement ou sur ses lignes.
  const end = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null;
  return {
    customer: typeof sub.customer === "string" ? sub.customer : sub.customer.id,
    subscription: sub.id,
    userId: sub.metadata?.user_id || null,
    premium: status === "active" || status === "trialing",
    status,
    periodEnd: end ? new Date(end * 1000).toISOString() : null,
  };
}

/** Les événements qui changent un abonnement ; on relit alors l'abonnement chez Stripe (état frais, ordre sans importance). */
export const SUBSCRIPTION_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.payment_failed",
  "invoice.paid",
]);

/** L'identifiant d'abonnement (et le lecteur, quand Stripe le donne) porté par un événement. */
export function subscriptionRef(event: { type: string; data: { object: Record<string, unknown> } }) {
  const o = event.data.object;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  const id = (v: unknown) => str(v) ?? (v && typeof v === "object" ? str((v as { id?: unknown }).id) : null);
  if (event.type === "checkout.session.completed")
    return { subscription: id(o.subscription), userId: str(o.client_reference_id) };
  if (event.type.startsWith("customer.subscription.")) return { subscription: str(o.id), userId: null };
  if (event.type.startsWith("invoice.")) {
    const parent = o.parent as { subscription_details?: { subscription?: unknown } } | undefined;
    return { subscription: id(o.subscription) ?? id(parent?.subscription_details?.subscription), userId: null };
  }
  return { subscription: null, userId: null };
}
