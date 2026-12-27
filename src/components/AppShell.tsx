"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Library, ScanBarcode, Sparkles, Star, UserRound, X } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { sendRememberedInvite, useFriends } from "@/lib/friends";

const TABS = [
  { href: "/", label: "Biblio", Icon: Library },
  { href: "/recommandations", label: "Recos", Icon: Sparkles },
  { href: "/ajouter", label: "Scanner", Icon: ScanBarcode, main: true },
  { href: "/wishlist", label: "Wishlist", Icon: Star },
  { href: "/profil", label: "Profil", Icon: UserRound },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { mode, session, error, dismissError, books } = useLibrary();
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

      <main className="flex-1 px-4 pb-32 pt-4 sm:px-6 sm:pb-12">{children}</main>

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
