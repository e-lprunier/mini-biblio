import type { Book, NewBook } from "./types";
import { supabase } from "./supabase";
import {
  LAST_READING, READING_TAKEN, backfill, bookPatchFromReadings, canRemove, checkReading, readingsAfterBookUpdate,
  type Reading, type ReadingInput,
} from "./readings";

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
  /** Une fiche, telle qu'enregistrée (après une lecture ajoutée, sa note a pu changer). */
  get(id: string): Promise<Book>;
  /** Journal des lectures : les miennes, ou celles d'un livre. */
  listReadings(bookId?: string): Promise<Reading[]>;
  addReading(bookId: string, r: ReadingInput): Promise<void>;
  updateReading(id: string, patch: Partial<ReadingInput>): Promise<void>;
  removeReading(id: string): Promise<void>;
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
const READINGS_KEY = "mini-biblio:lectures:v1";
const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-JJ, heure locale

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
  private readReadings(): Reading[] {
    try {
      return JSON.parse(localStorage.getItem(READINGS_KEY) ?? "[]") as Reading[];
    } catch {
      return [];
    }
  }
  private writeReadings(rs: Reading[]) {
    try {
      localStorage.setItem(READINGS_KEY, JSON.stringify(rs));
    } catch {
      /* stockage plein ou indisponible */
    }
  }
  /** Fiche alignée sur son journal (note la plus récente, date de fin = première lecture), comme le fait la base. */
  private synced(book: Book, rs: Reading[]): Book {
    const p = bookPatchFromReadings(book, rs);
    return Object.keys(p).length ? { ...book, ...p } : book;
  }
  /** Enregistre des fiches ajoutées ou modifiées avec leur journal. */
  private save(changed: Book[], before: Map<string, Book>, books: Book[]): Book[] {
    let rs = this.readReadings();
    for (const b of changed) rs = readingsAfterBookUpdate(before.get(b.id) ?? null, b, rs, today());
    const out = changed.map((b) => this.synced(b, rs));
    const byId = new Map(out.map((b) => [b.id, b]));
    this.writeReadings(rs);
    this.write(books.map((b) => byId.get(b.id) ?? b));
    return out;
  }
  async list() {
    // Reprise de l'existant : chaque livre « Lu » reçoit sa première lecture (une seule fois).
    const books = this.read();
    const rs = this.readReadings();
    const filled = backfill(books, rs);
    if (filled !== rs) this.writeReadings(filled);
    return books;
  }
  async get(id: string) {
    const b = this.read().find((x) => x.id === id);
    if (!b) throw new Error("Livre introuvable");
    return b;
  }
  async add(b: NewBook) {
    const book = build(b, crypto.randomUUID());
    const books = [book, ...this.read()];
    return this.save([book], new Map(), books)[0];
  }
  async addMany(bs: NewBook[]) {
    const added = bs.map((b) => build(b, crypto.randomUUID()));
    return this.save(added, new Map(), [...added, ...this.read()]);
  }
  async update(id: string, patch: Partial<Book>) {
    const books = this.read();
    const i = books.findIndex((b) => b.id === id);
    if (i < 0) throw new Error("Livre introuvable");
    const before = books[i];
    const after = { ...before, ...patch, id, updatedAt: now() };
    return this.save([after], new Map([[id, before]]), books)[0];
  }
  async remove(id: string) {
    this.write(this.read().filter((b) => b.id !== id));
    this.writeReadings(this.readReadings().filter((r) => r.bookId !== id));
  }
  async absorb(keep: string, drop: string[]) {
    // En local, ni citations ni prêts : les lectures passent sur la fiche gardée (une par jour), puis les doubles partent.
    const rs = this.readReadings();
    const days = new Set(rs.filter((r) => r.bookId === keep).map((r) => r.readOn));
    const moved: Reading[] = [];
    for (const r of rs) {
      if (!drop.includes(r.bookId)) moved.push(r);
      else if (!days.has(r.readOn)) {
        days.add(r.readOn);
        moved.push({ ...r, bookId: keep });
      }
    }
    this.writeReadings(moved);
    const books = this.read().filter((b) => !drop.includes(b.id));
    this.write(books.map((b) => (b.id === keep ? this.synced(b, moved) : b)));
  }
  async listReadings(bookId?: string) {
    const rs = this.readReadings();
    return bookId ? rs.filter((r) => r.bookId === bookId) : rs;
  }
  /** Applique une modification du journal d'un livre, puis aligne sa fiche. */
  private changeJournal(bookId: string, next: (rs: Reading[]) => Reading[]) {
    const rs = next(this.readReadings());
    this.writeReadings(rs);
    this.write(this.read().map((b) => (b.id === bookId ? { ...this.synced(b, rs), updatedAt: now() } : b)));
  }
  async addReading(bookId: string, r: ReadingInput) {
    await this.get(bookId);
    const err = checkReading(this.readReadings(), bookId, r.readOn);
    if (err) throw new Error(err);
    const reading: Reading = { id: crypto.randomUUID(), bookId, ...r, estimated: false, createdAt: now() };
    this.changeJournal(bookId, (rs) => [...rs, reading]);
  }
  async updateReading(id: string, patch: Partial<ReadingInput>) {
    const cur = this.readReadings().find((r) => r.id === id);
    if (!cur) throw new Error("Lecture introuvable");
    if (patch.readOn !== undefined) {
      const err = checkReading(this.readReadings(), cur.bookId, patch.readOn, id);
      if (err) throw new Error(err);
    }
    const moved = patch.readOn !== undefined && patch.readOn !== cur.readOn;
    this.changeJournal(cur.bookId, (rs) =>
      rs.map((r) => (r.id === id ? { ...r, ...patch, estimated: moved ? false : r.estimated } : r)),
    );
  }
  async removeReading(id: string) {
    const rs = this.readReadings();
    const cur = rs.find((r) => r.id === id);
    if (!cur) return;
    if (!canRemove(await this.get(cur.bookId), rs)) throw new Error(LAST_READING);
    this.changeJournal(cur.bookId, (xs) => xs.filter((r) => r.id !== id));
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
  async get(id: string) {
    const { data, error } = await supabase().from("books").select(BOOK_COLUMNS).eq("id", id).single();
    if (error) throw error;
    return fromRow(data as Row);
  }
  async listReadings(bookId?: string) {
    // La RLS laisse lire les lectures des amis et des profils publics : on filtre sur les miennes.
    const { data: auth } = await supabase().auth.getSession();
    const uid = auth.session?.user.id;
    if (!uid) return [];
    let q = supabase().from("readings").select(READING_COLUMNS).eq("user_id", uid);
    if (bookId) q = q.eq("book_id", bookId);
    const { data, error } = await q.order("read_on").order("created_at");
    if (error) throw error;
    return (data as ReadingRow[]).map(fromReadingRow);
  }
  async addReading(bookId: string, r: ReadingInput) {
    const { error } = await supabase()
      .from("readings")
      .insert({ book_id: bookId, read_on: r.readOn, rating: r.rating, review: r.review });
    if (error) throw readingError(error);
  }
  async updateReading(id: string, patch: Partial<ReadingInput>) {
    const row: Record<string, unknown> = {};
    if (patch.readOn !== undefined) row.read_on = patch.readOn;
    if (patch.rating !== undefined) row.rating = patch.rating;
    if (patch.review !== undefined) row.review = patch.review;
    const { error } = await supabase().from("readings").update(row).eq("id", id);
    if (error) throw readingError(error);
  }
  async removeReading(id: string) {
    const { error } = await supabase().from("readings").delete().eq("id", id);
    if (error) throw readingError(error);
  }
}

