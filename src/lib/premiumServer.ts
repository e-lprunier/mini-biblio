import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isCloud } from "./supabase";
import { paymentsEnabledFrom, type PhotoQuota } from "./premium";

/* Premium côté serveur. Les tables d'abonnement et de quota ne s'écrivent qu'avec la clé service_role
   (variable SUPABASE_SERVICE_ROLE_KEY, jamais exposée au navigateur) : aucun lecteur ne peut s'accorder le Premium. */

const serviceKey = () => process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;

/** Le serveur peut-il tenir les quotas et les abonnements ? (mode cloud et clé service_role présente) */
export const premiumBackendReady = () => isCloud && Boolean(serviceKey());

let admin: SupabaseClient | null = null;
function db(): SupabaseClient {
  const key = serviceKey();
  if (!isCloud || !key) throw new Error("Premium indisponible : clé service_role absente");
  admin ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

/** Le paiement est-il allumé ? (PREMIUM_PAYMENTS_ENABLED=true, faux par défaut) */
export const paymentsEnabled = () => paymentsEnabledFrom(process.env.PREMIUM_PAYMENTS_ENABLED);

export interface PremiumStatus {
  premium: boolean;
  plan: "free" | "premium";
  status: string;
  periodEnd: string | null;
  source: "manual" | "stripe";
  hasStripe: boolean;
}

/** L'état Premium d'un lecteur (la règle est en base : private.is_premium). */
export async function premiumStatus(userId: string): Promise<PremiumStatus> {
  const { data, error } = await db().rpc("premium_status", { p_user: userId }).single<{
    premium: boolean; plan: "free" | "premium"; status: string; current_period_end: string | null; source: "manual" | "stripe"; has_stripe: boolean;
  }>();
  if (error || !data) throw new Error(`premium_status : ${error?.message ?? "vide"}`);
  return { premium: data.premium, plan: data.plan, status: data.status, periodEnd: data.current_period_end, source: data.source, hasStripe: data.has_stripe };
}

/** LA fonction « ce lecteur est-il Premium ? », à utiliser partout côté serveur. */
export async function isPremium(userId: string) {
  return (await premiumStatus(userId)).premium;
}

/** Où en est le compteur de photos (sans rien compter). */
export async function photoQuotaStatus(userId: string): Promise<PhotoQuota> {
  const { data, error } = await db().rpc("photo_quota_status", { p_user: userId }).single<PhotoQuota>();
  if (error || !data) throw new Error(`photo_quota_status : ${error?.message ?? "vide"}`);
  return data;
}

/** Réserve une photo, atomiquement en base (des appels simultanés ne dépassent jamais le quota). */
export async function photoQuotaTake(userId: string): Promise<PhotoQuota & { allowed: boolean }> {
  const { data, error } = await db().rpc("photo_quota_take", { p_user: userId }).single<PhotoQuota & { allowed: boolean }>();
  if (error || !data) throw new Error(`photo_quota_take : ${error?.message ?? "vide"}`);
  return data;
}

/** Rend une photo réservée dont la lecture a échoué. */
export async function photoQuotaGiveBack(userId: string, bucket: string) {
  const { error } = await db().rpc("photo_quota_give_back", { p_user: userId, p_bucket: bucket });
  if (error) throw new Error(`photo_quota_give_back : ${error.message}`);
}

/** Le client Stripe déjà lié à ce lecteur, s'il y en a un. */
export async function stripeCustomerOf(userId: string): Promise<string | null> {
  const { data, error } = await db().from("subscriptions").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`subscriptions : ${error.message}`);
  return (data?.stripe_customer_id as string | null) ?? null;
}

/** Écrit l'état d'un abonnement Stripe (appelé par le webhook seulement). Renvoie false si le lecteur est introuvable. */
export async function applyStripeSubscription(s: {
  userId: string | null; customer: string; subscription: string; premium: boolean; status: string; periodEnd: string | null;
}) {
  const { data, error } = await db().rpc("apply_stripe_subscription", {
    p_user: s.userId, p_customer: s.customer, p_subscription: s.subscription, p_premium: s.premium,
    p_status: s.status, p_period_end: s.periodEnd, p_event_at: new Date().toISOString(),
  });
  if (error) throw new Error(`apply_stripe_subscription : ${error.message}`);
  return data === true;
}
