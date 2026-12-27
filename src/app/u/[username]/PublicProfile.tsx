"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { useLibrary, fromProfileRow } from "@/lib/library";
import { useDocumentTitle } from "@/lib/useDocumentTitle";
import { isCloud, supabase } from "@/lib/supabase";
import { BOOK_COLUMNS, fromRow, type Row } from "@/lib/repo";
import type { Book, Profile } from "@/lib/types";
import { Avatar } from "@/components/Avatar";
import { Stats } from "@/components/Stats";
import { Books, ViewToggle, useView } from "@/components/Books";

type State = { status: "loading" } | { status: "missing" } | { status: "error" } | { status: "private"; profile: Profile } | { status: "ok"; profile: Profile; books: Book[] };

export function PublicProfile() {
  const { username } = useParams<{ username: string }>();
  const { session } = useLibrary();
  const [state, setState] = useState<State>({ status: "loading" });
  const [view, setView] = useView();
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
      const mine = !!profile.id && session?.user.id === profile.id;
      if (!profile.isPublic && !mine) return set({ status: "private", profile });
      const { data: rows, error: booksError } = await sb.from("books").select(BOOK_COLUMNS).eq("user_id", profile.id).order("created_at", { ascending: false });
      if (booksError) return set({ status: "error" }); // sinon on afficherait une bibliothèque vide à tort
      set({ status: "ok", profile, books: (rows ?? []).map((r) => fromRow(r as Row)) });
    })();
    return () => {
      cancelled = true;
    };
  }, [username, session?.user.id]);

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
          <h1 className="gilt text-3xl leading-tight">{profile.displayName || profile.username}</h1>
          <p className="text-parchment-mute">@{profile.username}</p>
          {profile.bio && <p className="mt-1 italic text-parchment-dim">{profile.bio}</p>}
        </div>
      </header>

      {state.status === "private" ? (
        <div className="panel mx-auto max-w-md p-8 text-center">
          <Lock className="mx-auto text-brass" size={28} />
          <p className="mt-3 text-lg text-parchment">Ce profil est privé</p>
          <p className="mt-1 text-sm text-parchment-mute">Sa bibliothèque n&apos;est visible que par son propriétaire.</p>
        </div>
      ) : (
        <>
          {mine && !profile.isPublic && (
            <p className="panel p-3 text-sm text-parchment-dim">
              <Lock size={14} className="mr-1 inline text-brass" /> Ton profil est privé : toi seul vois cette page.{" "}
              <Link href="/profil" className="text-brass underline-offset-4 hover:underline">Le rendre public</Link>
            </p>
          )}
          <Stats books={state.books} />
          <div className="flex justify-end">
            <ViewToggle view={view} onChange={setView} />
          </div>
          {state.books.some((b) => b.status !== "wishlist") && (
            <Books books={state.books.filter((b) => b.status !== "wishlist")} view={view} linkable={mine} />
          )}
          {state.books.some((b) => b.status === "wishlist") && (
            <section className="space-y-3">
              <h2 className="gilt text-2xl">Sa wishlist</h2>
              <Books books={state.books.filter((b) => b.status === "wishlist")} view={view} variant="wishlist" linkable={mine} />
            </section>
          )}
          {state.books.length === 0 && <p className="py-10 text-center italic text-parchment-mute">Les étagères sont encore vides.</p>}
        </>
      )}
    </div>
  );
}
