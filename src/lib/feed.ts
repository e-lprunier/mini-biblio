import type { FeedItem } from "./friends";

/** Plusieurs événements du même ami, du même type, le même jour : une seule carte (« Julie a ajouté 3 livres »). */
export type FeedGroup = { key: string; kind: FeedItem["kind"]; username: string; items: FeedItem[] };
export type FeedDay = { day: string; label: string; groups: FeedGroup[] };

/** Jour local (AAAA-MM-JJ) d'une date ISO. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** « Aujourd'hui », « Hier », puis « lundi 22 décembre » (avec l'année si ce n'est pas l'année en cours). */
export function dayLabel(day: string, now = new Date()): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.round((today.getTime() - date.getTime()) / 86_400_000);
  if (diff === 0) return "Aujourd'hui";
  if (diff === 1) return "Hier";
  return date.toLocaleDateString("fr-FR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(y !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/** Fil (du plus récent au plus ancien) → jours → cartes, chaque carte à la place de son événement le plus récent. */
export function groupFeed(items: FeedItem[], now = new Date()): FeedDay[] {
  const days: FeedDay[] = [];
  const groups = new Map<string, FeedGroup>();
  for (const it of items) {
    const day = localDay(it.createdAt);
    let d = days.find((x) => x.day === day);
    if (!d) {
      d = { day, label: dayLabel(day, now), groups: [] };
      days.push(d);
    }
    const key = `${day}|${it.username}|${it.kind}`;
    const g = groups.get(key);
    if (g) g.items.push(it);
    else {
      const ng: FeedGroup = { key, kind: it.kind, username: it.username, items: [it] };
      groups.set(key, ng);
      d.groups.push(ng);
    }
  }
  return days;
}

const PLURAL: Record<FeedItem["kind"], (n: number) => string> = {
  ajoute: (n) => (n > 1 ? `a ajouté ${n} livres` : "a ajouté un livre"),
  wishlist: (n) => (n > 1 ? `a ajouté ${n} livres à sa wishlist` : "a ajouté à sa wishlist"),
  commence: (n) => (n > 1 ? `a commencé ${n} livres` : "a commencé"),
  termine: (n) => (n > 1 ? `a terminé ${n} livres` : "a terminé"),
  relu: (n) => (n > 1 ? `a relu ${n} livres` : "a relu"),
  premium: () => "est maintenant Premium",
};

/** Verbe d'une carte du fil, accordé au nombre de livres. */
export const feedVerb = (kind: FeedItem["kind"], n: number) => PLURAL[kind](n);
