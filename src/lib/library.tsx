"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { statusLabel, type Book, type NewBook, type Profile, type Status } from "./types";
import { LocalRepo, SupabaseRepo, type BookRepo } from "./repo";
import { isCloud, supabase } from "./supabase";
import { lookupIsbn } from "./lookup";
import { findMatch, sameBook } from "./normalize";
import { mergePatch, pickKeeper } from "./duplicates";
import { API_REFUSED } from "./apiFetch";
import { checkAvatarSource, toAvatar } from "./avatar";
import { readEntries, readsInYear, type Reading, type ReadingInput } from "./readings";

interface LibraryCtx {
  ready: boolean;
  mode: "local" | "cloud";
  session: Session | null;
  profile: Profile | null;
  saveProfile(p: Partial<Profile>): Promise<string | null>;
  /** Nouvelle photo de profil (null : revenir à l'initiale). Renvoie un message d'erreur, ou null. */
  setAvatar(file: File | null): Promise<string | null>;
  books: Book[];
  error: string | null;
  dismissError(): void;
  /** Crée une fiche. Refuse un livre dont l'ISBN est déjà dans la bibliothèque (jamais de doublon). */
  add(b: NewBook): Promise<Book>;
  /** Ajoute le livre, ou RATTACHE la fiche qui existe déjà (même ISBN, ou même titre normalisé + auteur) :
   *  sa saga et ses infos manquantes sont complétées, son statut n'est pas touché. Un doute (titre seulement proche)
   *  n'est jamais tranché ici : `doubt` est renvoyé, l'appelant demande « C'est ce livre ? » puis rappelle avec
   *  `decision` (la fiche confirmée, ou "new" pour créer quand même). */
  addOrAttach(b: NewBook, decision?: Book | "new"): Promise<Placed>;
  /** Fusionne des fiches du même livre : la plus complète est gardée et reprend ce que savent les autres. */
  mergeBooks(group: Book[]): Promise<Book>;
  /** Ajout en lot (import Goodreads). */
  addMany(bs: NewBook[]): Promise<Book[]>;
  update(id: string, patch: Partial<Book>): Promise<void>;
  setStatus(book: Book, status: Status): Promise<void>;
  /** Journal des lectures (les miennes). `readingsReady` est faux tant que la base n'a pas le journal (migration 0016). */
  readings: Reading[];
  readingsReady: boolean;
  /** Ajoute une relecture, corrige ou supprime une lecture ; renvoie un message d'erreur, ou null. */
  addReading(bookId: string, r: ReadingInput): Promise<string | null>;
  updateReading(reading: Reading, patch: Partial<ReadingInput>): Promise<string | null>;
  removeReading(reading: Reading): Promise<string | null>;
  /** Supprime le livre ; renvoie `false` si la suppression a échoué (le livre est alors remis en place). */
  remove(id: string): Promise<boolean>;
  /** Retire le livre de l'écran tout de suite ; la suppression n'est enregistrée qu'après le délai d'annulation. */
  removeWithUndo(book: Book): void;
  /** Message bref en bas de l'écran, avec un bouton « Annuler » si `undo` est fourni. */
  toast: Toast | null;
  notify(text: string, undo?: () => void): void;
  dismissToast(): void;
  reload(): Promise<void>;
  /** Objectif de lecture de l'année (profil en ligne, ou cet appareil en mode local). */
  readingGoal: number | null;
  setReadingGoal(n: number | null): Promise<string | null>;
  /** Affiche un message d'erreur dans le bandeau de l'app. */
  reportError(msg: string): void;
}

const GOAL_KEY = "mini-biblio:objectif";

export type Toast = { id: number; text: string; undo?: () => void };
export type Placed = { kind: "added" | "attached"; book: Book } | { kind: "doubt"; book: Book };

