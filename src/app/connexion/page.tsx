"use client";

import Link from "next/link";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";

export default function LoginPage() {
  const { session } = useLibrary();
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isCloud || session) router.replace("/");
  }, [session, router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const auth = supabase().auth;
    const { error } =
      mode === "in"
        ? await auth.signInWithPassword({ email, password })
        : await auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin } });
    setBusy(false);
    if (error) setMsg(error.message);
    else if (mode === "up") setMsg("Compte créé. Vérifie tes e-mails pour confirmer ton adresse, puis connecte-toi.");
  }

  return (
    <div className="rise mx-auto max-w-sm py-12">
      <p className="gilt text-center text-5xl">Ex libris</p>
      <p className="mt-3 text-center italic text-parchment-dim">Ta bibliothèque, dans ta poche.</p>
      <p className="fleuron my-5 text-lg">❦</p>
      <div className="panel space-y-4 p-5">
      <button
        type="button"
        onClick={() => supabase().auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } })}
        className="flex w-full items-center justify-center gap-3 rounded-full bg-parchment py-2.5 font-semibold text-ink transition hover:brightness-105"
      >
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        Continuer avec Google
      </button>
      <p className="fleuron text-xs smallcaps">ou</p>
      <form onSubmit={submit} className="space-y-3">
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail" className="field" autoComplete="email" />
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe" className="field" autoComplete={mode === "in" ? "current-password" : "new-password"} />
        <button disabled={busy} className="btn-brass w-full py-2.5 disabled:opacity-60">
          {mode === "in" ? "Entrer dans la bibliothèque" : "Créer mon compte"}
        </button>
        {msg && <p className="text-sm text-parchment-dim">{msg}</p>}
      </form>
      </div>
      <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-4 w-full text-center text-sm text-brass">
        {mode === "in" ? "Pas encore de compte ? En créer un" : "J'ai déjà un compte"}
      </button>
      <p className="mt-6 text-center text-xs text-parchment-mute">
        En continuant, vous acceptez les{" "}
        <Link href="/conditions" className="underline underline-offset-2">conditions d&apos;utilisation</Link> et la{" "}
        <Link href="/confidentialite" className="underline underline-offset-2">politique de confidentialité</Link>.
      </p>
    </div>
  );
}
