"use client";

import { useEffect, useRef } from "react";

/** Clé publique Cloudflare Turnstile. Sans elle (mode local, avant configuration), pas de CAPTCHA. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

type TurnstileApi = {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile indisponible")));
    s.onerror = () => {
      loading = null;
      reject(new Error("Turnstile indisponible"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** Vérification anti-robot (Supabase Auth la contrôle côté serveur).
    `onToken(null)` quand le jeton expire ou échoue ; changer `resetKey` demande un nouveau jeton (un jeton ne sert qu'une fois). */
export function Turnstile({ onToken, onError, resetKey }: { onToken: (token: string | null) => void; onError?: () => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const cbs = useRef({ onToken, onError });
  useEffect(() => {
    cbs.current = { onToken, onError };
  }, [onToken, onError]);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let cancelled = false;
    loadTurnstile()
      .then((ts) => {
        if (cancelled || !box.current) return;
        widget.current = ts.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: "dark",
          language: "fr",
          appearance: "interaction-only", // invisible sauf si Cloudflare a un doute
          callback: (t: string) => cbs.current.onToken(t),
          "expired-callback": () => cbs.current.onToken(null),
          "error-callback": () => {
            cbs.current.onToken(null);
            cbs.current.onError?.();
          },
        });
      })
      .catch(() => cbs.current.onError?.());
    return () => {
      cancelled = true;
      if (widget.current) window.turnstile?.remove(widget.current);
      widget.current = null;
    };
  }, []);

  useEffect(() => {
    if (resetKey && widget.current) {
      cbs.current.onToken(null);
      window.turnstile?.reset(widget.current);
    }
  }, [resetKey]);

  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={box} className="flex justify-center empty:hidden" />;
}