/** Ce qu'un nouvel ajout apporte à la fiche existante : sa saga, et les infos qui lui manquent (jamais d'écrasement). */
export function attachPatch(existing: Book, b: NewBook, others: Book[]): Partial<Book> {
  const patch: Partial<Book> = {};
  if (b.series && (existing.series == null || existing.series === "")) {
    patch.series = b.series;
    patch.seriesIndex = b.seriesIndex ?? existing.seriesIndex;
  } else if (b.series && existing.seriesIndex == null && b.seriesIndex != null && existing.series === b.series) {
    patch.seriesIndex = b.seriesIndex;
  }
  const isbn = b.isbn && !existing.isbn && !others.some((o) => o.id !== existing.id && o.isbn === b.isbn) ? b.isbn : null;
  if (isbn) patch.isbn = isbn;
  if (!existing.coverUrl && b.coverUrl) patch.coverUrl = b.coverUrl;
  if (!existing.summary && b.summary) patch.summary = b.summary;
  if (!existing.publisher && b.publisher) patch.publisher = b.publisher;
  if (!existing.publishedYear && b.publishedYear) patch.publishedYear = b.publishedYear;
  if (!existing.pageCount && b.pageCount) patch.pageCount = b.pageCount;
  if (!existing.categories.length && b.categories.length) patch.categories = b.categories;
  return patch;
}
/** Durée pendant laquelle « Annuler » reste possible. */
export const UNDO_MS = 5000;

const Ctx = createContext<LibraryCtx | null>(null);

/** Pages accessibles sans être connecté. */
const PUBLIC_PATHS = ["/connexion", "/mot-de-passe", "/confirmer", "/u/", "/invitation/", "/confidentialite", "/conditions"];
const isPublicPath = (p: string) => PUBLIC_PATHS.some((x) => p === x || p.startsWith(x));

type ProfileRow = { id: string; username: string; display_name: string; avatar_url: string | null; bio: string | null; is_public: boolean; invite_code?: string | null; reading_goal?: number | null };
export const fromProfileRow = (r: ProfileRow): Profile => ({
  id: r.id, username: r.username, displayName: r.display_name, avatarUrl: r.avatar_url, bio: r.bio, isPublic: r.is_public,
  inviteCode: r.invite_code ?? null,
  readingGoal: r.reading_goal ?? null,
});

/** Pas de couverture, ou seulement une couverture « peut-être » (Open Library par ISBN). */
const weakCover = (url: string | null) => !url || url.includes("default=false");

const today = () => new Date().toISOString().slice(0, 10);

