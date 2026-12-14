"use client";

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
        : await auth.signUp({ email, password });
    setBusy(false);
    if (error) setMsg(error.message);
    else if (mode === "up") setMsg("Compte créé. Vérifie tes e-mails pour confirmer ton adresse, puis connecte-toi.");
  }

  return (
    <div className="rise mx-auto max-w-sm py-12">
      <p className="gilt text-center text-5xl">Ex libris</p>
      <p className="fleuron my-5 text-lg">❦</p>
      <form onSubmit={submit} className="panel space-y-3 p-5">
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail" className="field" autoComplete="email" />
        <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mot de passe" className="field" autoComplete={mode === "in" ? "current-password" : "new-password"} />
        <button disabled={busy} className="btn-brass w-full py-2.5 disabled:opacity-60">
          {mode === "in" ? "Entrer dans la bibliothèque" : "Créer mon compte"}
        </button>
        {msg && <p className="text-sm text-parchment-dim">{msg}</p>}
      </form>
      <button onClick={() => setMode(mode === "in" ? "up" : "in")} className="mt-4 w-full text-center text-sm text-brass">
        {mode === "in" ? "Pas encore de compte ? En créer un" : "J'ai déjà un compte"}
      </button>
    </div>
  );
}
