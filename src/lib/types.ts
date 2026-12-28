export type Status = "wishlist" | "pile" | "en_cours" | "lu" | "abandonne" | "collection";

export const STATUSES: { id: Status; label: string; short: string }[] = [
  { id: "wishlist", label: "Wishlist", short: "Wishlist" },
  { id: "pile", label: "À lire", short: "À lire" },
  { id: "en_cours", label: "En cours", short: "En cours" },
  { id: "lu", label: "Lu", short: "Lus" },
  { id: "abandonne", label: "Abandonné", short: "Abandonnés" },
  // Possédé, pas prévu à la lecture, pas abandonné (beau livre, dictionnaire, souvenir…)
  { id: "collection", label: "Dans ma collection", short: "Collection" },
];

export const statusLabel = (s: Status) =>
  STATUSES.find((x) => x.id === s)?.label ?? s;

export interface Book {
  id: string;
  isbn: string | null;
  title: string;
  author: string;
  categories: string[];
  summary: string | null;
  coverUrl: string | null;
  publisher: string | null;
  publishedYear: number | null;
  pageCount: number | null;
  status: Status;
  owned: boolean;
  rating: number | null; // 0.5 → 5, par demi-points
  review: string | null;
  startedAt: string | null; // YYYY-MM-DD
  finishedAt: string | null;
  /** Page atteinte dans une lecture en cours. */
  currentPage: number | null;
  /** Saga choisie par le lecteur (null = détectée dans le titre, "" = pas une saga) et numéro du tome. */
  series: string | null;
  seriesIndex: number | null;
  createdAt: string; // ISO
  updatedAt: string;
}

/** Infos récupérées depuis Google Books / Open Library, avant ajout. */
export type BookCandidate = Pick<
  Book,
  | "isbn"
  | "title"
  | "author"
  | "categories"
  | "summary"
  | "coverUrl"
  | "publisher"
  | "publishedYear"
  | "pageCount"
>;

/** Résultat d'une recherche de saga : numéro de tome et nom de série quand le catalogue les donne. */
export type SagaHit = BookCandidate & { volume: number | null; seriesName: string | null };

/** Langue de l'édition (code ISO, ex. « fr »), quand la source la fournit. */
export type WithLanguage = { language?: string | null };

export type NewBook = BookCandidate &
  Partial<Pick<Book, "status" | "owned" | "rating" | "review" | "startedAt" | "finishedAt" | "createdAt" | "series" | "seriesIndex">>;

export interface Profile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  isPublic: boolean;
  /** Code du lien d'invitation personnel (seulement pour son propre profil). */
  inviteCode?: string | null;
  /** Nombre de livres que le lecteur se fixe pour l'année (null = pas d'objectif). */
  readingGoal?: number | null;
}

/** D'où vient une recommandation : moteur à la demande (auteur, thème) ou moteur nocturne (toutes). */
export const REC_SOURCES = ["auteur", "theme", "similarite", "voisins", "amis", "nouveaute", "decouverte"] as const;
export type RecSource = (typeof REC_SOURCES)[number];

export interface Recommendation extends BookCandidate, WithLanguage {
  key: string;
  score: number;
  reason: string;
  source: RecSource;
  /** L'auteur ou le thème qui a fait trouver ce livre (pour qu'un refus l'affaiblisse). */
  seed?: string;
}
