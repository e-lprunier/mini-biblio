"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";
import { authMessage, type AuthMessage } from "@/lib/authErrors";
import { Turnstile, TURNSTILE_SITE_KEY } from "@/components/Turnstile";

type Mode = "in" | "up" | "reset";

const SUBMIT: Record<Mode, string> = {
  in: "Entrer dans la bibliothèque",
  up: "Créer mon compte",
  reset: "Recevoir le lien",
};

export function Login() {
  const { session } = useLibrary();
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("mode") === "reset" ? "reset" : "in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<AuthMessage | null>(null);
  const [info, setInfo] = useState<string | null>(params.get("compte") === "supprime" ? "Ton compte et toutes tes données ont été supprimés." : null);
  const [busy, setBusy] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [captchaDown, setCaptchaDown] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const needsCaptcha = Boolean(TURNSTILE_SITE_KEY);

  useEffect(() => {
    if (!isCloud || session) router.replace("/");
  }, [session, router]);

  function switchTo(m: Mode) {
    setMode(m);
    setError(null);
    setInfo(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (needsCaptcha && !captcha) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const auth = supabase().auth;
    const captchaToken = captcha ?? undefined;
    const { error: err } =
      mode === "in"
        ? await auth.signInWithPassword({ email, password, options: { captchaToken } })
        : mode === "up"
          ? await auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin, captchaToken } })
          : await auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/mot-de-passe`, captchaToken });
    setBusy(false);
    if (needsCaptcha) setResetKey((k) => k + 1); // un jeton anti-robot ne sert qu'une fois
    if (err) return setError(authMessage(err));
    if (mode === "up") setInfo("Compte créé. Vérifie tes e-mails pour confirmer ton adresse, puis connecte-toi.");
    // Même message que le compte existe ou non : on ne révèle pas quelles adresses sont inscrites.
    if (mode === "reset") setInfo("Si un compte existe pour cette adresse, tu vas recevoir un lien pour choisir un nouveau mot de passe. Pense à regarder les indésirables.");
  }

  const fieldError = (f: AuthMessage["field"]) =>
    error?.field === f ? (
      <p id={`err-${f}`} role="alert" className="mt-1 px-1 text-sm text-alert">
        {error.text}
      </p>
    ) : null;

  return (
    <div className="rise mx-auto max-w-sm py-12">
      <h1 className="gilt text-center text-5xl">Ex libris</h1>
      <p className="mt-3 text-center italic text-parchment-dim">Ta bibliothèque, dans ta poche.</p>
      <p className="mt-2 text-center text-parchment-mute">Range tes livres, note-les, reçois des idées de lecture.</p>
      <p className="fleuron my-5 text-lg">❦</p>
      <div className="panel space-y-4 p-5">
        {mode !== "reset" && (
          <>
            <button
              type="button"
              onClick={() => supabase().auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } })}
              className="flex w-full items-center justify-center gap-3 rounded-full bg-parchment py-2.5 font-semibold text-ink transition hover:brightness-105"
            >
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
              Continuer avec Google
            </button>
            <p className="fleuron text-xs smallcaps">ou</p>
          </>
        )}
        {mode === "reset" && (
          <p className="text-sm text-parchment-dim">Indique l&apos;e-mail de ton compte : tu recevras un lien pour choisir un nouveau mot de passe.</p>
        )}
        <form onSubmit={submit} className="space-y-3">
          <div>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail"
              aria-label="E-mail"
              aria-invalid={error?.field === "email" || undefined}
              aria-describedby={error?.field === "email" ? "err-email" : undefined}
              className="field"
              autoComplete="email"
            />
            {fieldError("email")}
          </div>
          {mode !== "reset" && (
            <div>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mot de passe"
                aria-label="Mot de passe"
                aria-invalid={error?.field === "password" || undefined}
                aria-describedby={error?.field === "password" ? "err-password" : mode === "up" ? "pwd-rule" : undefined}
                className="field"
                autoComplete={mode === "in" ? "current-password" : "new-password"}
              />
              {fieldError("password")}
              {mode === "up" && error?.field !== "password" && (
                <p id="pwd-rule" className="mt-1 px-1 text-sm text-parchment-mute">8 caractères minimum.</p>
              )}
              {mode === "in" && (
                <button type="button" onClick={() => switchTo("reset")} className="mt-1 px-1 py-2 text-sm text-brass">
                  Mot de passe oublié ?
                </button>
              )}
            </div>
          )}
          {needsCaptcha && (
            <div>
              <Turnstile onToken={setCaptcha} onError={() => setCaptchaDown(true)} resetKey={resetKey} />
              {fieldError("captcha")}
              {captchaDown && !captcha && (
                <p role="alert" className="mt-1 px-1 text-sm text-alert">
                  La vérification anti-robot ne se charge pas. Désactive un éventuel bloqueur de contenu, puis recharge la page.
                </p>
              )}
            </div>
          )}
          <button disabled={busy || (needsCaptcha && !captcha)} className="btn-brass w-full py-2.5 disabled:opacity-60">
            {needsCaptcha && !captcha && !captchaDown ? "Vérification anti-robot…" : SUBMIT[mode]}
          </button>
          {fieldError("form")}
          {info && (
            <p role="status" className="text-sm text-parchment-dim">
              {info}
            </p>
          )}
        </form>
      </div>
      {mode === "reset" ? (
        <button onClick={() => switchTo("in")} className="mt-4 w-full text-center text-sm text-brass">
          Retour à la connexion
        </button>
      ) : (
        <button onClick={() => switchTo(mode === "in" ? "up" : "in")} className="mt-4 w-full text-center text-sm text-brass">
          {mode === "in" ? "Pas encore de compte ? En créer un" : "J'ai déjà un compte"}
        </button>
      )}
      <p className="mt-6 text-center text-xs text-parchment-mute">
        En continuant, tu acceptes les{" "}
        <Link href="/conditions" className="underline underline-offset-2">conditions d&apos;utilisation</Link> et la{" "}
        <Link href="/confidentialite" className="underline underline-offset-2">politique de confidentialité</Link>.
      </p>
    </div>
  );
}
