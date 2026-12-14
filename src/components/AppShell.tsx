"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Library, ScanBarcode, UserRound } from "lucide-react";
import { useLibrary } from "@/lib/library";

export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { mode, session } = useLibrary();
  const hideNav = path === "/connexion" || (mode === "cloud" && !session);

  const tab = (href: string, label: string, Icon: typeof Library) => {
    const active = href === "/" ? path === "/" : path.startsWith(href);
    return (
      <Link
        href={href}
        className={`flex flex-col items-center gap-0.5 px-4 py-1 text-xs smallcaps transition-colors ${
          active ? "text-brass-light" : "text-parchment-mute hover:text-parchment-dim"
        }`}
      >
        <Icon size={22} strokeWidth={1.6} />
        {label}
      </Link>
    );
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col">
      <header className="sticky top-0 z-20 flex items-center justify-between px-5 pt-[max(env(safe-area-inset-top),0.9rem)] pb-3 backdrop-blur-md bg-wood-900/70 border-b border-brass/10">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="gilt text-[1.7rem] font-semibold leading-none">Mini-biblio</span>
          <span className="hidden sm:inline text-parchment-mute italic text-sm">ex libris</span>
        </Link>
        {!hideNav && (
          <nav className="hidden sm:flex items-center gap-2">
            <Link href="/" className="px-3 py-1.5 text-parchment-dim hover:text-brass-light">Bibliothèque</Link>
            <Link href="/profil" className="px-3 py-1.5 text-parchment-dim hover:text-brass-light">Profil</Link>
            <Link href="/ajouter" className="btn-brass flex items-center gap-2 px-4 py-1.5 text-[0.95rem]">
              <ScanBarcode size={18} /> Ajouter
            </Link>
          </nav>
        )}
      </header>

      <main className="flex-1 px-4 pb-32 pt-4 sm:px-6 sm:pb-12">{children}</main>

      {!hideNav && (
        <nav className="sm:hidden fixed inset-x-0 bottom-0 z-30 border-t border-brass/20 bg-wood-950/92 backdrop-blur-md pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2">
          <div className="mx-auto flex max-w-md items-end justify-around">
            {tab("/", "Biblio", Library)}
            <Link
              href="/ajouter"
              aria-label="Scanner un livre"
              className="btn-brass -mt-7 flex h-16 w-16 items-center justify-center !rounded-full ring-4 ring-wood-950"
            >
              <ScanBarcode size={28} strokeWidth={1.8} />
            </Link>
            {tab("/profil", "Profil", UserRound)}
          </div>
        </nav>
      )}
    </div>
  );
}
