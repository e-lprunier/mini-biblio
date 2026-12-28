import "server-only";
import type { Book, BookCandidate, Recommendation } from "./types";
import { findMatch, normalize, sameVolumes, toIsbn13, cleanIsbn } from "./normalize";
import { google, hasGoogleKey, search } from "./sources";

/* Recommandations niveau 1 : « même auteur » et « même thème ».
   On part des livres que l'utilisateur a aimés (note ≥ 4), on en tire ses auteurs
   et thèmes favoris, pondérés par la note, puis on cherche d'autres livres
   correspondants en excluant ceux déjà dans sa bibliothèque. */

export type SeedBook = Pick<Book, "title" | "author" | "isbn" | "categories" | "status" | "rating">;

export const recKey = (b: Pick<BookCandidate, "isbn" | "title" | "author">) =>
  toIsbn13(cleanIsbn(b.isbn)) ?? `${normalize(b.title).slice(0, 50)}|${normalize(b.author).split(" ").pop() ?? ""}`;

const firstAuthor = (a: string) => a.split(/,|&| et /)[0].trim();
const lastWord = (a: string) => normalize(firstAuthor(a)).split(" ").pop() ?? "";

/** Poids d'un livre dans les goûts : 5★ → 2.5, 4★ → 1.5, lu sans note → 0.5. */
function weight(b: SeedBook) {
  if (b.rating) return Math.max(0, b.rating - 2.5);
  if (b.status === "lu" || b.status === "en_cours") return 0.5;
  if (b.status === "wishlist" || b.status === "pile") return 0.3; // une envie dit aussi quelque chose
  return 0; // « Dans ma collection » : possédé sans intention de lecture, ne dit rien des goûts
}

// Catégories trop vagues pour être utiles
const VAGUE = new Set(["fiction", "general", "french fiction", "literary collections", "biography & autobiography", "history", "romans", "roman", "livres"]);

interface Seed { label: string; weight: number; from: string }

function topSeeds(books: SeedBook[]) {
  const authors = new Map<string, Seed>();
  const themes = new Map<string, Seed>();
  const liked = books.filter((b) => weight(b) > 0).sort((a, b) => weight(b) - weight(a));
  for (const b of liked) {
    const w = weight(b);
    if (b.author) {
      const k = lastWord(b.author);
      const cur = authors.get(k);
      if (cur) cur.weight += w;
      else authors.set(k, { label: firstAuthor(b.author), weight: w, from: b.title });
    }
    for (const c of b.categories) {
      const k = normalize(c);
      if (!k || VAGUE.has(k)) continue;
      const cur = themes.get(k);
      if (cur) cur.weight += w;
      else themes.set(k, { label: c, weight: w, from: b.title });
    }
  }
  const top = (m: Map<string, Seed>, n: number) => [...m.values()].sort((a, b) => b.weight - a.weight).slice(0, n);
  return { authors: top(authors, 6), themes: top(themes, 4), hasLikes: liked.some((b) => (b.rating ?? 0) >= 4) };
}

export async function recommend(books: SeedBook[], dismissed: string[], max = 40): Promise<Recommendation[]> {
  const { authors, themes } = topSeeds(books);
  const g = hasGoogleKey();

  // Les libellés viennent du navigateur : sans guillemets, ils ne peuvent pas sortir de la clause de recherche.
  const quoted = (s: string) => `"${s.replace(/"/g, " ").trim()}"`;
  const authorQueries = authors.map(async (a) => {
    const res = g ? await google(`inauthor:${quoted(a.label)}`, 20, "fr") : await search(a.label, 15);
    // Tous les mots du nom doivent y être : « Jack Beaumont » ≠ « Jacques Beaumont »
    const nameWords = normalize(a.label).split(" ").filter((w) => w.length > 1);
    return res
      .filter((c) => {
        const ca = normalize(c.author);
        return nameWords.every((w) => ca.includes(w));
      })
      .map((c, i) => ({ c, score: a.weight * (1 - i * 0.03), reason: `Du même auteur que « ${a.from} »`, source: "auteur" as const }));
  });
  const themeQueries = themes.map(async (t) => {
    const res = g ? await google(`subject:${quoted(t.label)}`, 20, "fr") : await search(t.label, 12);
    return res.map((c, i) => ({ c, score: t.weight * 0.7 * (1 - i * 0.03), reason: `Thème « ${t.label} », comme « ${t.from} »`, source: "theme" as const }));
  });

  const all = (await Promise.all([...authorQueries, ...themeQueries])).flat();

  const owned = books.map((b) => ({ ...b, id: "", coverUrl: null, summary: null, publisher: null, publishedYear: null, pageCount: null, owned: true, review: null, startedAt: null, finishedAt: null, createdAt: "", updatedAt: "" })) as Book[];
  const banned = new Set(dismissed);
  // Titres déjà présents : on écarte aussi leurs autres éditions (« Le Prince — Édition prestige »…)
  // … mais pas les autres tomes d'une saga (« Naruto, tome 2 » n'est pas une édition de « Naruto, tome 1 »).
  const ownedTitles = books
    .map((b) => ({ core: normalize(b.title.split(/\s[:—–-]\s/)[0]), full: b.title }))
    .filter((o) => o.core.length >= 6);
  const isOtherEdition = (title: string) => {
    const t = normalize(title);
    return ownedTitles.some(
      (o) => (t === o.core || t.startsWith(o.core + " ") || t.endsWith(" " + o.core) || t.includes(" " + o.core + " ")) && sameVolumes(title, o.full),
    );
  };
  const best = new Map<string, Recommendation>();

  for (const { c, score, reason, source } of all) {
    if (!c.title || !c.author) continue;
    const key = recKey(c);
    if (banned.has(key) || findMatch(c, owned) || isOtherEdition(c.title)) continue;
    // Coffrets, lots et kits : rarement ce qu'on cherche
    if (/\b(coffret|kit|lot de|pack|box set|tome \d+ (a|à) \d+)\b/i.test(c.title)) continue;
    // petit bonus aux fiches complètes : plus agréables à parcourir
    const s = score + (c.coverUrl && !c.coverUrl.includes("default=false") ? 0.15 : 0) + (c.summary ? 0.15 : 0);
    // on regroupe aussi les éditions d'un même livre
    const titleKey = `${normalize(c.title.split(/\s[—–-]\s|\s:\s/)[0]).slice(0, 40)}|${lastWord(c.author)}`;
    const existing = best.get(titleKey);
    if (!existing || existing.score < s) best.set(titleKey, { ...c, key, score: s, reason, source });
    else existing.score += 0.2; // trouvé par plusieurs chemins : signal plus fort
  }

  // Diversité : pas plus de 4 livres d'un même auteur
  const perAuthor = new Map<string, number>();
  return [...best.values()]
    .sort((a, b) => b.score - a.score)
    .filter((r) => {
      const k = lastWord(r.author);
      const n = (perAuthor.get(k) ?? 0) + 1;
      perAuthor.set(k, n);
      return n <= 4;
    })
    .slice(0, max);
}

export function seedsSummary(books: SeedBook[]) {
  const { authors, themes, hasLikes } = topSeeds(books);
  return { authors: authors.map((a) => a.label), themes: themes.map((t) => t.label), hasLikes };
}
