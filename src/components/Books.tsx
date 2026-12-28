"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { LayoutGrid, LibraryBig, Sparkle } from "lucide-react";
import type { Book } from "@/lib/types";
import { Shelf } from "./Shelf";
import { BookCover } from "./BookCover";
import { Stars } from "./Stars";

export type View = "etagere" | "grille";

/** Vue étagère / grille, mémorisée dans le navigateur. */
export function useView(): [View, (v: View) => void] {
  const [view, setView] = useState<View>("etagere");
  useEffect(() => {
    try {
      const v = localStorage.getItem("mini-biblio:view");
      if (v === "grille") queueMicrotask(() => setView("grille"));
    } catch {
      /* stockage indisponible */
    }
  }, []);
  return [
    view,
    (v) => {
      setView(v);
      try {
        localStorage.setItem("mini-biblio:view", v);
      } catch {
        /* stockage indisponible */
      }
    },
  ];
}

export function ViewToggle({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <div className="flex rounded-full border border-brass/25 p-0.5">
      {(["etagere", "grille"] as const).map((v) => (
        <button
          key={v}
          onClick={() => onChange(v)}
          aria-label={v === "etagere" ? "Vue étagère" : "Vue grille"}
          className={`hit rounded-full p-2 ${view === v ? "bg-brass/20 text-brass-light" : "text-parchment-mute"}`}
        >
          {v === "etagere" ? <LibraryBig size={18} /> : <LayoutGrid size={18} />}
        </button>
      ))}
    </div>
  );
}

/** Liste de livres en étagère ou en grille. `hrefBase` permet de désactiver les liens (profil public). */
export function Books({
  books,
  view,
  variant = "library",
  linkable = true,
  onOpen,
}: {
  books: Book[];
  view: View;
  variant?: "library" | "wishlist";
  linkable?: boolean;
  /** Livre d'un autre lecteur : un tap ouvre sa fiche en lecture seule. */
  onOpen?: (book: Book) => void;
}) {
  if (view === "etagere") return <Shelf books={books} variant={variant} linkable={linkable} onPick={onOpen && ((b) => onOpen(b))} />;
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-5">
      {books.map((b) => {
        const ghost = variant === "wishlist" || !b.owned;
        const inner = (
          <>
            <div className="relative">
              <BookCover book={b} className={`transition-transform group-hover:-translate-y-1 ${ghost ? "opacity-55 saturate-50" : ""}`} />
              {ghost && <span className="absolute inset-0 rounded-[3px_8px_8px_3px] border-[1.5px] border-dashed border-brass/60" />}
              {variant === "wishlist" && (
                <span className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-brass text-ink shadow">
                  <Sparkle size={13} />
                </span>
              )}
            </div>
            <p className="mt-2 text-[0.9rem] leading-tight text-parchment line-clamp-2">{b.title}</p>
            {b.rating ? <Stars value={b.rating} size={12} /> : <p className="text-xs italic text-parchment-mute line-clamp-1">{b.author}</p>}
          </>
        );
        return linkable ? (
          <Link key={b.id} href={`/livre/${b.id}`} className="group">{inner}</Link>
        ) : onOpen ? (
          <button key={b.id} type="button" onClick={() => onOpen(b)} className="group text-left" aria-label={`${b.title} — ${b.author}`}>{inner}</button>
        ) : (
          <div key={b.id} className="group" title={`${b.title} — ${b.author}`}>{inner}</div>
        );
      })}
    </div>
  );
}
