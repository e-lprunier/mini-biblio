"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, BellRing, CalendarHeart, Camera, Check, Gem, Loader2 } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { apiFetch } from "@/lib/apiFetch";
import { supabase } from "@/lib/supabase";
import { PREMIUM_PHOTOS, PRICES, quotaLine, type PlanChoice, type PremiumState } from "@/lib/premium";

const PERKS = [
  { Icon: Camera, title: `${PREMIUM_PHOTOS} photos de couverture par mois`, text: "Ajoute un livre en photographiant sa couverture, son dos ou sa page de titre.", soon: false },
  { Icon: BarChart3, title: "Statistiques de lecture", text: "Tes auteurs, tes genres et ton rythme, au fil des années.", soon: true },
  { Icon: CalendarHeart, title: "Bilan annuel détaillé", text: "Ton année de lecture racontée mois par mois.", soon: true },
];

const dateFr = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

export function Premium() {
  const params = useSearchParams();
  const { mode, session } = useLibrary();
  const [state, setState] = useState<PremiumState | null>(null);
  const [interested, setInterested] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const userId = mode === "cloud" ? (session?.user.id ?? null) : null;

  useEffect(() => {
    if (mode !== "cloud") return;
    let alive = true;
    apiFetch("/api/premium")
      .then((r) => (r.ok ? (r.json() as Promise<PremiumState>) : null))
      .then((s) => { if (alive && s) setState(s); })
      .catch(() => {});
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    if (!userId) return;
    let alive = true;
    supabase()
      .from("premium_interest")
      .select("user_id")
      .maybeSingle()
      .then(({ data, error }) => { if (alive && !error) setInterested(Boolean(data)); });
    return () => { alive = false; };
  }, [userId]);

  async function toggleInterest() {
    if (!userId || interested === null) return;
    setBusy("interest");
    const t = supabase().from("premium_interest");
    const { error } = interested ? await t.delete().eq("user_id", userId) : await t.upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
    setBusy(null);
    if (error) return setMessage("Ça n'a pas marché. Réessaie dans un instant.");
    setInterested(!interested);
    setMessage(interested ? null : "C'est noté : on te préviendra au lancement.");
  }

  async function go(path: string, body?: object) {
    setBusy(path);
    setMessage(null);
    try {
      const r = await apiFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.url) return window.location.assign(data.url);
      setMessage(data.error ?? "Le paiement est indisponible. Réessaie dans un instant.");
    } catch {
      setMessage("Pas de connexion : réessaie dans un instant.");
    }
    setBusy(null);
  }

  const payments = state?.paymentsEnabled ?? false;
  const premium = state?.premium ?? false;

  return (
    <div className="rise mx-auto max-w-2xl space-y-8">
      <header className="space-y-2 text-center">
        <Gem size={34} className="mx-auto text-brass" aria-hidden />
        <h1 className="gilt text-4xl">Mini-biblio Premium</h1>
        <p className="text-parchment-dim">Pour soutenir le projet, et ajouter tes livres d&apos;une simple photo.</p>
      </header>

      {params.get("merci") && !premium && (
        <p className="panel p-4 text-center text-parchment" role="status">
          Merci ! Ton abonnement sera actif dans quelques secondes : recharge la page si besoin.
        </p>
      )}

      <ul className="space-y-3">
        {PERKS.map(({ Icon, title, text, soon }) => (
          <li key={title} className="panel flex items-start gap-3 p-4">
            <Icon size={20} className="mt-0.5 shrink-0 text-brass" aria-hidden />
            <span>
              <span className="block text-parchment">
                {title}
                {soon && <span className="ml-2 text-[0.75rem] italic text-parchment-mute">à venir</span>}
              </span>
              <span className="block text-sm text-parchment-mute">{text}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-center text-sm text-parchment-mute">
        Sans Premium, tout le reste reste gratuit : bibliothèque, scan, recherche, recommandations, amis. Et 3 photos offertes pour essayer.
      </p>

      {premium ? (
        <section className="panel space-y-3 p-5 text-center" aria-label="Ton abonnement">
          <p className="flex items-center justify-center gap-2 text-parchment">
            <Check size={18} className="text-brass" /> Tu es Premium
            {state?.periodEnd && <span className="text-parchment-mute">jusqu&apos;au {dateFr(state.periodEnd)}</span>}
          </p>
          {state?.photos && <p className="text-sm text-parchment-mute">Photos : {quotaLine(state.photos)}</p>}
          {payments && state?.hasStripe && (
            <button onClick={() => go("/api/premium/portal")} disabled={busy !== null} className="btn-ghost inline-flex items-center gap-2 px-5 py-2.5">
              {busy === "/api/premium/portal" && <Loader2 size={16} className="animate-spin" />} Gérer mon abonnement
            </button>
          )}
        </section>
      ) : (
        <section className="space-y-4" aria-label="Formules">
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(PRICES) as PlanChoice[]).map((plan) => (
              <div key={plan} className="panel space-y-1 p-5 text-center">
                <p className="gilt text-3xl">{PRICES[plan].amount} €</p>
                <p className="text-parchment-dim">par {PRICES[plan].per}</p>
                {plan === "yearly" && <p className="text-sm text-brass">soit 11 € d&apos;économie sur un an</p>}
                {payments && userId && (
                  <button onClick={() => go("/api/premium/checkout", { plan })} disabled={busy !== null} className="btn-brass mt-3 inline-flex w-full items-center justify-center gap-2 py-2.5">
                    {busy === "/api/premium/checkout" && <Loader2 size={16} className="animate-spin" />} Choisir
                  </button>
                )}
              </div>
            ))}
          </div>

          {!payments && (
            <div className="space-y-3 text-center">
              <button disabled className="btn-brass w-full py-2.5 opacity-60">Bientôt disponible</button>
              {userId ? (
                <button onClick={toggleInterest} disabled={busy !== null || interested === null} aria-pressed={interested ?? false}
                  className="btn-ghost inline-flex items-center justify-center gap-2 px-5 py-2.5">
                  {interested ? <Check size={17} /> : <BellRing size={17} />}
                  {interested ? "On te préviendra au lancement" : "Me prévenir au lancement"}
                </button>
              ) : (
                <p className="text-sm text-parchment-mute">
                  <Link href="/connexion" className="text-brass underline-offset-4 hover:underline">Connecte-toi</Link> pour qu&apos;on te prévienne du lancement.
                </p>
              )}
            </div>
          )}
          {payments && !userId && (
            <p className="text-center text-sm text-parchment-mute">
              <Link href="/connexion" className="text-brass underline-offset-4 hover:underline">Connecte-toi</Link> pour t&apos;abonner.
            </p>
          )}
          {payments && <p className="text-center text-xs italic text-parchment-mute">Paiement sécurisé par Stripe. Résiliable à tout moment depuis cette page.</p>}
        </section>
      )}

      {message && <p className="text-center text-parchment-dim" role="status">{message}</p>}

      <p className="text-center text-xs text-parchment-mute">
        Voir les <Link href="/conditions" className="underline underline-offset-4">conditions</Link> et la{" "}
        <Link href="/confidentialite" className="underline underline-offset-4">politique de confidentialité</Link>.
      </p>
    </div>
  );
}