const READING_COLUMNS = "id,book_id,read_on,rating,review,estimated,created_at";
type ReadingRow = {
  id: string;
  book_id: string;
  read_on: string;
  rating: number | string | null;
  review: string | null;
  estimated: boolean;
  created_at: string;
};
const fromReadingRow = (r: ReadingRow): Reading => ({
  id: r.id,
  bookId: r.book_id,
  readOn: r.read_on,
  rating: r.rating === null ? null : Number(r.rating),
  review: r.review,
  estimated: r.estimated,
  createdAt: r.created_at,
});

/** Lectures d'un autre lecteur (ami, profil public) : la RLS ne donne que celles de ses livres visibles.
 *  Base sans journal (migration 0016 pas encore passée) : aucune lecture, sans erreur. */
export async function loadReadingsOf(userId: string): Promise<Reading[]> {
  const { data, error } = await supabase().from("readings").select(READING_COLUMNS).eq("user_id", userId);
  return error ? [] : (data as ReadingRow[]).map(fromReadingRow);
}

/** Messages lisibles pour les refus de la base (une lecture par jour, dernière lecture d'un livre « Lu »). */
function readingError(e: { code?: string; message?: string }): Error {
  if (e.code === "23505") return new Error(READING_TAKEN);
  if (e.message?.includes("derniere lecture")) return new Error(LAST_READING);
  return new Error(e.message ?? "Erreur d'enregistrement");
}
