"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { isCloud, supabase } from "./supabase";
import { BOOK_COLUMNS, fromRow, type Row as BookRow } from "./repo";
import type { Book } from "./types";

/** Mes relations, telles que les renvoie la fonction SQL my_friends() (migration 0005). */
export type Relation = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  relation: "ami" | "recue" | "envoyee" | "bloque";
  since: string;
};

export type FeedItem = {
  id: number;
  kind: "commence" | "termine" | "wishlist" | "ajoute" | "relu" | "premium";
  /** Livre concerné, pour ouvrir sa fiche (null tant que la migration 0011 n'est pas passée, et pour « premium »). */
  bookId: string | null;
  title: string;
  author: string;
  coverUrl: string | null;
  rating: number | null;
  createdAt: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

/** Résultat d'une demande d'ami (send_friend_request). */
export type SendResult = "envoyee" | "amis" | "introuvable" | "soi" | "indisponible";

/** Pseudo attribué à l'inscription, à remplacer par un vrai pseudo. */
export const isDefaultUsername = (u: string | undefined | null) => !!u && /^lecteur_[0-9a-f]{8}$/.test(u);

/* ---------- Mes relations : un seul chargement partagé (pastille de l'onglet Profil, page Amis) ---------- */

type Store = { list: Relation[]; loaded: boolean };
let store: Store = { list: [], loaded: false };
const listeners = new Set<() => void>();
const EMPTY: Store = { list: [], loaded: false };

function set(next: Store) {
  store = next;
  listeners.forEach((l) => l());
}

type RelationRow = { id: string; username: string; display_name: string; avatar_url: string | null; relation: Relation["relation"]; since: string };

export async function refreshFriends() {
  if (!isCloud) return;
  const { data, error } = await supabase().rpc("my_friends");
  if (error) return; // la pastille n'est pas critique : on garde l'état précédent
  set({
    loaded: true,
    list: ((data ?? []) as RelationRow[]).map((r) => ({
      id: r.id,
      username: r.username,
      displayName: r.display_name,
      avatarUrl: r.avatar_url,
      relation: r.relation,
      since: r.since,
    })),
  });
}

/** Mes relations ; `uid` = utilisateur connecté (null : rien). Recharge à la connexion et au retour sur l'app. */
export function useFriends(uid: string | null) {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => store,
    () => EMPTY,
  );
  useEffect(() => {
    if (!uid) {
      set({ list: [], loaded: false });
      return;
    }
    refreshFriends();
    const onFocus = () => document.visibilityState === "visible" && refreshFriends();
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [uid]);
  return uid ? s : EMPTY;
}

/* ---------- Actions ---------- */

const message = (e: { message?: string } | null, fallback: string) => e?.message || fallback;

async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args);
  if (error) throw new Error(message(error, "Action impossible pour l'instant. Réessaie."));
  return data as T;
}

export async function sendRequest(target: { username?: string; invite?: string }): Promise<SendResult> {
  const r = await call<SendResult>("send_friend_request", { p_username: target.username ?? null, p_invite: target.invite ?? null });
  await refreshFriends();
  return r;
}

export async function respond(requesterId: string, accept: boolean) {
  await call("respond_friend_request", { p_requester: requesterId, p_accept: accept });
  await refreshFriends();
}

export async function removeFriend(otherId: string) {
  await call("remove_friend", { p_other: otherId });
  await refreshFriends();
}

export async function blockUser(username: string) {
  await call("block_user", { p_username: username });
  await refreshFriends();
}

export async function unblockUser(otherId: string) {
  await call("unblock_user", { p_other: otherId });
  await refreshFriends();
}

export async function searchProfiles(q: string) {
  type Row = { username: string; display_name: string; avatar_url: string | null };
  const rows = await call<Row[]>("search_profiles", { p_query: q });
  return (rows ?? []).map((r) => ({ username: r.username, displayName: r.display_name, avatarUrl: r.avatar_url }));
}

/** Ce lecteur est-il Premium ? (premium_badge, migration 0018 : mêmes règles de visibilité que son profil.) */
export function usePremiumBadge(username: string | null): boolean {
  const [badge, setBadge] = useState<{ username: string; premium: boolean } | null>(null);
  useEffect(() => {
    if (!isCloud || !username) return;
    let cancelled = false;
    call<boolean>("premium_badge", { p_username: username.toLowerCase() })
      .then((premium) => !cancelled && setBadge({ username, premium: premium === true }))
      .catch(() => {}); // migration pas encore passée ou panne : pas de badge, rien d'autre ne change
    return () => {
      cancelled = true;
    };
  }, [username]);
  return !!username && badge?.username === username && badge.premium;
}

export async function usernameAvailable(u: string) {
  return call<"libre" | "pris" | "invalide" | "actuel">("username_available", { p_username: u });
}

/** Un livre d'un ami, pour sa fiche en lecture seule (la RLS ne laisse lire que ceux des amis et des profils publics). */
export async function loadFriendBook(id: string): Promise<Book | null> {
  const { data, error } = await supabase().from("books").select(BOOK_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(message(error, "Livre introuvable"));
  return data ? fromRow(data as BookRow) : null;
}

export async function loadFeed(before: number | null, limit = 20): Promise<FeedItem[]> {
  type Row = {
    id: number; kind: FeedItem["kind"]; title: string; author: string; cover_url: string | null; rating: number | string | null;
    created_at: string; username: string; display_name: string; avatar_url: string | null; book_id?: string | null;
  };
  // friend_activity (0011) donne aussi l'id du livre ; friend_feed en secours si la migration n'est pas encore passée.
  const args = { p_before: before, p_limit: limit };
  const rows = await call<Row[]>("friend_activity", args).catch(() => call<Row[]>("friend_feed", args));
  return (rows ?? []).map((r) => ({
    id: Number(r.id),
    kind: r.kind,
    bookId: r.book_id ?? null,
    title: r.title,
    author: r.author,
    coverUrl: r.cover_url,
    rating: r.rating === null ? null : Number(r.rating),
    createdAt: r.created_at,
    username: r.username,
    displayName: r.display_name,
    avatarUrl: r.avatar_url,
  }));
}

/* ---------- Invitation reçue avant inscription ---------- */

const INVITE_KEY = "mini-biblio:invitation";

export function rememberInvite(code: string) {
  try {
    localStorage.setItem(INVITE_KEY, code);
  } catch {
    /* stockage indisponible : la demande devra être envoyée à la main */
  }
}

/** Après la connexion : envoie la demande d'une invitation ouverte avant d'avoir un compte. */
export async function sendRememberedInvite() {
  let code: string | null = null;
  try {
    code = localStorage.getItem(INVITE_KEY);
  } catch {
    return;
  }
  if (!code) return;
  try {
    await sendRequest({ invite: code });
    localStorage.removeItem(INVITE_KEY);
  } catch {
    /* on réessaiera au prochain chargement */
  }
}

export const inviteUrl = (code: string) => `${window.location.origin}/invitation/${code}`;

/** Partage (feuille de partage du téléphone) ou copie ; renvoie true si le lien a été copié. */
export async function shareLink(url: string, title: string, text?: string): Promise<boolean> {
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return false;
    }
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    return false; // partage annulé
  }
}
