"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";
import { authMessage, type AuthMessage } from "@/lib/authErrors";
import { Turnstile, TURNSTILE_SITE_KEY } from "@/components/Turnstile";

type Mode = "in" | "up" | "reset";

/** Renvoi de l'e-mail de confirmation : une minute d'attente entre deux envois (comme Supabase), 3 renvois au plus. */
const RESEND_COOLDOWN_S = 60;
const RESEND_MAX = 3;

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
  // Adresse en attente de confirmation : affiche l'écran « Vérifie ta boîte mail » à la place du formulaire.
  const [pending, setPending] = useState<string | null>(null);
  const [pendingFromSignIn, setPendingFromSignIn] = useState(false);
  const [resends, setResends] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const cooldown = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));

  useEffect(() => {
    if (!cooldownUntil) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [cooldownUntil]);

  useEffect(() => {
    if (!isCloud || session) router.replace("/");
  }, [session, router]);

  function switchTo(m: Mode) {
    setPending(null);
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
    let needsConfirmation = false;
    let err;
    if (mode === "up") {
      const res = await auth.signUp({ email, password, options: { emailRedirectTo: `${window.location.origin}/confirmer`, captchaToken } });
      err = res.error;
      // Pas de session : l'adresse doit être confirmée. (Si le compte existe déjà, Supabase répond de la même façon
      // sans envoyer d'e-mail : on ne révèle pas quelles adresses sont inscrites.)
      needsConfirmation = !res.error && !res.data.session;
    } else if (mode === "in") {
      err = (await auth.signInWithPassword({ email, password, options: { captchaToken } })).error;
    } else {
      err = (await auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/mot-de-passe`, captchaToken })).error;
    }
    setBusy(false);
    if (needsCaptcha) setResetKey((k) => k + 1); // un jeton anti-robot ne sert qu'une fois
    // Connexion avant d'avoir confirmé l'adresse : même écran qu'après l'inscription, avec le renvoi du lien.
    if (err?.code === "email_not_confirmed") return awaitConfirmation(email, true);
    if (err) return setError(authMessage(err));
    if (needsConfirmation) return awaitConfirmation(email, false);
    // Même message que le compte existe ou non : on ne révèle pas quelles adresses sont inscrites.
    if (mode === "reset") setInfo("Si un compte existe pour cette adresse, tu vas recevoir un lien pour choisir un nouveau mot de passe. Pense à regarder les indésirables.");
  }

  function awaitConfirmation(address: string, fromSignIn: boolean) {
    setPending(address);
    setPendingFromSignIn(fromSignIn);
    setPassword("");
    setResends(0);
    // Juste après l'inscription, l'e-mail vient de partir : on attend une minute avant de proposer un renvoi.
    setCooldownUntil(fromSignIn ? 0 : Date.now() + RESEND_COOLDOWN_S * 1000);
    setNow(Date.now());
    setInfo(null);
  }

  async function resend() {
    if (!pending || cooldown > 0 || resends >= RESEND_MAX || (needsCaptcha && !captcha)) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: err } = await supabase().auth.resend({
      type: "signup",
      email: pending,
      options: { emailRedirectTo: `${window.location.origin}/confirmer`, captchaToken: captcha ?? undefined },
    });
    setBusy(false);
    if (needsCaptcha) setResetKey((k) => k + 1);
    setCooldownUntil(Date.now() + RESEND_COOLDOWN_S * 1000);
    setNow(Date.now());
    if (err) return setError(authMessage(err));
    setResends((n) => n + 1);
    setInfo("C'est envoyé. Le nouveau lien remplace l'ancien.");
  }

  const fieldError = (f: AuthMessage["field"]) =>
    error?.field === f ? (
      <p id={`err-${f}`} role="alert" className="mt-1 px-1 text-sm text-alert">
        {error.text}
      </p>
    ) : null;

  if (pending) {
    const exhausted = resends >= RESEND_MAX;
    return (
      <div className="rise mx-auto max-w-sm py-12">
        <h1 className="gilt text-center text-4xl">Vérifie ta boîte mail</h1>
        <p className="fleuron my-5 text-lg">❦</p>
        <div className="panel space-y-4 p-5">
          {pendingFromSignIn ? (
            <p role="alert">
              Ton adresse <strong className="break-all text-parchment">{pending}</strong> n&apos;est pas encore confirmée. Ouvre le lien
              reçu par e-mail à l&apos;inscription, ou demande-en un nouveau.
            </p>
          ) : (
            <p>
              Un lien de confirmation part vers <strong className="break-all text-parchment">{pending}</strong>. Ouvre-le pour activer
              ton compte, puis connecte-toi.
            </p>
          )}
          <p className="text-sm text-parchment-mute">
            Rien reçu après quelques minutes ? Regarde dans les indésirables, ou vérifie l&apos;adresse : une faute de frappe
            et le lien part ailleurs.
          </p>
          {exhausted ? (
            <p className="text-sm text-parchment-dim">
              Le lien a été renvoyé plusieurs fois. Attends un peu, puis réessaie depuis la connexion.
            </p>
          ) : (
            <>
              {needsCaptcha && cooldown === 0 && (
                <div>
                  <Turnstile onToken={setCaptcha} onError={() => setCaptchaDown(true)} resetKey={resetKey} />
                  {fieldError("captcha")}
                </div>
              )}
              <button
                type="button"
                onClick={resend}
                disabled={busy || cooldown > 0 || (needsCaptcha && !captcha)}
                className="btn-brass w-full py-2.5 disabled:opacity-60"
              >
                {cooldown > 0 ? `Renvoyer l'e-mail (dans ${cooldown} s)` : "Renvoyer l'e-mail"}
              </button>
            </>
          )}
          {fieldError("form")}
          {fieldError("email")}
          {info && (
            <p role="status" className="text-sm text-parchment-dim">
              {info}
            </p>
          )}
        </div>
        <button onClick={() => switchTo("in")} className="mt-4 w-full text-center text-sm text-brass">
          Retour à la connexion
        </button>
      </div>
    );
  }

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
