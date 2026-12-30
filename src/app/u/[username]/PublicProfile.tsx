"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Loader2, Lock, UserPlus } from "lucide-react";
import { useLibrary, fromProfileRow } from "@/lib/library";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { isCloud, supabase } from "@/lib/supabase";
import { BOOK_COLUMNS, fromRow, loadReadingsOf, type Row } from "@/lib/repo";
import type { Reading } from "@/lib/readings";
import type { Book, Profile } from "@/lib/types";
import { Avatar } from "@/components/Avatar";
import { Stats } from "@/components/Stats";
import { Books, ViewToggle, useView } from "@/components/Books";
import { FriendBook } from "@/components/FriendBook";
import { PremiumBadge } from "@/components/PremiumBadge";
import { blockUser, removeFriend, respond, sendRequest, usePremiumBadge } from "@/lib/friends";

/** Lien avec le lecteur affiché (fonction profile_lookup, migration 0005) ; null si non connecté. */
type Rel = "moi" | "ami" | "envoyee" | "recue" | "aucune" | null;
type State = { status: "loading" } | { status: "missing" } | { status: "error" } | { status: "private"; profile: Profile; rel: Rel } | { status: "ok"; profile: Profile; books: Book[]; readings: Reading[]; rel: Rel };

export function PublicProfile() {
  const { username } = useParams<{ username: string }>();
  const { session } = useLibrary();
  const [state, setState] = useState<State>({ status: "loading" });
  const [view, setView] = useView();
  const [version, setVersion] = useState(0); // recharge après une action (ami accepté, bloqué…)
  const [opened, setOpened] = useState<Book | null>(null);
  const premium = usePremiumBadge(username);
  useDocumentTitle("profile" in state ? state.profile.displayName || `@${state.profile.username}` : `@${username}`);

  useEffect(() => {
    if (!isCloud) return;
    let cancelled = false; // changement de profil pendant le chargement : l'ancienne réponse est ignorée
    const set = (s: State) => !cancelled && setState(s);
    (async () => {
      const sb = supabase();
      // Fonction SQL (migration 0002) : un profil privé n'y expose que son pseudo.
      const { data: found, error } = await sb.rpc("profile_lookup", { p_username: username.toLowerCase() });
      if (error) return set({ status: "error" }); // panne réseau ou base : ce n'est pas « introuvable »
      const p = Array.isArray(found) ? found[0] : null;
      if (!p) return set({ status: "missing" });
      const profile = fromProfileRow(p);
      const rel = ((p as { relation?: string }).relation ?? null) as Rel;
      const mine = !!profile.id && session?.user.id === profile.id;
      // Profil privé : visible par son propriétaire et ses amis seulement.
      if (!profile.isPublic && !mine && rel !== "ami") return set({ status: "private", profile, rel });
      const { data: rows, error: booksError } = await sb.from("books").select(BOOK_COLUMNS).eq("user_id", profile.id).order("created_at", { ascending: false });
      if (booksError) return set({ status: "error" }); // sinon on afficherait une bibliothèque vide à tort
      const readings = await loadReadingsOf(profile.id);
      if (cancelled) return;
      set({ status: "ok", profile, books: (rows ?? []).map((r) => fromRow(r as Row)), readings, rel });
    })();
    return () => {
      cancelled = true;
    };
  }, [username, session?.user.id, version]);

  if (!isCloud) return <p className="py-20 text-center italic text-parchment-mute">Les profils publics nécessitent la synchronisation en ligne.</p>;
  if (state.status === "loading") return <p className="py-20 text-center italic text-parchment-mute">On cherche ce lecteur…</p>;
  if (state.status === "error")
    return <p role="alert" className="py-20 text-center italic text-parchment-mute">Impossible de charger ce profil pour l&apos;instant. Réessaie plus tard.</p>;
  if (state.status === "missing")
    return (
      <div className="py-20 text-center">
        <p className="gilt text-3xl">Lecteur introuvable</p>
        <p className="mt-2 italic text-parchment-mute">Aucun profil « @{username} ».</p>
      </div>
    );

  const { profile } = state;
  const mine = session?.user.id === profile.id;

  return (
    <div className="rise space-y-7">
      <header className="flex items-center gap-4">
        <Avatar url={profile.avatarUrl} name={profile.displayName || profile.username} size={76} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="gilt min-w-0 text-3xl leading-tight">{profile.displayName || profile.username}</h1>
            {premium && <PremiumBadge />}
          </div>
          <p className="text-parchment-mute">@{profile.username}</p>
          {profile.bio && <p className="mt-1 italic text-parchment-dim">{profile.bio}</p>}
        </div>
      </header>

      {session && !mine && <FriendButton username={profile.username} id={profile.id} rel={state.rel} onChange={() => setVersion((v) => v + 1)} />}

      {state.status === "private" ? (
        <div className="panel mx-auto max-w-md p-8 text-center">
          <Lock className="mx-auto text-brass" size={28} />
          <p className="mt-3 text-lg text-parchment">Ce profil est privé</p>
          <p className="mt-1 text-sm text-parchment-mute">Sa bibliothèque n&apos;est visible que par ses amis.</p>
        </div>
      ) : (
        <>
          {mine && !profile.isPublic && (
            <p className="panel p-3 text-sm text-parchment-dim">
              <Lock size={14} className="mr-1 inline text-brass" /> Ton profil est privé : toi seul vois cette page.{" "}
              <Link href="/profil" className="text-brass underline-offset-4 hover:underline">Le rendre public</Link>
            </p>
          )}
          <Stats books={state.books} readings={state.readings} />
          <div className="flex justify-end">
            <ViewToggle view={view} onChange={setView} />
          </div>
          {state.books.some((b) => b.status !== "wishlist") && (
            <Books books={state.books.filter((b) => b.status !== "wishlist")} view={view} linkable={mine} onOpen={mine ? undefined : setOpened} />
          )}
          {state.books.some((b) => b.status === "wishlist") && (
            <section className="space-y-3">
              <h2 className="gilt text-2xl">Sa wishlist</h2>
              <Books books={state.books.filter((b) => b.status === "wishlist")} view={view} variant="wishlist" linkable={mine} onOpen={mine ? undefined : setOpened} />
            </section>
          )}
          {state.books.length === 0 && <p className="py-10 text-center italic text-parchment-mute">Les étagères sont encore vides.</p>}
          {!mine && <FriendBook book={opened} owner={profile.displayName || `@${profile.username}`} onClose={() => setOpened(null)} />}
        </>
      )}
    </div>
  );
}

