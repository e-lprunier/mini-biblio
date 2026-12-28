"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";

const WORD = "SUPPRIMER";

/** Efface toutes les clés de l'app dans ce navigateur (livres hors ligne, caches, préférences de vue). */
function clearAppStorage() {
  for (const store of [localStorage, sessionStorage]) {
    Object.keys(store)
      .filter((k) => k.startsWith("mini-biblio:"))
      .forEach((k) => store.removeItem(k));
  }
}

/** Suppression du compte en deux temps : ouvrir le panneau, puis taper « SUPPRIMER ». */
export function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmed = typed.trim().toUpperCase() === WORD;

  async function remove() {
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    const sb = supabase();
    // La photo de profil d'abord : après la suppression, le compte ne peut plus toucher à son dossier.
    const me = (await sb.auth.getSession()).data.session?.user.id;
    if (me) {
      const { data: files } = await sb.storage.from("avatars").list(me, { limit: 100 });
      if (files?.length) await sb.storage.from("avatars").remove(files.map((f) => `${me}/${f.name}`));
    }
    const { error: err } = await sb.rpc("delete_my_account");
    if (err) {
      setBusy(false);
      setError("La suppression a échoué. Vérifie ta connexion et réessaie.");
      return;
    }
    // Le compte n'existe plus côté serveur : on oublie la session dans ce navigateur seulement.
    await sb.auth.signOut({ scope: "local" });
    clearAppStorage();
    window.location.replace("/connexion?compte=supprime");
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="mx-auto flex items-center gap-2 px-4 py-3 text-sm text-parchment-mute hover:text-leather-light">
        <Trash2 size={15} /> Supprimer mon compte
      </button>
    );
  }

  return (
    <section className="panel space-y-3 p-4" aria-labelledby="delete-title">
      <h2 id="delete-title" className="font-semibold text-alert">Supprimer mon compte</h2>
      <p className="text-sm text-parchment-dim">
        Ton compte, ton profil, tous tes livres, tes avis et tes recommandations seront effacés immédiatement. C&apos;est
        définitif : rien ne pourra être récupéré. Ton lien de profil public cessera de fonctionner.
      </p>
      <label className="block text-sm text-parchment-dim">
        Pour confirmer, tape <strong className="text-parchment">{WORD}</strong>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          className="field mt-1"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          aria-invalid={!!error || undefined}
          aria-describedby={error ? "delete-error" : undefined}
        />
      </label>
      {error && (
        <p id="delete-error" role="alert" className="text-sm text-alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button
          onClick={() => {
            setOpen(false);
            setTyped("");
            setError(null);
          }}
          className="btn-ghost px-4 py-2"
        >
          Annuler
        </button>
        <button
          onClick={remove}
          disabled={!confirmed || busy}
          className="rounded-full bg-leather px-4 py-2 font-semibold text-parchment transition disabled:opacity-50"
        >
          {busy ? "Suppression…" : "Supprimer définitivement"}
        </button>
      </div>
    </section>
  );
}
