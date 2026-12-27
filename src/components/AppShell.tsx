"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { Library, ScanBarcode, Sparkles, Star, UserRound, WifiOff, X } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { sendRememberedInvite, useFriends } from "@/lib/friends";

const TABS = [
  { href: "/", label: "Biblio", Icon: Library },
  { href: "/recommandations", label: "Recos", Icon: Sparkles },
  { href: "/ajouter", label: "Scanner", Icon: ScanBarcode, main: true },
  { href: "/wishlist", label: "Wishlist", Icon: Star },
  { href: "/profil", label: "Profil", Icon: UserRound },
];

/** Connexion réseau du navigateur (toujours « en ligne » côté serveur). */
function useOnline() {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("online", cb);
      window.addEventListener("offline", cb);
      return () => {
        window.removeEventListener("online", cb);
        window.removeEventListener("offline", cb);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}

const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
/** En deçà, un simple aller-retour vers une autre app : on ne recharge pas (un formulaire peut être en cours). */
const RELOAD_AFTER_HIDDEN_MS = 30_000;

/** L'app installée sur l'écran d'accueil (iPhone surtout) est souvent reprise telle quelle, sans recharger la page :
    elle resterait sur l'ancienne version après un déploiement. En revenant au premier plan après une absence,
    on demande au site sa version ; si elle a changé, on recharge pour prendre la nouvelle. */
function useReloadOnNewVersion() {
  useEffect(() => {
    if (APP_VERSION === "dev") return;
    let hiddenAt = 0;
    const onVisibility = async () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (!hiddenAt || Date.now() - hiddenAt < RELOAD_AFTER_HIDDEN_MS) return;
      hiddenAt = 0;
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version?: string };
        if (version && version !== "dev" && version !== APP_VERSION) window.location.reload();
      } catch {
        // Hors ligne : on garde la version en mémoire, la vérification se refera au prochain retour.
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  useReloadOnNewVersion();
  const { mode, session, error, dismissError, books, toast, dismissToast } = useLibrary();
  const online = useOnline();
  const signedOut = mode === "cloud" && !session;
  const hideNav = path === "/connexion" || signedOut;
  // Fiche d'un livre : l'onglet actif est celui d'où vient le livre (Wishlist ou Bibliothèque).
  const bookId = path.startsWith("/livre/") ? decodeURIComponent(path.slice(7)) : null;
  const section = bookId ? (books.find((b) => b.id === bookId)?.status === "wishlist" ? "/wishlist" : "/") : path;
  const isActive = (href: string) => (href === "/" ? section === "/" : section.startsWith(href));
  // Demandes d'ami reçues : pastille dorée sur l'onglet Profil.
  const uid = mode === "cloud" ? (session?.user.id ?? null) : null;
  const incoming = useFriends(uid).list.filter((r) => r.relation === "recue").length;
  // Invitation ouverte avant d'avoir un compte : la demande part dès la connexion.
  useEffect(() => {
    if (uid) sendRememberedInvite();
  }, [uid]);
  const badge = (href: string) =>
    href === "/profil" && incoming > 0 ? (
      <span
        className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brass px-1 text-[0.6rem] font-semibold leading-none text-wood-950"
        aria-label={`${incoming} demande${incoming > 1 ? "s" : ""} d'ami`}
      >
        {incoming}
      </span>
    ) : null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-brass/10 bg-wood-950/55 backdrop-saturate-150 px-5 pt-[max(env(safe-area-inset-top),0.9rem)] pb-3 backdrop-blur-md">
        <Link href="/" className="hit flex items-baseline gap-2">
          <span className="gilt text-[1.7rem] font-semibold leading-none">Mini-biblio</span>
          <span className="hidden italic text-parchment-mute text-sm sm:inline">ex libris</span>
        </Link>
        {!hideNav && (
          <nav className="hidden items-center gap-1 sm:flex">
            {TABS.filter((t) => !t.main).map((t) => (
              <Link
                key={t.href}
                href={t.href}
                data-shelf-target={t.href}
                aria-current={isActive(t.href) ? "page" : undefined}
                className={`relative px-3 py-1.5 ${isActive(t.href) ? "text-brass-light" : "text-parchment-dim hover:text-brass-light"}`}
              >
                {t.label}
                {badge(t.href)}
              </Link>
            ))}
            <Link href="/ajouter" className="btn-brass ml-2 flex items-center gap-2 px-4 py-1.5 text-[0.95rem]">
              <ScanBarcode size={18} /> Ajouter
            </Link>
          </nav>
        )}
        {signedOut && path !== "/connexion" && (
          <Link href="/connexion" className="btn-ghost px-4 py-1.5 text-sm">Créer ma bibliothèque</Link>
        )}
      </header>

      {!online && mode === "cloud" && (
        <p role="status" className="flex items-center justify-center gap-2 border-b border-brass/10 bg-black/40 px-4 py-1.5 text-center text-xs text-parchment-dim">
          <WifiOff size={14} className="shrink-0 text-brass" /> Hors connexion : tes modifications ne seront pas enregistrées.
        </p>
      )}

      <main className="flex-1 px-4 pb-32 pt-4 sm:px-6 sm:pb-12">{children}</main>

      {/* Message bref (« Annuler ») : au-dessus de la barre d'onglets sur mobile */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-[calc(max(env(safe-area-inset-bottom),0.5rem)+5.75rem)] z-40 mx-auto max-w-md sm:bottom-6">
        {toast && (
          <div key={toast.id} className="toast panel pointer-events-auto flex items-center gap-3 py-2.5 pl-4 pr-2 text-sm text-parchment shadow-[0_12px_30px_-10px_rgba(0,0,0,0.9)]">
            <p className="min-w-0 flex-1 truncate">{toast.text}</p>
            {toast.undo && (
              <button onClick={toast.undo} className="hit shrink-0 px-2 py-1 font-semibold text-brass-light">
                Annuler
              </button>
            )}
            <button onClick={dismissToast} aria-label="Fermer le message" className="hit shrink-0 p-1.5 text-parchment-mute">
              <X size={16} />
            </button>
          </div>
        )}
      </div>

      {/* Erreur d'enregistrement ou de chargement : visible sur toutes les pages, y compris la pièce plein écran. */}
      {error && (
        <div
          role="alert"
          className="panel border-leather fixed inset-x-4 top-[calc(env(safe-area-inset-top)+0.75rem)] z-50 mx-auto flex max-w-md items-start gap-3 p-3 text-sm text-alert"
        >
          <p className="flex-1">{error}</p>
          <button onClick={dismissError} aria-label="Fermer le message" className="-m-2 p-2 text-parchment-mute">
            <X size={16} />
          </button>
        </div>
      )}

      {!hideNav && (
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-brass/15 bg-gradient-to-b from-wood-950/55 to-wood-950/80 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur-xl backdrop-saturate-150 sm:hidden" /* verre fumé : la page se voit dessous, jusqu'au bord */>
          <div className="mx-auto grid max-w-md grid-cols-5 items-end">
            {TABS.map(({ href, label, Icon, main }) =>
              main ? (
                <Link
                  key={href}
                  href={href}
                  aria-label="Scanner un livre"
                  aria-current={isActive(href) ? "page" : undefined}
                  className="btn-brass mx-auto -mt-7 flex h-16 w-16 items-center justify-center !rounded-full ring-4 ring-wood-950/70"
                >
                  <Icon size={28} strokeWidth={1.8} />
                </Link>
              ) : (
                <Link
                  key={href}
                  href={href}
                  data-shelf-target={href}
                  aria-current={isActive(href) ? "page" : undefined}
                  className={`flex flex-col items-center gap-0.5 py-1 text-[0.7rem] smallcaps transition-colors ${
                    isActive(href) ? "text-brass-light" : "text-parchment-mute hover:text-parchment-dim"
                  }`}
                >
                  <span className="relative">
                    <Icon size={22} strokeWidth={1.6} />
                    {badge(href)}
                  </span>
                  {label}
                </Link>
              ),
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
