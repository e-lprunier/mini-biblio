"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Book } from "@/lib/types";
import { Shelf } from "@/components/Shelf";
import type { Side } from "./constants";
import type { RoomSection } from "./useRoomShelves";

/** Gros plan sur une bibliothèque : ses rayonnages, par-dessus la pièce floutée. */
export function Closeup({
  side,
  visible,
  wishlist,
  sections,
  onBack,
  onPick,
}: {
  side: Side;
  visible: boolean;
  wishlist: Book[];
  sections: RoomSection[];
  onBack: () => void;
  onPick: (book: Book, rect: DOMRect, el: HTMLElement) => void;
}) {
  return (
    <div
      className="closeup"
      style={{
        opacity: visible ? 1 : 0,
        pointerEvents: visible ? "auto" : "none",
      }}
    >
      <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-wood-950 to-transparent px-3 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.6rem)]">
        <button
          onClick={onBack}
          className="btn-ghost flex items-center gap-1.5 bg-wood-950/60 px-3 py-1.5 text-sm backdrop-blur"
        >
          <ArrowLeft size={15} /> La pièce
        </button>
        <span className="brass-plate text-sm">
          {side === "left" ? "Wishlist" : "Ma bibliothèque"}
        </span>
      </div>

      {side === "left" ? (
        wishlist.length ? (
          <div className="space-y-2">
            <p className="px-1 text-sm italic text-parchment-mute">
              Les livres qui me font envie — touche-en un pour le sortir du
              rayon.
            </p>
            <Shelf books={wishlist} variant="wishlist" onPick={onPick} />
            <Link href="/wishlist" className="hit block px-1 pt-1 text-sm text-brass underline-offset-4 hover:underline">
              La liste, et où les trouver en librairie →
            </Link>
          </div>
        ) : (
          <p className="py-16 text-center italic text-parchment-mute">
            Aucun livre en wishlist pour l&apos;instant.
          </p>
        )
      ) : (
        <div className="space-y-5">
          {sections.map((s) => (
            <section key={s.label} className="space-y-2">
              <div className="flex items-baseline gap-2 px-1">
                <span className="brass-plate text-xs">{s.label}</span>
                <span className="text-xs text-parchment-mute">
                  {s.books.length}
                </span>
              </div>
              <Shelf books={s.books} onPick={onPick} />
            </section>
          ))}
          {sections.length === 0 && (
            <p className="py-16 text-center italic text-parchment-mute">
              Les rayonnages sont vides.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
