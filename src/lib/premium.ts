/* Premium : les offres, les quotas de photos et leurs messages. Partagé entre le serveur et l'app (aucun secret ici).
   La règle « est Premium » elle-même vit en base (private.is_premium) ; côté serveur, on la lit avec isPremium()
   de premiumServer.ts, et nulle part ailleurs. */

export const FREE_PHOTOS = 0; // l'ajout par photo est réservé à Premium (migration 0018)
export const PREMIUM_PHOTOS = 100; // par mois civil, heure de Paris

export const PRICES = {
  monthly: { label: "3 € par mois", amount: 3, per: "mois" },
  yearly: { label: "25 € par an", amount: 25, per: "an" },
} as const;
export type PlanChoice = keyof typeof PRICES;

/** Le compteur de photos tel que le serveur le renvoie. */
export interface PhotoQuota {
  plan: "free" | "premium";
  /** « gratuit » (à vie) ou « AAAA-MM » (mois civil, heure de Paris). */
  bucket: string;
  used: number;
  quota: number;
}

/** L'état Premium d'un lecteur, tel que GET /api/premium le renvoie. */
export interface PremiumState {
  premium: boolean;
  status: string;
  periodEnd: string | null;
  source: "manual" | "stripe";
  hasStripe: boolean;
  photos: PhotoQuota | null;
  paymentsEnabled: boolean;
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 2027-01 » → « janvier » ; avec offset = 1, le mois suivant (quand le compteur revient). */
export function monthName(bucket: string, offset = 0) {
  const m = /^(\d{4})-(\d{2})$/.exec(bucket);
  if (!m) return "";
  return MONTHS[(Number(m[2]) - 1 + offset) % 12];
}

export const photosLeft = (q: PhotoQuota) => Math.max(0, q.quota - q.used);

/** Le compteur affiché sur l'onglet Photo. */
export function quotaLine(q: PhotoQuota) {
  if (q.plan === "premium") return `${Math.min(q.used, q.quota)}/${q.quota} ce mois-ci`;
  if (q.quota === 0) return "";
  const left = photosLeft(q);
  return left === 0 ? "Photos offertes utilisées" : `${left} photo${left > 1 ? "s" : ""} offerte${left > 1 ? "s" : ""} sur ${q.quota}`;
}

/** Le message quand le quota est atteint. */
export function quotaReachedMessage(q: PhotoQuota) {
  if (q.plan === "premium")
    return `Tu as utilisé tes ${q.quota} photos de ${monthName(q.bucket)}. Elles reviennent le 1er ${monthName(q.bucket, 1)}. Le scan et la recherche restent disponibles.`;
  if (q.quota === 0)
    return `L'ajout par photo est réservé aux membres Premium (${PREMIUM_PHOTOS} photos par mois). Le scan et la recherche restent gratuits.`;
  return `Tu as utilisé tes ${q.quota} photos offertes. Avec Premium, tu en as ${PREMIUM_PHOTOS} chaque mois. Le scan et la recherche restent gratuits.`;
}

/** PREMIUM_PAYMENTS_ENABLED : le paiement est éteint tant que la variable ne vaut pas exactement « true ». */
export const paymentsEnabledFrom = (value: string | undefined) => value === "true";

/** Réserve une photo, fait le travail, et rend la photo si le travail a échoué : une lecture ratée n'est pas décomptée.
    `take` doit être atomique (en base : photo_quota_take). */
export async function withPhotoQuota<T>(
  take: () => Promise<PhotoQuota & { allowed: boolean }>,
  giveBack: (bucket: string) => Promise<void>,
  work: () => Promise<{ ok: true; value: T } | { ok: false; value: T }>,
): Promise<{ refused: PhotoQuota } | { quota: PhotoQuota; value: T; counted: boolean }> {
  const t = await take();
  const quota: PhotoQuota = { plan: t.plan, bucket: t.bucket, used: t.used, quota: t.quota };
  if (!t.allowed) return { refused: quota };
  let r: { ok: boolean; value: T };
  try {
    r = await work();
  } catch (e) {
    await giveBack(t.bucket).catch(() => {});
    throw e;
  }
  if (r.ok) return { quota, value: r.value, counted: true };
  await giveBack(t.bucket).catch(() => {});
  return { quota: { ...quota, used: Math.max(0, quota.used - 1) }, value: r.value, counted: false };
}
