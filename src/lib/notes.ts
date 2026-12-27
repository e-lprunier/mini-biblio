"use client";

/** Citations, notes de lecture et prêts : privés, en ligne (Supabase) ou sur l'appareil (mode local). */
import { useEffect, useSyncExternalStore } from "react";
import { isCloud, supabase } from "./supabase";

export interface Quote {
  id: string;
  bookId: string;
  text: string;
  page: number | null;
  note: string | null;
  createdAt: string;
}

export interface Loan {
  id: string;
  bookId: string;
  borrower: string;
  lentOn: string; // YYYY-MM-DD
  returnedOn: string | null;
  createdAt: string;
}

const QUOTES_KEY = "mini-biblio:citations:v1";
const LOANS_KEY = "mini-biblio:prets:v1";

function readLocal<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    return [];
  }
}
function writeLocal<T>(key: string, xs: T[]) {
  localStorage.setItem(key, JSON.stringify(xs));
}
const today = () => new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD, heure locale

/* ---------- Citations ---------- */

type QuoteRow = { id: string; book_id: string; text: string; page: number | null; note: string | null; created_at: string };
const fromQuote = (r: QuoteRow): Quote => ({ id: r.id, bookId: r.book_id, text: r.text, page: r.page, note: r.note, createdAt: r.created_at });

export async function listQuotes(bookId: string): Promise<Quote[]> {
  if (!isCloud) return readLocal<Quote>(QUOTES_KEY).filter((q) => q.bookId === bookId);
  const { data, error } = await supabase().from("quotes").select("id,book_id,text,page,note,created_at").eq("book_id", bookId).order("created_at");
  if (error) throw error;
  return (data as QuoteRow[]).map(fromQuote);
}

/** Ajoute une citation ; avec `restore`, remet une citation supprimée telle quelle (Annuler). */
export async function saveQuote(q: Omit<Quote, "id" | "createdAt"> & Partial<Pick<Quote, "id" | "createdAt">>): Promise<Quote> {
  const full: Quote = { id: q.id ?? crypto.randomUUID(), createdAt: q.createdAt ?? new Date().toISOString(), ...q } as Quote;
  if (!isCloud) {
    writeLocal(QUOTES_KEY, [...readLocal<Quote>(QUOTES_KEY), full]);
    return full;
  }
  const { data, error } = await supabase()
    .from("quotes")
    .insert({ id: full.id, book_id: full.bookId, text: full.text, page: full.page, note: full.note, created_at: full.createdAt })
    .select("id,book_id,text,page,note,created_at")
    .single();
  if (error) throw error;
  return fromQuote(data as QuoteRow);
}

export async function deleteQuote(id: string): Promise<void> {
  if (!isCloud) return writeLocal(QUOTES_KEY, readLocal<Quote>(QUOTES_KEY).filter((q) => q.id !== id));
  const { error } = await supabase().from("quotes").delete().eq("id", id);
  if (error) throw error;
}

/* ---------- Prêts (store partagé : fiche, bibliothèque) ---------- */

type LoanRow = { id: string; book_id: string; borrower: string; lent_on: string; returned_on: string | null; created_at: string };
const fromLoan = (r: LoanRow): Loan => ({ id: r.id, bookId: r.book_id, borrower: r.borrower, lentOn: r.lent_on, returnedOn: r.returned_on, createdAt: r.created_at });
const LOAN_COLS = "id,book_id,borrower,lent_on,returned_on,created_at";

let loans: Loan[] | null = null;
let loadedFor: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
function setLoans(xs: Loan[]) {
  loans = xs;
  if (!isCloud) writeLocal(LOANS_KEY, xs);
  emit();
}

export async function refreshLoans(owner: string) {
  if (!isCloud) {
    loadedFor = owner;
    loans = readLocal<Loan>(LOANS_KEY);
    return emit();
  }
  const { data, error } = await supabase().from("loans").select(LOAN_COLS).order("lent_on", { ascending: false });
  if (error) throw error;
  loadedFor = owner;
  loans = (data as LoanRow[]).map(fromLoan);
  emit();
}

/** Tous les prêts du lecteur (en cours et rendus), ou null pendant le chargement. `owner` : id du compte, ou « local ». */
export function useLoans(owner: string | null): Loan[] | null {
  const xs = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => (owner && loadedFor === owner ? loans : null),
    () => null,
  );
  useEffect(() => {
    if (owner && loadedFor !== owner) refreshLoans(owner).catch(() => {});
  }, [owner]);
  return xs;
}

export async function lend(bookId: string, borrower: string, lentOn = today()): Promise<void> {
  const name = borrower.trim().slice(0, 80);
  if (!isCloud) {
    const l: Loan = { id: crypto.randomUUID(), bookId, borrower: name, lentOn, returnedOn: null, createdAt: new Date().toISOString() };
    return setLoans([l, ...(loans ?? readLocal<Loan>(LOANS_KEY))]);
  }
  const { data, error } = await supabase().from("loans").insert({ book_id: bookId, borrower: name, lent_on: lentOn }).select(LOAN_COLS).single();
  if (error) throw error.code === "23505" ? new Error("Ce livre est déjà prêté.") : error;
  setLoans([fromLoan(data as LoanRow), ...(loans ?? [])]);
}

/** Marque le prêt comme rendu (returnedOn = date), ou l'annule (null = de nouveau en cours). */
export async function setReturned(loan: Loan, returnedOn: string | null = today()): Promise<void> {
  // la date de retour ne peut précéder celle du prêt
  const on = returnedOn && returnedOn < loan.lentOn ? loan.lentOn : returnedOn;
  const next = (loans ?? []).map((l) => (l.id === loan.id ? { ...l, returnedOn: on } : l));
  if (!isCloud) return setLoans(next);
  const { error } = await supabase().from("loans").update({ returned_on: on }).eq("id", loan.id);
  if (error) throw error;
  setLoans(next);
}

/** Durée d'un prêt en cours, en mots : « depuis 3 jours », « depuis 6 semaines », « depuis 4 mois ». */
export function loanAge(lentOn: string, now = new Date()): { days: number; label: string } {
  const days = Math.max(0, Math.round((now.getTime() - new Date(lentOn + "T12:00:00").getTime()) / 86_400_000));
  const label =
    days === 0 ? "depuis aujourd'hui"
    : days < 14 ? `depuis ${days} jour${days > 1 ? "s" : ""}`
    : days < 60 ? `depuis ${Math.round(days / 7)} semaines`
    : `depuis ${Math.round(days / 30)} mois`;
  return { days, label };
}

/** Au-delà de ce délai, la bibliothèque rappelle gentiment le prêt. */
export const LOAN_REMINDER_DAYS = 30;
