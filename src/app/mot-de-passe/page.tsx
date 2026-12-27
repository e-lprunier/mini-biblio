"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";
import { authMessage, type AuthMessage } from "@/lib/authErrors";

/** Arrivée depuis le lien « mot de passe oublié » : on choisit un nouveau mot de passe.
    Deux formes de lien sont acceptées :
    - `?code=…` (par défaut) : la session est ouverte automatiquement par le client Supabase, mais seulement dans
      le navigateur qui a demandé le lien ;
    - `?token_hash=…&type=recovery` (modèle d'e-mail personnalisé) : fonctionne aussi si le lien s'ouvre ailleurs
      (par exemple dans Safari alors que la demande venait de l'app installée sur l'écran d'accueil). */
export default function Page() {
  return (
    <Suspense>
      <NewPassword />
    </Suspense>
  );
}

function NewPassword() {
  const { session, ready } = useLibrary();
  const params = useSearchParams();
  const tokenHash = params.get("token_hash");
  const [verifying, setVerifying] = useState(Boolean(tokenHash));
  // Lien refusé par Supabase (expiré, déjà utilisé) : il revient avec ?error=…
  const [linkError, setLinkError] = useState(params.has("error") || params.has("error_code"));
  const [password, setPassword] = useState("");
  const [error, setError] = useState<AuthMessage | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (!isCloud || started.current) return;
    started.current = true;
    if (!tokenHash) return;
    supabase()
      .auth.verifyOtp({ token_hash: tokenHash, type: "recovery" })
      .then(({ error: err }) => {
        if (err) setLinkError(true);
        window.history.replaceState(null, "", "/mot-de-passe"); // le jeton ne doit pas rester dans l'historique
      })
      .finally(() => setVerifying(false));
  }, [tokenHash]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: err } = await supabase().auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(authMessage(err));
    setDone(true);
  }

  if (!isCloud) return <p className="py-20 text-center italic text-parchment-mute">Cette page nécessite la synchronisation en ligne.</p>;

  let body: React.ReactNode;
  if (done) {
    body = (
      <>
        <p role="status">Mot de passe changé.</p>
        <Link href="/" className="btn-brass block w-full py-2.5 text-center">Aller à ma bibliothèque</Link>
      </>
    );
  } else if (verifying || (!ready && !linkError)) {
    body = <p className="italic text-parchment-mute">Vérification du lien…</p>;
  } else if (!session) {
    body = (
      <>
        <p role="alert" className="text-parchment-dim">
          Ce lien a expiré ou a déjà servi. Demande un nouvel e-mail, puis ouvre le lien sur le même appareil.
        </p>
        <Link href="/connexion?mode=reset" className="btn-brass block w-full py-2.5 text-center">Demander un nouveau lien</Link>
      </>
    );
  } else {
    body = (
      <form onSubmit={submit} className="space-y-3">
        <div>
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Nouveau mot de passe"
            aria-label="Nouveau mot de passe"
            aria-invalid={!!error || undefined}
            aria-describedby={error ? "err-password" : "pwd-rule"}
            className="field"
            autoComplete="new-password"
          />
          {error ? (
            <p id="err-password" role="alert" className="mt-1 px-1 text-sm text-leather-light">{error.text}</p>
          ) : (
            <p id="pwd-rule" className="mt-1 px-1 text-sm text-parchment-mute">8 caractères minimum.</p>
          )}
        </div>
        <button disabled={busy} className="btn-brass w-full py-2.5 disabled:opacity-60">Enregistrer le mot de passe</button>
      </form>
    );
  }

  return (
    <div className="rise mx-auto max-w-sm py-12">
      <h1 className="gilt text-center text-4xl">Nouveau mot de passe</h1>
      <p className="fleuron my-5 text-lg">❦</p>
      <div className="panel space-y-4 p-5">{body}</div>
    </div>
  );
}
