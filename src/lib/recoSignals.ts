import { normalize } from "./normalize";
import type { Status } from "./types";

/* Ce que les recommandations apprennent des réactions du lecteur, sans réseau (testable, partagé page / serveur).
   - « Pas pour moi » : l'auteur, le thème ou la graine d'un livre écarté comptent moins ensuite (×0,5 par refus),
     et plus du tout après 3 refus ;
   - lassitude : un livre montré 3 jours différents sans aucune réaction descend en fin de liste ;
   - rotation : les graines (auteurs, thèmes) tournent d'un jour à l'autre au-delà des toutes premières. */

/** Ce qu'on sait d'un livre écarté (les anciens refus n'ont que la clé : ils masquent, sans plus). */
export interface Refusal {
  author?: string | null;
  categories?: string[] | null;
  source?: string | null;
  seed?: string | null;
}

export interface RecEvent {
  rec_key: string;
  event: string;
  day: string; // AAAA-MM-JJ
}

/** Catégories trop larges pour guider une recherche (souvent les grandes rubriques anglaises de Google Books). */
export const VAGUE_THEMES = new Set(
  [
    "fiction", "general", "french fiction", "literary collections", "biography & autobiography", "history", "romans", "roman",
    "livres", "social science", "political science", "business & economics", "literary criticism", "juvenile fiction",
    "young adult fiction", "language arts & disciplines", "reference", "education", "fiction in french", "litterature",
  ].map(normalize),
);
export const isVagueTheme = (c: string) => !normalize(c) || VAGUE_THEMES.has(normalize(c));

export const firstAuthor = (a: string) => a.split(/,|&| et /)[0].trim();
/** Clé d'auteur : le dernier mot du premier auteur, normalisé. */
export const authorKey = (a: string | null | undefined) => normalize(firstAuthor(a ?? "")).split(" ").pop() ?? "";

export interface RefusalCounts {
  authors: Map<string, number>;
  themes: Map<string, number>;
}

/** Compte les refus par auteur, et par thème (la graine d'un refus par thème, sinon ses catégories). */
export function countRefusals(refusals: Refusal[]): RefusalCounts {
  const authors = new Map<string, number>();
  const themes = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string) => k && m.set(k, (m.get(k) ?? 0) + 1);
  for (const r of refusals) {
    if (r.author) bump(authors, authorKey(r.author));
    if (r.source === "theme" && r.seed) bump(themes, normalize(r.seed));
    else for (const c of new Set((r.categories ?? []).map(normalize))) if (!VAGUE_THEMES.has(c)) bump(themes, c);
  }
  return { authors, themes };
}

/** ×0,5 par refus ; 0 à partir de 3 (on ne le propose plus). */
export const refusalFactor = (n: number | undefined) => (!n ? 1 : n >= 3 ? 0 : 0.5 ** n);

/** Petit hachage stable (FNV-1a) : le même jour donne le même ordre, le lendemain un autre. */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Garde les `keep` premiers (les plus forts), puis en tire `take` parmi les suivants, différents chaque jour. */
export function rotate<T>(ranked: T[], keep: number, take: number, day: string, label: (x: T) => string): T[] {
  const rest = ranked.slice(keep).sort((a, b) => hash(`${day}|${label(a)}`) - hash(`${day}|${label(b)}`));
  return [...ranked.slice(0, keep), ...rest.slice(0, take)];
}

/** Jour d'une date (AAAA-MM-JJ) décalé de n jours. */
export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Livres montrés au moins `minDays` jours différents dans les `windowDays` derniers jours, sans aucune réaction
    (ni ouverture du résumé, ni wishlist, ni refus) : ils lassent, on les montre après les autres. */
export function tiredKeys(events: RecEvent[], today: string, minDays = 3, windowDays = 21): string[] {
  const from = shiftDay(today, -windowDays);
  const shown = new Map<string, Set<string>>();
  const reacted = new Set<string>();
  for (const e of events) {
    if (e.day < from || e.day > today) continue;
    if (e.event === "affichee") {
      const days = shown.get(e.rec_key) ?? new Set<string>();
      days.add(e.day);
      shown.set(e.rec_key, days);
    } else if (e.event !== "duree") reacted.add(e.rec_key);
  }
  return [...shown].filter(([k, days]) => days.size >= minDays && !reacted.has(k)).map(([k]) => k);
}

