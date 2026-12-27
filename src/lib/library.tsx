"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import type { Book, NewBook, Profile, Status } from "./types";
import { LocalRepo, SupabaseRepo, type BookRepo } from "./repo";
import { isCloud, supabase } from "./supabase";
import { lookupIsbn } from "./lookup";
import { API_REFUSED } from "./apiFetch";

interface LibraryCtx {
  ready: boolean;
  mode: "local" | "cloud";
  session: Session | null;
  profile: Profile | null;
  saveProfile(p: Partial<Profile>): Promise<string | null>;
  books: Book[];
  error: string | null;
  dismissError(): void;
  add(b: NewBook): Promise<Book>;
  update(id: string, patch: Partial<Book>): Promise<void>;
  setStatus(book: Book, status: Status): Promise<void>;
  /** Supprime le livre ; renvoie `false` si la suppression a échoué (le livre est alors remis en place). */
  remove(id: string): Promise<boolean>;
  reload(): Promise<void>;
}

const Ctx = createContext<LibraryCtx | null>(null);

/** Pages accessibles sans être connecté. */
const PUBLIC_PATHS = ["/connexion", "/u/", "/confidentialite", "/conditions"];
const isPublicPath = (p: string) => PUBLIC_PATHS.some((x) => p === x || p.startsWith(x));

type ProfileRow = { id: string; username: string; display_name: string; avatar_url: string | null; bio: string | null; is_public: boolean };
export const fromProfileRow = (r: ProfileRow): Profile => ({
  id: r.id, username: r.username, displayName: r.display_name, avatarUrl: r.avatar_url, bio: r.bio, isPublic: r.is_public,
});

/** Pas de couverture, ou seulement une couverture « peut-être » (Open Library par ISBN). */
const weakCover = (url: string | null) => !url || url.includes("default=false");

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
  const [profile, setProfile] = useState<Profile | null>(null);
  const router = useRouter();
  const pathname = usePathname();

  // Session Supabase
  useEffect(() => {
    if (!isCloud) return;
    const sb = supabase();
    sb.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null)) // stockage ou réseau indisponible : on continue comme déconnecté
      .finally(() => setAuthChecked(true)); // sinon l'app resterait bloquée sur l'écran de chargement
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
      if (!isPublicPath(pathname)) router.replace("/connexion");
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

  // Profil de l'utilisateur connecté
  useEffect(() => {
    if (!isCloud || !session) return;
    supabase()
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .single()
      .then(({ data }) => data && setProfile(fromProfileRow(data as ProfileRow)));
  }, [session]);

  const saveProfile = useCallback(
    async (p: Partial<Profile>) => {
      if (!isCloud || !session) return "Non connecté";
      const row: Record<string, unknown> = {};
      if (p.username !== undefined) row.username = p.username;
      if (p.displayName !== undefined) row.display_name = p.displayName;
      if (p.bio !== undefined) row.bio = p.bio;
      if (p.isPublic !== undefined) row.is_public = p.isPublic;
      const { data, error } = await supabase().from("profiles").update(row).eq("id", session.user.id).select().single();
      if (error) return error.code === "23505" ? "Ce pseudo est déjà pris." : error.code === "23514" ? "Pseudo invalide : 3 à 30 caractères, minuscules, chiffres, « . » ou « _ »." : error.message;
      setProfile(fromProfileRow(data as ProfileRow));
      return null;
    },
    [session],
  );

  // Enrichissement silencieux : résumé, couverture et thèmes manquants (une tentative par livre)
  useEffect(() => {
    if (!ready || !books.length) return;
    const KEY = "mini-biblio:enrichis";
    let tried: string[] = [];
    try {
      tried = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    } catch {
      /* stockage indisponible */
    }
    const todo = books.filter((b) => b.isbn && !tried.includes(b.id) && (!b.summary || weakCover(b.coverUrl) || !b.categories.length)).slice(0, 25);
    if (!todo.length) return;
    let cancelled = false;
    (async () => {
      for (const b of todo) {
        if (cancelled) return;
        let found;
        try {
          found = await lookupIsbn(b.isbn!);
        } catch {
          break; // refus de l'API (limite atteinte…) : ce livre et les suivants seront retentés plus tard
        }
        tried.push(b.id);
        if (!found) continue;
        const patch: Partial<Book> = {};
        if (!b.summary && found.summary) patch.summary = found.summary;
        if (weakCover(b.coverUrl) && found.coverUrl && !weakCover(found.coverUrl)) patch.coverUrl = found.coverUrl;
        if (!b.categories.length && found.categories.length) patch.categories = found.categories;
        if (Object.keys(patch).length) {
          try {
            const saved = await repo.update(b.id, patch);
            setBooks((xs) => xs.map((x) => (x.id === b.id ? saved : x)));
          } catch {
            /* on réessaiera une autre fois */
          }
        }
      }
      try {
        localStorage.setItem(KEY, JSON.stringify(tried.slice(-2000)));
      } catch {
        /* stockage indisponible */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une passe par chargement de la bibliothèque
  }, [ready, books.length, repo]);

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
        // On recharge d'abord (annule la mise à jour optimiste) : `reload` efface l'erreur quand il réussit.
        await reload();
        setError(e instanceof Error ? e.message : "Erreur d'enregistrement");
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
      setBooks((xs) => xs.filter((b) => b.id !== id)); // optimiste
      try {
        await repo.remove(id);
        return true;
      } catch (e) {
        await reload(); // le livre existe toujours : on le remet
        setError(e instanceof Error ? e.message : "Suppression impossible");
        return false;
      }
    },
    [repo, reload],
  );

  const dismissError = useCallback(() => setError(null), []);

  // Refus de notre API (session expirée, limite atteinte) : on l'explique au lieu de laisser croire « rien trouvé ».
  useEffect(() => {
    const onRefused = (e: Event) => setError((e as CustomEvent<string>).detail);
    window.addEventListener(API_REFUSED, onRefused);
    return () => window.removeEventListener(API_REFUSED, onRefused);
  }, []);

  const signedOut = isCloud && !session;
  const value: LibraryCtx = {
    ready: authChecked && (signedOut || ready),
    mode: isCloud ? "cloud" : "local",
    session,
    profile: signedOut ? null : profile,
    saveProfile,
    books: signedOut ? [] : books,
    error,
    dismissError,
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