/** Règles automatiques quand un livre change de statut. */
export function statusPatch(book: Book, status: Status): Partial<Book> {
  const p: Partial<Book> = { status };
  if (status === "pile" || status === "collection") p.owned = true;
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
  /** Utilisateur à qui appartiennent `books` : tant qu'il diffère de l'utilisateur courant, on n'affiche rien (F5). */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [authChecked, setAuthChecked] = useState(!isCloud);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [readingsReady, setReadingsReady] = useState(false);
  /** Suppressions en attente : livre et minuteur, par identifiant. */
  const pending = useRef(new Map<string, { book: Book; timer: ReturnType<typeof setTimeout> }>());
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
    const { data: sub } = sb.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // Appareil partagé : à la déconnexion, on oublie les caches de la session (recommandations, invitation…).
      if (event === "SIGNED_OUT") {
        try {
          for (const k of Object.keys(sessionStorage)) if (k.startsWith("mini-biblio:")) sessionStorage.removeItem(k);
        } catch {
          /* stockage indisponible */
        }
      }
      // Lien « mot de passe oublié » arrivé ailleurs que sur /mot-de-passe (adresse de retour non autorisée → page d'accueil) :
      // on y renvoie quand même, sinon le lecteur serait connecté sans avoir choisi de nouveau mot de passe.
      if (event === "PASSWORD_RECOVERY" && window.location.pathname !== "/mot-de-passe") window.location.replace("/mot-de-passe");
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  /** Identifiant stable de l'utilisateur : ne change pas quand le jeton est rafraîchi (contrairement à `session`). */
  const uid = isCloud ? (session?.user.id ?? null) : "local";
  const loaded = uid !== null && loadedFor === uid;

  // Redirection vers la connexion, séparée du chargement : changer de page ne recharge plus la bibliothèque (F1).
  useEffect(() => {
    if (isCloud && authChecked && !session && !isPublicPath(pathname)) router.replace("/connexion");
  }, [authChecked, session, pathname, router]);

  // Chargement : une fois par utilisateur (connexion, changement de compte), pas à chaque page ni à chaque jeton.
  useEffect(() => {
    if (!authChecked || !uid) return;
    let cancelled = false; // une réponse tardive (compte précédent) ne doit rien écraser
    repo
      .list()
      .then(async (list) => {
        if (cancelled) return;
        setBooks(list.filter((b) => !pending.current.has(b.id)));
        setError(null);
        // Le journal des lectures n'empêche jamais la bibliothèque de s'afficher (base pas encore migrée : sans lui).
        try {
          const rs = await repo.listReadings();
          if (!cancelled) {
            setReadings(rs);
            setReadingsReady(true);
          }
        } catch {
          if (!cancelled) {
            setReadings([]);
            setReadingsReady(false);
          }
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setBooks([]); // ne jamais laisser les livres d'un autre compte
        setReadings([]);
        setError(e instanceof Error ? e.message : "Erreur de chargement");
      })
      .finally(() => !cancelled && setLoadedFor(uid));
    return () => {
      cancelled = true;
    };
  }, [authChecked, uid, repo]);

  const reload = useCallback(async () => {
    try {
      setBooks((await repo.list()).filter((b) => !pending.current.has(b.id)));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement");
    }
    try {
      setReadings(await repo.listReadings());
      setReadingsReady(true);
    } catch {
      setReadingsReady(false);
    }
  }, [repo]);

  /** Relit le journal d'un livre (la base le tient à jour quand la fiche change de statut, de note ou de date). */
  const refreshReadings = useCallback(
    async (bookId: string) => {
      try {
        const rs = await repo.listReadings(bookId);
        setReadings((xs) => [...xs.filter((r) => r.bookId !== bookId), ...rs]);
        setReadingsReady(true);
      } catch {
        /* base sans journal : rien à faire */
      }
    },
    [repo],
  );

  // Profil de l'utilisateur connecté
  useEffect(() => {
    if (!isCloud || !uid) return;
    let cancelled = false;
    supabase()
      .from("profiles")
      .select("*")
      .eq("id", uid)
      .single()
      .then(({ data }) => !cancelled && data && setProfile(fromProfileRow(data as ProfileRow)));
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const saveProfile = useCallback(
    async (p: Partial<Profile>) => {
      if (!isCloud || !session) return "Non connecté";
      const row: Record<string, unknown> = {};
      if (p.username !== undefined) row.username = p.username;
      if (p.displayName !== undefined) row.display_name = p.displayName;
      if (p.bio !== undefined) row.bio = p.bio;
      if (p.isPublic !== undefined) row.is_public = p.isPublic;
      if (p.readingGoal !== undefined) row.reading_goal = p.readingGoal;
      const { data, error } = await supabase().from("profiles").update(row).eq("id", session.user.id).select().single();
      if (error) return error.code === "23505" ? "Ce pseudo est déjà pris." : error.code === "23514" ? "Pseudo invalide : 3 à 30 caractères, minuscules, chiffres, « . » ou « _ »." : error.message;
      setProfile(fromProfileRow(data as ProfileRow));
      return null;
    },
    [session],
  );

  const setAvatar = useCallback(
    async (file: File | null) => {
      if (!isCloud || !session) return "Non connecté";
      const sb = supabase();
      const me = session.user.id;
      let url: string | null = null;
      let path: string | null = null;
      if (file) {
        const refused = checkAvatarSource(file);
        if (refused) return refused;
        let img;
        try {
          img = await toAvatar(file);
        } catch {
          return "Impossible de lire cette image. Essaie avec une autre photo.";
        }
        path = `${me}/avatar-${Date.now()}.${img.ext}`;
        const up = await sb.storage.from("avatars").upload(path, img.blob, { contentType: img.blob.type, cacheControl: "31536000", upsert: false });
        if (up.error) return "L'envoi de la photo a échoué. Vérifie ta connexion et réessaie.";
        url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      }
      const { error } = await sb.rpc("set_my_avatar", { p_url: url });
      if (error) {
        if (path) await sb.storage.from("avatars").remove([path]);
        return "La photo n'a pas pu être enregistrée. Réessaie dans un moment.";
      }
      setProfile((p) => (p ? { ...p, avatarUrl: url } : p));
      // Ménage : les anciennes photos du dossier ne servent plus.
      const { data: files } = await sb.storage.from("avatars").list(me, { limit: 100 });
      const old = (files ?? []).map((f) => `${me}/${f.name}`).filter((p) => p !== path);
      if (old.length) await sb.storage.from("avatars").remove(old);
      return null;
    },
    [session],
  );

  // Enrichissement silencieux : résumé, couverture et thèmes manquants (une tentative par livre)
  useEffect(() => {
    if (!loaded || !books.length) return;
    const KEY = "mini-biblio:enrichis";
    let tried: string[] = [];
    try {
      tried = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    } catch {
      /* stockage indisponible */
    }
    const todo = books.filter((b) => b.isbn && !tried.includes(b.id) && (!b.summary || weakCover(b.coverUrl) || !b.categories.length)).slice(0, 25);
    if (!todo.length) return;
    const abort = new AbortController();
    (async () => {
      try {
        for (const b of todo) {
          if (abort.signal.aborted) return;
          let found;
          try {
            found = await lookupIsbn(b.isbn!, abort.signal);
          } catch {
            return; // annulé, ou refus de l'API (limite atteinte…) : ce livre et les suivants seront retentés plus tard
          }
          if (abort.signal.aborted) return;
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
      } finally {
        // Même interrompue, la passe mémorise les livres déjà tentés : sinon elle repartirait de zéro en boucle (F8).
        try {
          localStorage.setItem(KEY, JSON.stringify(tried.slice(-2000)));
        } catch {
          /* stockage indisponible */
        }
      }
    })();
    return () => abort.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une passe par chargement de la bibliothèque
  }, [loaded, books.length, repo]);

  const add = useCallback(
    async (b: NewBook) => {
      const same = b.isbn ? books.find((x) => sameBook(x, b) === "exact") : undefined;
      if (same) throw new Error(`« ${same.title} » est déjà dans ta bibliothèque.`);
      let book: Book;
      try {
        book = await repo.add(b);
      } catch (e) {
        // Garde-fou en base (migration 0012) : même ISBN déjà enregistré, peut-être depuis un autre appareil.
        if ((e as { code?: string })?.code === "23505") {
          await reload();
          throw new Error("Ce livre est déjà dans ta bibliothèque.");
        }
        throw e;
      }
      setBooks((xs) => [book, ...xs]);
      return book;
    },
    [repo, books, reload],
  );

  const addOrAttach = useCallback(
    async (b: NewBook, decision?: Book | "new"): Promise<Placed> => {
      let target: Book | undefined;
      if (decision && decision !== "new") target = decision;
      else if (!decision) {
        const m = findMatch(b, books);
        if (m?.kind === "maybe") return { kind: "doubt", book: m.book };
        target = m?.book;
      }
      if (!target) return { kind: "added", book: await add(b) };
      const patch = attachPatch(target, b, books);
      if (!Object.keys(patch).length) return { kind: "attached", book: target };
      const saved = await repo.update(target.id, patch);
      setBooks((xs) => xs.map((x) => (x.id === saved.id ? saved : x)));
      return { kind: "attached", book: saved };
    },
    [repo, books, add],
  );

  const mergeBooks = useCallback(
    async (group: Book[]) => {
      const keep = pickKeeper(group);
      const drop = group.filter((b) => b.id !== keep.id);
      const { isbn, ...patch } = mergePatch(keep, drop);
      try {
        // 1) la fiche gardée reprend tout ; 2) les doubles lui passent citations et prêts, puis disparaissent ;
        // 3) l'ISBN d'un double, s'il en avait un, en dernier (un seul livre par ISBN, garde-fou 0012).
        let saved = Object.keys(patch).length ? await repo.update(keep.id, patch) : keep;
        await repo.absorb(keep.id, drop.map((b) => b.id));
        if (isbn) saved = await repo.update(keep.id, { isbn });
        setBooks((xs) => xs.filter((x) => !drop.some((d) => d.id === x.id)).map((x) => (x.id === saved.id ? saved : x)));
        return saved;
      } catch (e) {
        await reload(); // une étape a pu passer : on affiche ce qui est réellement enregistré
        throw e;
      }
    },
    [repo, reload],
  );

  const addMany = useCallback(
    async (bs: NewBook[]) => {
      try {
        const added = await repo.addMany(bs);
        setBooks((xs) => [...added, ...xs]);
        return added;
      } catch (e) {
        await reload(); // un paquet a pu passer avant l'erreur : on affiche ce qui est réellement enregistré
        throw e;
      }
    },
    [repo, reload],
  );

  const update = useCallback(
    async (id: string, patch: Partial<Book>) => {
      setBooks((xs) => xs.map((b) => (b.id === id ? { ...b, ...patch } : b))); // optimiste
      try {
        const saved = await repo.update(id, patch);
        setBooks((xs) => xs.map((b) => (b.id === id ? saved : b)));
        if ("status" in patch || "rating" in patch || "finishedAt" in patch) await refreshReadings(id);
      } catch (e) {
        // On recharge d'abord (annule la mise à jour optimiste) : `reload` efface l'erreur quand il réussit.
        await reload();
        setError(e instanceof Error ? e.message : "Erreur d'enregistrement");
      }
    },
    [repo, reload, refreshReadings],
  );

  /** Après une modification du journal : la fiche (note, date de fin) et le journal du livre, tels qu'enregistrés. */
  const afterJournal = useCallback(
    async (bookId: string) => {
      const saved = await repo.get(bookId);
      setBooks((xs) => xs.map((b) => (b.id === bookId ? saved : b)));
      await refreshReadings(bookId);
    },
    [repo, refreshReadings],
  );
  const journalAction = useCallback(
    async (bookId: string, run: () => Promise<void>): Promise<string | null> => {
      try {
        await run();
      } catch (e) {
        return e instanceof Error ? e.message : "Erreur d'enregistrement";
      }
      try {
        await afterJournal(bookId);
      } catch {
        await reload();
      }
      return null;
    },
    [afterJournal, reload],
  );
  const addReading = useCallback(
    (bookId: string, r: ReadingInput) => journalAction(bookId, () => repo.addReading(bookId, r)),
    [journalAction, repo],
  );
  const updateReading = useCallback(
    (reading: Reading, patch: Partial<ReadingInput>) => journalAction(reading.bookId, () => repo.updateReading(reading.id, patch)),
    [journalAction, repo],
  );
  const removeReading = useCallback(
    (reading: Reading) => journalAction(reading.bookId, () => repo.removeReading(reading.id)),
    [journalAction, repo],
  );

  /* ---------- Objectif annuel ---------- */

  const [localGoal, setLocalGoal] = useState<number | null>(null);
  useEffect(() => {
    if (isCloud) return;
    try {
      const n = Number(localStorage.getItem(GOAL_KEY));
      if (n > 0) setLocalGoal(n); // eslint-disable-line react-hooks/set-state-in-effect -- lecture unique du stockage local après hydratation
    } catch {
      /* stockage indisponible */
    }
  }, []);
  const readingGoal = isCloud ? (profile?.readingGoal ?? null) : localGoal;
  const setReadingGoal = useCallback(
    async (n: number | null) => {
      if (isCloud) return saveProfile({ readingGoal: n });
      setLocalGoal(n);
      try {
        if (n) localStorage.setItem(GOAL_KEY, String(n));
        else localStorage.removeItem(GOAL_KEY);
      } catch {
        /* stockage indisponible */
      }
      return null;
    },
    [saveProfile],
  );

  /* ---------- Messages et annulation ---------- */

  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dismissToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);
  const notify = useCallback((text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo });
    toastTimer.current = setTimeout(() => setToast(null), UNDO_MS);
  }, []);

  const setStatus = useCallback(
    async (book: Book, status: Status) => {
      if (book.status === status) return;
      const patch = statusPatch(book, status);
      // Valeurs d'avant, pour « Annuler » (seulement les champs modifiés)
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, book[k as keyof Book]])) as Partial<Book>;
      await update(book.id, patch);
      // Félicitation le jour où l'objectif de l'année est atteint (une fois, pas de rappel ensuite)
      const year = String(new Date().getFullYear());
      const finished = patch.finishedAt ?? book.finishedAt;
      // Chaque lecture de l'année compte (relectures comprises) ; ce livre-ci vient d'en ajouter une.
      const others = readsInYear(readEntries(books.filter((b) => b.id !== book.id), readings), year).length;
      const goalReached = status === "lu" && readingGoal && finished?.startsWith(year) && others + 1 === readingGoal;
      const text = goalReached ? `Objectif ${year} atteint : ${readingGoal} livres lus. Bravo !` : `Rangé dans « ${statusLabel(status)} »`;
      notify(text, () => {
        dismissToast();
        update(book.id, before);
      });
    },
    [update, notify, dismissToast, books, readings, readingGoal],
  );


  const commitRemove = useCallback(
    async (id: string) => {
      const p = pending.current.get(id);
      if (!p) return;
      clearTimeout(p.timer);
      pending.current.delete(id);
      try {
        await repo.remove(id);
      } catch (e) {
        await reload(); // le livre existe toujours : on le remet
        setError(e instanceof Error ? e.message : "Suppression impossible");
      }
    },
    [repo, reload],
  );

  const removeWithUndo = useCallback(
    (book: Book) => {
      setBooks((xs) => xs.filter((b) => b.id !== book.id));
      const timer = setTimeout(() => commitRemove(book.id), UNDO_MS);
      pending.current.set(book.id, { book, timer });
      notify(`« ${book.title} » retiré`, () => {
        const p = pending.current.get(book.id);
        if (!p) return;
        clearTimeout(p.timer);
        pending.current.delete(book.id);
        dismissToast();
        setBooks((xs) => [...xs, p.book].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
      });
    },
    [commitRemove, notify, dismissToast],
  );

  // L'app passe en arrière-plan ou se ferme : les suppressions en attente partent tout de suite.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") for (const id of [...pending.current.keys()]) commitRemove(id);
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [commitRemove]);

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
  const reportError = useCallback((msg: string) => setError(msg), []);

  // Refus de notre API (session expirée, limite atteinte) : on l'explique au lieu de laisser croire « rien trouvé ».
  useEffect(() => {
    const onRefused = (e: Event) => setError((e as CustomEvent<string>).detail);
    window.addEventListener(API_REFUSED, onRefused);
    return () => window.removeEventListener(API_REFUSED, onRefused);
  }, []);

  const signedOut = isCloud && !session;
  const value: LibraryCtx = {
    ready: authChecked && (signedOut || loaded),
    mode: isCloud ? "cloud" : "local",
    session,
    // Profil et livres d'un autre compte (avant déconnexion) ne sont jamais exposés (F5).
    profile: isCloud && profile?.id === uid ? profile : null,
    saveProfile,
    setAvatar,
    readingGoal,
    setReadingGoal,
    books: loaded ? books : [],
    error,
    dismissError,
    reportError,
    add,
    addOrAttach,
    mergeBooks,
    addMany,
    update,
    setStatus,
    readings: loaded ? readings : [],
    readingsReady,
    addReading,
    updateReading,
    removeReading,
    remove,
    removeWithUndo,
    toast,
    notify,
    dismissToast,
    reload,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLibrary() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useLibrary doit être utilisé dans <LibraryProvider>");
  return c;
}
