"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { CalendarHeart, Camera, Check, Library, Copy, FileUp, Gem, Globe, HardDrive, Loader2, Lock, LogOut, Star, Users } from "lucide-react";
import { useFriends, usePremiumBadge } from "@/lib/friends";
import { useLibrary } from "@/lib/library";
import { findDuplicates } from "@/lib/normalize";
import { isCloud, supabase } from "@/lib/supabase";
import { Stats } from "@/components/Stats";
import { ReadingGoal } from "@/components/ReadingGoal";
import { LoansList } from "@/components/LoansList";
import { Avatar } from "@/components/Avatar";
import { PremiumBadge } from "@/components/PremiumBadge";
import { AVATAR_TYPES } from "@/lib/avatar";
import type { Profile } from "@/lib/types";
import { DeleteAccount } from "./DeleteAccount";

export default function ProfilePage() {
  const { books, readings, mode, session, profile } = useLibrary();
  const friends = useFriends(mode === "cloud" ? (session?.user.id ?? null) : null).list;
  const incoming = friends.filter((r) => r.relation === "recue").length;
  const count = friends.filter((r) => r.relation === "ami").length;
  const duplicates = useMemo(() => findDuplicates(books).length, [books]);

  return (
    <div className="rise mx-auto max-w-2xl space-y-8">
      {mode === "cloud" && profile ? (
        <ProfileHeader profile={profile} email={session?.user.email ?? ""} />
      ) : (
        <h1 className="gilt text-4xl">Mon cabinet de lecture</h1>
      )}

      <Stats books={books} readings={readings} />

      <ReadingGoal />

      <LoansList />

      {mode === "cloud" && (
        <nav className="grid gap-3 sm:grid-cols-2" aria-label="Amis et wishlist">
          <Link href="/amis?vue=amis" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
            <Users size={20} className="shrink-0 text-brass" />
            <span className="flex-1">
              <span className="block text-parchment">Amis</span>
              <span className="block text-sm text-parchment-mute">
                {count ? `${count} ami${count > 1 ? "s" : ""}` : "Inviter, chercher un pseudo"}
              </span>
            </span>
            {incoming > 0 && (
              <span className="rounded-full bg-brass px-2 py-0.5 text-xs font-semibold text-wood-950">
                {incoming} demande{incoming > 1 ? "s" : ""}
              </span>
            )}
          </Link>
          <Link href="/wishlist" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
            <Star size={20} className="shrink-0 text-brass" />
            <span>
              <span className="block text-parchment">Ma wishlist</span>
              <span className="block text-sm text-parchment-mute">Les livres qui me font envie, et où les trouver</span>
            </span>
          </Link>
        </nav>
      )}

      <nav className="grid gap-3 sm:grid-cols-2" aria-label="Bilan, sagas, doublons, import et Premium">
        <Link href="/bilan" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
          <CalendarHeart size={20} className="shrink-0 text-brass" />
          <span>
            <span className="block text-parchment">Mon année de lecture</span>
            <span className="block text-sm text-parchment-mute">Le bilan de {new Date().getFullYear()}, à partager</span>
          </span>
        </Link>
        <Link href="/sagas" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
          <Library size={20} className="shrink-0 text-brass" />
          <span>
            <span className="block text-parchment">Mes sagas</span>
            <span className="block text-sm text-parchment-mute">Les séries en cours et leur tome suivant</span>
          </span>
        </Link>
        <Link href="/profil/doublons" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
          <Copy size={20} className="shrink-0 text-brass" />
          <span className="flex-1">
            <span className="block text-parchment">Doublons</span>
            <span className="block text-sm text-parchment-mute">
              {duplicates ? "Des livres en plusieurs fiches, à fusionner" : "Un livre, une fiche : rien à fusionner"}
            </span>
          </span>
          {duplicates > 0 && <span className="rounded-full bg-brass px-2 py-0.5 text-xs font-semibold text-wood-950">{duplicates}</span>}
        </Link>
        <Link href="/importer" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
          <FileUp size={20} className="shrink-0 text-brass" />
          <span>
            <span className="block text-parchment">Importer depuis Goodreads</span>
            <span className="block text-sm text-parchment-mute">Tes livres, notes et dates de lecture</span>
          </span>
        </Link>
        <Link href="/premium" className="panel flex items-center gap-3 p-4 hover:border-brass/50">
          <Gem size={20} className="shrink-0 text-brass" />
          <span>
            <span className="block text-parchment">Premium</span>
            <span className="block text-sm text-parchment-mute">100 photos de couverture par mois, et bientôt plus</span>
          </span>
        </Link>
      </nav>

      {mode === "cloud" && profile && <ProfileSettings key={profile.id + profile.username} profile={profile} />}

      {mode === "cloud" ? (
        <div className="space-y-6">
          <button onClick={() => isCloud && supabase().auth.signOut()} className="btn-ghost mx-auto flex items-center gap-2 px-4 py-2">
            <LogOut size={16} /> Se déconnecter
          </button>
          <DeleteAccount />
        </div>
      ) : (
        <p className="panel flex items-start gap-2 p-4 text-sm text-parchment-dim">
          <HardDrive size={16} className="mt-0.5 shrink-0 text-brass" />
          Mode local : tes livres sont enregistrés dans ce navigateur uniquement.
        </p>
      )}
    </div>
  );
}

