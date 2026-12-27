"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";

/** Arrivée depuis le lien « Confirme ton adresse » reçu après l'inscription.
    - `?token_hash=…&type=email` (modèle d'e-mail de mini-biblio) : fonctionne même si le lien s'ouvre sur un autre
      appareil ou dans Safari alors que l'inscription s'est faite dans l'app installée ;
    - `?code=…` (modèle par défaut de Supabase) : la session est ouverte par le client Supabase, dans le même navigateur. */
export default function Page() {
  return (
    <Suspense>
      <Confirm />
    </Suspense>
  );
}

function Confirm() {
  const { session, ready } = useLibrary();
  const params = useSearchParams();
  const tokenHash = params.get("token_hash");
  const [verifying, setVerifying] = useState(Boolean(tokenHash));
  // Lien refusé par Supabase (expiré, déjà utilisé) : il revient avec ?error=…
  const [linkError, setLinkError] = useState(params.has("error") || params.has("error_code"));
  const started = useRef(false);

  useEffect(() => {
    if (!isCloud || started.current) return;
    started.current = true;
    if (!tokenHash) return;
    supabase()
      .auth.verifyOtp({ token_hash: tokenHash, type: "email" })
      .then(({ error }) => {
        if (error) setLinkError(true);
        window.history.replaceState(null, "", "/confirmer"); // le jeton ne doit pas rester dans l'historique
      })
      .finally(() => setVerifying(false));
  }, [tokenHash]);

  if (!isCloud) return <p className="py-20 text-center italic text-parchment-mute">Cette page nécessite la synchronisation en ligne.</p>;

  let body: React.ReactNode;
  if (verifying || (!ready && !linkError)) {
    body = <p className="italic text-parchment-mute">Vérification du lien…</p>;
  } else if (session) {
    body = (
      <>
        <p role="status">Ton adresse est confirmée. Bienvenue dans ta bibliothèque !</p>
        <p className="text-sm text-parchment-mute">
          Si tu utilises l&apos;app installée sur ton écran d&apos;accueil, ouvre-la et connecte-toi avec ton e-mail et ton mot de passe.
        </p>
        <Link href="/" className="btn-brass block w-full py-2.5 text-center">Entrer dans la bibliothèque</Link>
      </>
    );
  } else {
    body = (
      <>
        <p role="alert" className="text-parchment-dim">
          Ce lien a expiré ou a déjà servi. Si ton adresse est déjà confirmée, connecte-toi simplement ; sinon, connecte-toi
          pour recevoir un nouveau lien.
        </p>
        <Link href="/connexion" className="btn-brass block w-full py-2.5 text-center">Aller à la connexion</Link>
      </>
    );
  }

  return (
    <div className="rise mx-auto max-w-sm py-12">
      <h1 className="gilt text-center text-4xl">Adresse e-mail</h1>
      <p className="fleuron my-5 text-lg">❦</p>
      <div className="panel space-y-4 p-5">{body}</div>
    </div>
  );
}