/** Ajouter en ami, répondre à sa demande, annuler, retirer ou bloquer. */
function FriendButton({ username, id, rel, onChange }: { username: string; id: string | null; rel: Rel; onChange: () => void }) {
  const { reportError } = useLibrary();
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const run = (f: () => Promise<unknown>) => async () => {
    setBusy(true);
    setMore(false);
    try {
      await f();
      onChange();
    } catch (e) {
      reportError(e instanceof Error ? e.message : "Action impossible pour l'instant.");
    } finally {
      setBusy(false);
    }
  };
  const spin = busy ? <Loader2 size={16} className="animate-spin" /> : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {rel === "ami" ? (
        <span className="flex items-center gap-1.5 text-sm text-brass-light"><Check size={16} /> Vous êtes amis</span>
      ) : rel === "envoyee" ? (
        <span className="flex items-center gap-1.5 text-sm text-parchment-mute"><Check size={16} /> Demande envoyée</span>
      ) : rel === "recue" && id ? (
        <>
          <button onClick={run(() => respond(id, true))} disabled={busy} className="btn-brass flex items-center gap-2 px-4 py-2">
            {spin ?? <UserPlus size={16} />} Accepter sa demande
          </button>
          <button onClick={run(() => respond(id, false))} disabled={busy} className="btn-ghost px-4 py-2 text-sm">Refuser</button>
        </>
      ) : (
        <button onClick={run(() => sendRequest({ username }))} disabled={busy} className="btn-brass flex items-center gap-2 px-4 py-2">
          {spin ?? <UserPlus size={16} />} Ajouter en ami
        </button>
      )}
      {!more ? (
        <button onClick={() => setMore(true)} aria-label="Plus d'actions" className="btn-ghost px-3 py-2 text-sm">…</button>
      ) : (
        <span className="flex flex-wrap gap-2">
          {rel === "ami" && id && (
            <button onClick={run(() => removeFriend(id))} className="rounded-full px-3 py-1.5 text-sm text-parchment-dim ring-1 ring-brass/30">Retirer de mes amis</button>
          )}
          {rel === "envoyee" && id && (
            <button onClick={run(() => removeFriend(id))} className="rounded-full px-3 py-1.5 text-sm text-parchment-dim ring-1 ring-brass/30">Annuler la demande</button>
          )}
          <button onClick={run(() => blockUser(username))} className="rounded-full px-3 py-1.5 text-sm text-alert ring-1 ring-alert/40">Bloquer</button>
          <button onClick={() => setMore(false)} className="px-2 text-sm text-parchment-mute">Annuler</button>
        </span>
      )}
    </div>
  );
}