function ProfileHeader({ profile, email }: { profile: Profile; email: string }) {
  const premium = usePremiumBadge(profile.username);
  return (
    <header className="flex items-center gap-4">
      <AvatarEditor profile={profile} />
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="gilt min-w-0 text-3xl leading-tight">{profile.displayName || profile.username}</h1>
          {premium && <PremiumBadge />}
        </div>
        <p className="text-parchment-mute">@{profile.username}</p>
        <p className="flex items-center gap-1.5 text-sm text-parchment-mute">
          {profile.isPublic ? <Globe size={14} /> : <Lock size={14} />}
          {profile.isPublic ? "Profil public" : "Profil privé"} · {email}
        </p>
      </div>
    </header>
  );
}

/** Photo de profil : un tap pour en choisir une, réduite à 256 px avant l'envoi. */
function AvatarEditor({ profile }: { profile: Profile }) {
  const { setAvatar } = useLibrary();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function change(file: File | null) {
    setBusy(true);
    setError(null);
    setError(await setAvatar(file));
    setBusy(false);
  }

  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        aria-label="Changer ma photo de profil"
        className="relative rounded-full"
      >
        <Avatar url={profile.avatarUrl} name={profile.displayName || profile.username} size={72} />
        <span className="absolute -bottom-0.5 -right-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-brass text-ink shadow">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept={AVATAR_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = ""; // pour pouvoir rechoisir la même image
          if (f) void change(f);
        }}
      />
      {profile.avatarUrl && !busy && (
        <button type="button" onClick={() => change(null)} className="hit text-xs text-parchment-mute hover:text-parchment-dim">
          Retirer
        </button>
      )}
      {error && (
        <p role="alert" className="max-w-[9rem] text-center text-xs text-alert">
          {error}
        </p>
      )}
    </div>
  );
}

function ProfileSettings({ profile }: { profile: Profile }) {
  const { saveProfile } = useLibrary();
  const [username, setUsername] = useState(profile.username);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const publicUrl = typeof window !== "undefined" ? `${window.location.origin}/u/${profile.username}` : `/u/${profile.username}`;
  const dirty = username !== profile.username || displayName !== profile.displayName || bio !== (profile.bio ?? "");

  async function save() {
    const err = await saveProfile({ username: username.trim().toLowerCase(), displayName: displayName.trim(), bio: bio.trim() || null });
    setMsg(err ? { ok: false, text: err } : { ok: true, text: "Profil enregistré." });
  }

  async function togglePublic() {
    const err = await saveProfile({ isPublic: !profile.isPublic });
    if (err) setMsg({ ok: false, text: err });
  }

  return (
    <div className="space-y-6">
      <section className="panel space-y-3 p-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-lg text-parchment">
              {profile.isPublic ? <Globe size={18} className="text-brass" /> : <Lock size={18} className="text-brass" />}
              {profile.isPublic ? "Profil public" : "Profil privé"}
            </p>
            <p className="text-sm text-parchment-mute">
              {profile.isPublic
                ? "Tout le monde peut voir tes étagères, tes notes et tes avis via ton lien."
                : "Toi et tes amis voyez tes livres. Les autres ne voient que ton pseudo, ton nom affiché et ta photo."}
            </p>
          </div>
          <button
            role="switch"
            aria-checked={profile.isPublic}
            onClick={togglePublic}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${profile.isPublic ? "bg-brass" : "bg-black/40 ring-1 ring-brass/30"}`}
          >
            <span className={`absolute top-1 h-5 w-5 rounded-full bg-parchment shadow transition-all ${profile.isPublic ? "left-6" : "left-1"}`} />
          </button>
        </div>
        {profile.isPublic && (
          <div className="flex items-center gap-2">
            <Link href={`/u/${profile.username}`} className="min-w-0 flex-1 truncate rounded-lg bg-black/30 px-3 py-2 text-sm text-brass-light">
              {publicUrl}
            </Link>
            <button
              onClick={async () => {
                try {
                  if (navigator.share) await navigator.share({ title: "Ma bibliothèque", url: publicUrl });
                  else {
                    await navigator.clipboard.writeText(publicUrl);
                    setCopied(true);
                  }
                } catch {
                  /* partage annulé */
                }
              }}
              className="btn-ghost flex items-center gap-1.5 px-3 py-2 text-sm"
            >
              {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copié" : "Partager"}
            </button>
          </div>
        )}
      </section>

      <section className="panel space-y-3 p-4">
        <h2 className="smallcaps text-brass">Mon profil</h2>
        <label className="block text-sm text-parchment-mute">
          Pseudo
          <div className="relative mt-1">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-parchment-mute">@</span>
            <input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} className="field !pl-8" maxLength={30} />
          </div>
        </label>
        <label className="block text-sm text-parchment-mute">
          Nom affiché
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="field mt-1" maxLength={60} />
        </label>
        <label className="block text-sm text-parchment-mute">
          Bio
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={2} maxLength={200} placeholder="Ce que j'aime lire…" className="field mt-1 resize-none" />
        </label>
        <div className="flex items-center gap-3">
          <button onClick={save} disabled={!dirty} className="btn-brass px-5 py-2 disabled:opacity-40">Enregistrer</button>
          {msg && <span className={`text-sm ${msg.ok ? "text-brass-light" : "text-alert"}`}>{msg.text}</span>}
        </div>
      </section>
    </div>
  );
}
