import type { Book, NewBook } from "./types";
import { supabase } from "./supabase";

/** Stockage des livres : interchangeable entre navigateur (local) et Supabase (cloud). */
export interface BookRepo {
  list(): Promise<Book[]>;
  add(b: NewBook): Promise<Book>;
  /** Ajout en lot (import) : un seul enregistrement par paquet, dans l'ordre donné. */
  addMany(bs: NewBook[]): Promise<Book[]>;
  update(id: string, patch: Partial<Book>): Promise<Book>;
  remove(id: string): Promise<void>;
  /** Fin d'une fusion de doublons : citations et prêts des fiches `drop` passent sur `keep`, puis elles sont supprimées. */
  absorb(keep: string, drop: string[]): Promise<void>;
}

const now = () => new Date().toISOString();

function build(b: NewBook, id: string): Book {
  const status = b.status ?? "wishlist";
  return {
    id,
    isbn: b.isbn ?? null,
    title: b.title,
    author: b.author ?? "",
    categories: b.categories ?? [],
    summary: b.summary ?? null,
    coverUrl: b.coverUrl ?? null,
    publisher: b.publisher ?? null,
    publishedYear: b.publishedYear ?? null,
    pageCount: b.pageCount ?? null,
    status,
    owned: b.owned ?? status !== "wishlist",
    rating: b.rating ?? null,
    review: b.review ?? null,
    startedAt: b.startedAt ?? null,
    finishedAt: b.finishedAt ?? null,
    currentPage: null,
    series: b.series ?? null,
    seriesIndex: b.seriesIndex ?? null,
    createdAt: b.createdAt ?? now(),
    updatedAt: now(),
  };
}

/* ---------- Mode local (localStorage) ---------- */

const KEY = "mini-biblio:books:v1";

export class LocalRepo implements BookRepo {
  private read(): Book[] {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Book[];
    } catch {
      return [];
    }
  }
  private write(books: Book[]) {
    try {
      localStorage.setItem(KEY, JSON.stringify(books));
    } catch {
      /* stockage plein ou indisponible */
    }
  }
  async list() {
    return this.read();
  }
  async add(b: NewBook) {
    const book = build(b, crypto.randomUUID());
    this.write([book, ...this.read()]);
    return book;
  }
  async addMany(bs: NewBook[]) {
    const added = bs.map((b) => build(b, crypto.randomUUID()));
    this.write([...added, ...this.read()]);
    return added;
  }
  async update(id: string, patch: Partial<Book>) {
    const books = this.read();
    const i = books.findIndex((b) => b.id === id);
    if (i < 0) throw new Error("Livre introuvable");
    books[i] = { ...books[i], ...patch, id, updatedAt: now() };
    this.write(books);
    return books[i];
  }
  async remove(id: string) {
    this.write(this.read().filter((b) => b.id !== id));
  }
  async absorb(_keep: string, drop: string[]) {
    // En local, ni citations ni prêts : il suffit de retirer les doubles.
    this.write(this.read().filter((b) => !drop.includes(b.id)));
  }
}

/* ---------- Mode cloud (Supabase) ---------- */

/** Toutes les colonnes sauf `embedding` (384 nombres par livre, inutile côté app). */
export const BOOK_COLUMNS = "id,user_id,isbn,title,author,categories,summary,cover_url,publisher,published_year,page_count,status,owned,rating,review,started_at,finished_at,current_page,series,series_index,created_at,updated_at";

export type Row = {
  id: string;
  isbn: string | null;
  title: string;
  author: string;
  categories: string[] | null;
  summary: string | null;
  cover_url: string | null;
  publisher: string | null;
  published_year: number | null;
  page_count: number | null;
  status: Book["status"];
  owned: boolean;
  rating: number | null;
  review: string | null;
  started_at: string | null;
  finished_at: string | null;
  current_page: number | null;
  series: string | null;
  series_index: number | null;
  created_at: string;
  updated_at: string;
};

export const fromRow = (r: Row): Book => ({
  id: r.id,
  isbn: r.isbn,
  title: r.title,
  author: r.author,
  categories: r.categories ?? [],
  summary: r.summary,
  coverUrl: r.cover_url,
  publisher: r.publisher,
  publishedYear: r.published_year,
  pageCount: r.page_count,
  status: r.status,
  owned: r.owned,
  rating: r.rating,
  review: r.review,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  currentPage: r.current_page ?? null,
  series: r.series ?? null,
  seriesIndex: r.series_index == null ? null : Number(r.series_index),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function toRow(b: Partial<Book>): Partial<Row> {
  const map: Record<string, keyof Row> = {
    isbn: "isbn", title: "title", author: "author", categories: "categories",
    summary: "summary", coverUrl: "cover_url", publisher: "publisher",
    publishedYear: "published_year", pageCount: "page_count", status: "status",
    owned: "owned", rating: "rating", review: "review", startedAt: "started_at",
    finishedAt: "finished_at", currentPage: "current_page", series: "series", seriesIndex: "series_index", createdAt: "created_at",
  };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b)) if (k in map && v !== undefined) out[map[k]] = v;
  return out as Partial<Row>;
}

export class SupabaseRepo implements BookRepo {
  async list() {
    // Depuis les amis, la RLS laisse lire les livres des amis et des profils publics :
    // ma bibliothèque doit donc filtrer explicitement sur mon identifiant.
    const { data: auth } = await supabase().auth.getSession();
    const uid = auth.session?.user.id;
    if (!uid) return [];
    const { data, error } = await supabase()
      .from("books")
      .select(BOOK_COLUMNS)
      .eq("user_id", uid)
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data as Row[]).map(fromRow);
  }
  async add(b: NewBook) {
    const draft = build(b, "");
    const { id: _id, updatedAt: _u, ...rest } = draft;
    void _id; void _u;
    const { data, error } = await supabase().from("books").insert(toRow(rest)).select(BOOK_COLUMNS).single();
    if (error) throw error;
    return fromRow(data as Row);
  }
  async addMany(bs: NewBook[]) {
    const out: Book[] = [];
    for (let i = 0; i < bs.length; i += 100) {
      const rows = bs.slice(i, i + 100).map((b) => {
        const { id: _id, updatedAt: _u, ...rest } = build(b, "");
        void _id; void _u;
        return toRow(rest);
      });
      const { data, error } = await supabase().from("books").insert(rows).select(BOOK_COLUMNS);
      if (error) throw error;
      out.push(...(data as Row[]).map(fromRow));
    }
    return out;
  }
  async update(id: string, patch: Partial<Book>) {
    // Quand le titre, l'auteur, les thèmes ou le résumé changent, le trigger books_embedding_obsolete remet l'embedding
    // à null (le moteur de recos le recalculera). Le navigateur n'a plus le droit d'écrire cette colonne (migration 0009).
    const row: Record<string, unknown> = toRow(patch);
    const { data, error } = await supabase()
      .from("books")
      .update(row)
      .eq("id", id)
      .select(BOOK_COLUMNS)
      .single();
    if (error) throw error;
    return fromRow(data as Row);
  }
  async remove(id: string) {
    const { error } = await supabase().from("books").delete().eq("id", id);
    if (error) throw error;
  }
  async absorb(keep: string, drop: string[]) {
    const { error } = await supabase().rpc("absorb_books", { p_keep: keep, p_drop: drop });
    if (error) throw error;
  }
}