/** Mêle deux listes (une de chaque, tour à tour), sans doublon de clé. */
export function interleave<T extends { key: string }>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    for (const x of [a[i], b[i]]) {
      if (x && !seen.has(x.key)) {
        seen.add(x.key);
        out.push(x);
      }
    }
  }
  return out;
}

/** Les livres lassants passent après les autres, dans le même ordre. */
export const tiredLast = <T extends { key: string }>(xs: T[], tired: Set<string>) => [
  ...xs.filter((x) => !tired.has(x.key)),
  ...xs.filter((x) => tired.has(x.key)),
];

/** Après un « Pas pour moi » : les cartes suivantes du même auteur, à retirer tout de suite. */
export function sameAuthorAfter<T extends { key: string; author: string }>(feed: T[], refused: T): string[] {
  const i = feed.findIndex((x) => x.key === refused.key);
  const k = authorKey(refused.author);
  if (!k) return [];
  return feed.slice(i + 1).filter((x) => authorKey(x.author) === k).map((x) => x.key);
}

/** Le jour en France (AAAA-MM-JJ) : la rotation change à minuit, heure de Paris. */
export const parisDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);

/** Variation du jour : entre ×0,75 et ×1,25, la même toute la journée pour un livre donné. Sans elle, les mêmes
    livres forts reviendraient en tête chaque jour ; avec elle, l'ordre change sans faire remonter n'importe quoi. */
export const dailyJitter = (key: string, day: string) => (day ? 0.75 + (hash(`${day}#${key}`) / 0xffffffff) * 0.5 : 1);

/** Ordonne en évitant les répétitions : chaque livre déjà retenu du même auteur coûte ×0,6, de la même raison ×0,8.
    On retient à chaque tour le meilleur score ainsi corrigé (glouton, comme le MMR du moteur nocturne). */
export function diversify<T extends { score: number }>(xs: T[], author: (x: T) => string, reason: (x: T) => string, max = xs.length): T[] {
  const left = [...xs];
  const out: T[] = [];
  const nA = new Map<string, number>();
  const nR = new Map<string, number>();
  while (left.length && out.length < max) {
    let best = 0;
    let bestScore = -Infinity;
    left.forEach((x, i) => {
      const s = x.score * 0.6 ** (nA.get(author(x)) ?? 0) * 0.8 ** (nR.get(reason(x)) ?? 0);
      if (s > bestScore) [best, bestScore] = [i, s];
    });
    const [x] = left.splice(best, 1);
    out.push(x);
    nA.set(author(x), (nA.get(author(x)) ?? 0) + 1);
    nR.set(reason(x), (nR.get(reason(x)) ?? 0) + 1);
  }
  return out;
}

/** Une relecture est un signal fort (on relit ce qu'on aime) : poids ×1,5, ou celui d'un 4★ sans note.
 *  La note de la relecture la plus récente décide : relu puis noté 2★, le livre ne pousse plus rien.
 *  Même règle que book_weight dans recos/minibiblio_recos/engine.py. */
export const REREAD_BOOST = 1.5;

/** Poids d'un livre dans les goûts : 5★ → 2.5, 4★ → 1.5, lu sans note → 0.5 ; relu → plus fort. */
export function tasteWeight(b: { status: Status; rating: number | null; reads?: number }): number {
  if ((b.reads ?? 1) >= 2 && (!b.rating || b.rating > 2.5)) return b.rating ? (b.rating - 2.5) * REREAD_BOOST : 1.5;
  if (b.rating) return Math.max(0, b.rating - 2.5);
  if (b.status === "lu" || b.status === "en_cours") return 0.5;
  if (b.status === "wishlist" || b.status === "pile") return 0.3; // une envie dit aussi quelque chose
  return 0; // « Dans ma collection » : possédé sans intention de lecture, ne dit rien des goûts
}
