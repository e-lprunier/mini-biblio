"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import type { Book, NewBook, Status } from "./types";
import { LocalRepo, SupabaseRepo, type BookRepo } from "./repo";
import { isCloud, supabase } from "./supabase";

interface LibraryCtx {
  ready: boolean;
  mode: "local" | "cloud";
  session: Session | null;
  books: Book[];
  error: string | null;
  add(b: NewBook): Promise<Book>;
  update(id: string, patch: Partial<Book>): Promise<void>;
  setStatus(book: Book, status: Status): Promise<void>;
  remove(id: string): Promise<void>;
  reload(): Promise<void>;
}

const Ctx = createContext<LibraryCtx | null>(null);

const today = () => new Date().toISOString().slice(0, 10);

/** Règles automatiques quand un livre change de statut. */
export function statusPatch(book: Book, status: Status): Partial<Book> {
  const p: Partial<Book> = { status };
  if (status === "pile") p.owned = true;
  if (status === "en_cours" && !book.startedAt) p.startedAt = today();
  if (status === "lu") {
    if (!book.finishedAt) p.finishedAt = today();
    if (!book.startedAt && book.status === "en_cours") p.startedAt = today();
  }
  return p;
}

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const repo: BookRepo = useMemo(() => (isCloud ? new SupabaseRepo() : new LocalRepo()), []);
  const [books, setBooks] = useState<Book[]>([]);
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(!isCloud);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  // Session Supabase
  useEffect(() => {
    if (!isCloud) return;
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthChecked(true);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  const reload = useCallback(async () => {
    try {
      setBooks(await repo.list());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement");
    } finally {
      setReady(true);
    }
  }, [repo]);

  useEffect(() => {
    if (!authChecked) return;
    if (isCloud && !session) {
      if (pathname !== "/connexion") router.replace("/connexion");
      return;
    }
    repo
      .list()
      .then((b) => {
        setBooks(b);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Erreur de chargement"))
      .finally(() => setReady(true));
  }, [authChecked, session, repo, pathname, router]);

  const add = useCallback(
    async (b: NewBook) => {
      const book = await repo.add(b);
      setBooks((xs) => [book, ...xs]);
      return book;
    },
    [repo],
  );

  const update = useCallback(
    async (id: string, patch: Partial<Book>) => {
      setBooks((xs) => xs.map((b) => (b.id === id ? { ...b, ...patch } : b))); // optimiste
      try {
        const saved = await repo.update(id, patch);
        setBooks((xs) => xs.map((b) => (b.id === id ? saved : b)));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erreur d'enregistrement");
        reload();
      }
    },
    [repo, reload],
  );

  const setStatus = useCallback(
    (book: Book, status: Status) => update(book.id, statusPatch(book, status)),
    [update],
  );

  const remove = useCallback(
    async (id: string) => {
      setBooks((xs) => xs.filter((b) => b.id !== id));
      await repo.remove(id);
    },
    [repo],
  );

  const signedOut = isCloud && !session;
  const value: LibraryCtx = {
    ready: authChecked && (signedOut || ready),
    mode: isCloud ? "cloud" : "local",
    session,
    books: signedOut ? [] : books,
    error,
    add,
    update,
    setStatus,
    remove,
    reload,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLibrary() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLibrary doit être utilisé dans <LibraryProvider>");
  return c;
}
