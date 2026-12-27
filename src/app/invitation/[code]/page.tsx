"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Loader2, UserPlus } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";
import { rememberInvite, sendRequest, type SendResult } from "@/lib/friends";
import { Avatar } from "@/components/Avatar";

type Inviter = { username: string; displayName: string; avatarUrl: string | null };

const RESULT: Record<SendResult, string> = {
  envoyee: "Demande envoyée : tu verras sa bibliothèque dès qu'il ou elle l'aura acceptée.",
  amis: "Vous êtes amis : sa bibliothèque t'est ouverte.",
  introuvable: "Cette invitation n'est plus valable.",
  soi: "C'est ton propre lien d'invitation : envoie-le à tes amis.",
  indisponible: "Cette invitation n'est plus valable.",
};

export default function InvitationPage() {
  const { code } = useParams<{ code: string }>();
  const { session, ready } = useLibrary();
  const [inviter, setInviter] = useState<Inviter | null | "missing">(null);
  const [result, setResult] = useState<SendResult | "envoi" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isCloud) return;
    let cancelled = false;
    supabase()
      .rpc("invite_lookup", { p_code: code })
      .then(({ data, error }) => {
        if (cancelled) return;
        const r = !error && Array.isArray(data) ? data[0] : null;
        setInviter(r ? { username: r.username, displayName: r.display_name, avatarUrl: r.avatar_url } : "missing");
      });
    return () => {
      cancelled = true;
    };
  }, [code, session?.user.id]);

  if (!isCloud) return <p className="py-20 text-center italic text-parchment-mute">Les invitations nécessitent la synchronisation en ligne.</p>;
  if (inviter === null || !ready) return <p className="py-20 text-center italic text-parchment-mute">On ouvre l&apos;invitation…</p>;
  if (inviter === "missing")
    return (
      <div className="py-20 text-center">
        <p className="gilt text-3xl">Invitation introuvable</p>
        <p className="mt-2 italic text-parchment-mute">Ce lien n&apos;est plus valable.</p>
      </div>
    );

  const name = inviter.displayName || `@${inviter.username}`;

  async function accept() {
    setError(null);
    setResult("envoi");
    try {
      setResult(await sendRequest({ invite: code }));
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "Demande impossible pour l'instant.");
    }
  }

  return (
    <div className="rise mx-auto max-w-md space-y-6 py-10 text-center">
      <div className="flex justify-center">
        <Avatar url={inviter.avatarUrl} name={inviter.displayName || inviter.username} size={88} />
      </div>
      <div className="space-y-2">
        <h1 className="gilt text-4xl leading-tight">{name} t&apos;invite</h1>
        <p className="fleuron text-lg">❦</p>
        <p className="text-parchment-dim">
          Devenez amis sur Mini-biblio : chacun voit la bibliothèque de l&apos;autre et suit ses lectures.
        </p>
      </div>

      {result && result !== "envoi" ? (
        <div className="space-y-4" role="status">
          <p className="flex items-start justify-center gap-2 text-parchment">
            <Check size={18} className="mt-1 shrink-0 text-brass" /> {RESULT[result]}
          </p>
          <Link href="/" className="btn-brass inline-block px-6 py-2.5">Ma bibliothèque</Link>
        </div>
      ) : session ? (
        <button onClick={accept} disabled={result === "envoi"} className="btn-brass mx-auto flex items-center gap-2 px-6 py-3">
          {result === "envoi" ? <Loader2 size={18} className="animate-spin" /> : <UserPlus size={18} />} Ajouter {name} en ami
        </button>
      ) : (
        <div className="space-y-3">
          <Link href="/connexion" onClick={() => rememberInvite(code)} className="btn-brass inline-flex items-center gap-2 px-6 py-3">
            <UserPlus size={18} /> Créer mon compte et ajouter {name}
          </Link>
          <p className="text-sm text-parchment-mute">
            Déjà inscrit ?{" "}
            <Link href="/connexion" onClick={() => rememberInvite(code)} className="text-brass underline-offset-4 hover:underline">
              Se connecter
            </Link>
            . La demande partira dès ta connexion.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-alert">
          {error}
        </p>
      )}
    </div>
  );
}
