import type { NewBook, Status } from "./types";
import { cleanIsbn, findMatch } from "./normalize";
import type { Book } from "./types";

/** Lit un CSV (RFC 4180) : guillemets, virgules et retours à la ligne dans les champs. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim()));
}

/** Goodreads écrit les ISBN sous la forme ="9782070612758" pour qu'Excel garde les zéros. */
const isbnOf = (v: string | undefined) => cleanIsbn((v ?? "").replace(/^="?|"$/g, ""));

/** 2023/05/14 → 2023-05-14 ; tout autre format est ignoré. */
function dateOf(v: string | undefined): string | null {
  const m = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec((v ?? "").trim());
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

const intOf = (v: string | undefined) => {
  const n = parseInt((v ?? "").trim(), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Avis Goodreads : HTML simple (<br/>, <i>…). On garde le texte, avec ses retours à la ligne. */
function reviewOf(v: string | undefined): string | null {
  const t = (v ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return t ? t.slice(0, 5000) : null;
}

/** « Hunger Games (The Hunger Games, #1) » → « Hunger Games » : la série n'est pas dans le titre chez nous. */
const titleOf = (v: string) => v.replace(/\s*\([^()]*#\s*\d[^()]*\)\s*$/, "").trim();

function statusOf(shelf: string, owned: boolean): Status {
  const s = shelf.trim().toLowerCase();
  if (s === "read") return "lu";
  if (s === "currently-reading") return "en_cours";
  if (/abandon|did-not-finish|dnf/.test(s)) return "abandonne";
  return owned ? "pile" : "wishlist"; // to-read et étagères personnelles
}

export type GoodreadsImport = {
  /** Livres à ajouter (doublons retirés). */
  books: NewBook[];
  /** Déjà dans la bibliothèque, ou en double dans le fichier. */
  duplicates: number;
  /** Titres proches d'un livre déjà là : importés, à vérifier dans l'écran Doublons. */
  doubts: number;
  /** Lignes sans titre. */
  skipped: number;
};

export class ImportError extends Error {}

const MAX_ROWS = 5000;

/** Transforme l'export CSV de Goodreads (« Export Library ») en livres Mini-biblio. */
export function readGoodreads(text: string, existing: Book[]): GoodreadsImport {
  const [header, ...rows] = parseCsv(text);
  const col = (name: string) => header?.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase()) ?? -1;
  const iTitle = col("Title");
  const iAuthor = col("Author");
  if (iTitle < 0 || iAuthor < 0 || col("Exclusive Shelf") < 0)
    throw new ImportError("Ce fichier ne ressemble pas à un export Goodreads (colonnes Title, Author et Exclusive Shelf introuvables).");
  if (rows.length > MAX_ROWS) throw new ImportError(`Le fichier contient plus de ${MAX_ROWS} livres : importe-le en plusieurs fois.`);

  const get = (r: string[], name: string) => {
    const i = col(name);
    return i >= 0 ? r[i] : undefined;
  };
  const books: NewBook[] = [];
  let duplicates = 0;
  let doubts = 0;
  let skipped = 0;
  // Doublons : contre la bibliothèque et contre les lignes déjà retenues (forme minimale pour findMatch)
  const seen: Book[] = [...existing];

  for (const r of rows) {
    const title = titleOf(r[iTitle] ?? "");
    if (!title) {
      skipped++;
      continue;
    }
    const author = (r[iAuthor] ?? "").trim();
    const isbn = isbnOf(get(r, "ISBN13")) ?? isbnOf(get(r, "ISBN"));
    const m = findMatch({ isbn, title, author }, seen);
    if (m && m.kind !== "maybe") {
      duplicates++;
      continue;
    }
    // Titre seulement proche : importé quand même (jamais ignoré sans le dire), et signalé ; l'écran Doublons tranchera.
    if (m) doubts++;
    const owned = (intOf(get(r, "Owned Copies")) ?? 0) > 0;
    const status = statusOf(get(r, "Exclusive Shelf") ?? "", owned);
    const rating = intOf(get(r, "My Rating"));
    const finishedAt = status === "lu" ? dateOf(get(r, "Date Read")) : null;
    const added = dateOf(get(r, "Date Added"));
    const book: NewBook = {
      isbn,
      title,
      author,
      categories: [],
      summary: null,
      coverUrl: null,
      publisher: (get(r, "Publisher") ?? "").trim() || null,
      publishedYear: intOf(get(r, "Original Publication Year")) ?? intOf(get(r, "Year Published")),
      pageCount: intOf(get(r, "Number of Pages")),
      status,
      owned: owned || status === "pile",
      rating: rating && rating <= 5 ? rating : null,
      review: reviewOf(get(r, "My Review")),
      finishedAt,
      createdAt: added ? `${added}T12:00:00.000Z` : undefined,
    };
    books.push(book);
    seen.push({ ...book, id: `import-${books.length}`, isbn, author } as Book);
  }
  return { books, duplicates, doubts, skipped };
}
