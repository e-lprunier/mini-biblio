"use client";

import { useEffect, useRef, useState } from "react";
import { LayoutGrid, X } from "lucide-react";
import type { Book } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { useImmersive } from "@/lib/useImmersive";
import { BookReveal } from "./BookReveal";
import { Closeup } from "./Closeup";
import { RoomScene } from "./RoomScene";
import type { Side } from "./constants";
import { useCameraFocus } from "./useCameraFocus";
import { useHintOnce } from "./useHintOnce";
import { useRoomShelves } from "./useRoomShelves";
import { useSceneFit } from "./useSceneFit";

type Picked = { book: Book; rect: DOMRect };

/** La bibliothèque en pièce : on s'approche d'un meuble, on sort un livre du rayon. */
export function Room({ books, onClassic }: { books: Book[]; onClassic: () => void }) {
  const [frame, scene] = useSceneFit();
  const { wishlist, reading, sections, owned } = useRoomShelves(books);
  const { focus, close, approach, back } = useCameraFocus();
  const [hint, dismissHint] = useHintOnce();
  const [picked, setPicked] = useState<Picked | null>(null);
  const pickedEl = useRef<HTMLElement | null>(null);
  const [othersFrom, setOthersFrom] = useState<HTMLElement | null>(null);

  // Écran immersif : le bandeau de l'app est masqué tant que la pièce est affichée (mobile)
  useImmersive();

  function onApproach(side: Side) {
    dismissHint();
    approach(side);
  }

  function pick(book: Book, rect: DOMRect, el: HTMLElement) {
    el.style.visibility = "hidden"; // le livre a quitté son rayon
    pickedEl.current = el;
    setPicked({ book, rect });
  }

  function putBack() {
    if (pickedEl.current) pickedEl.current.style.visibility = "";
    pickedEl.current = null;
    setPicked(null);
  }

  return (
    <div
      ref={frame}
      className="room fixed inset-0 z-10 sm:top-[4.35rem]" /* plein écran : la barre du bas flotte, translucide, sur la photo */
    >
      {scene?.contain && <div className="room-backdrop" aria-hidden />}

      {/* Bouton vers la vue liste, flottant sur la photo */}
      {!focus && (
        <button
          onClick={onClassic}
          aria-label="Vue liste et recherche"
          className="absolute left-1/2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-20 flex h-11 -translate-x-1/2 items-center justify-center gap-1.5 rounded-full px-4 bg-black/35 text-brass-light ring-1 ring-brass/30 backdrop-blur-md transition hover:bg-black/50 sm:top-3"
        >
          <LayoutGrid size={17} />
          <span className="smallcaps text-[0.8rem] tracking-[0.12em]">Liste</span>
        </button>
      )}

      <RoomScene
        scene={scene}
        focus={focus}
        close={close}
        wishlistCount={wishlist.length}
        ownedCount={owned.length}
        reading={reading}
        onApproach={onApproach}
        onPick={pick}
        onOthers={setOthersFrom}
      />

      {focus && (
        <Closeup side={focus} visible={close} wishlist={wishlist} sections={sections} onBack={back} onPick={pick} />
      )}

      {othersFrom && (
        <OthersPanel
          books={reading.slice(1)}
          onClose={() => {
            othersFrom.focus();
            setOthersFrom(null);
          }}
          onPick={(book, rect) => {
            const from = othersFrom;
            setOthersFrom(null);
            from.focus(); // le focus reviendra sur le livre rouge à la fermeture de la fiche
            pick(book, rect, from);
          }}
        />
      )}

      {hint && !focus && <RoomHint />}
      {picked && <BookReveal key={picked.book.id} book={picked.book} from={picked.rect} onClose={putBack} />}
    </div>
  );
}

/** Les autres lectures en cours, derrière le livre rouge de la table. */
function OthersPanel({ books, onClose, onPick }: { books: Book[]; onClose: () => void; onPick: (book: Book, rect: DOMRect) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="absolute inset-0 z-30 flex items-end justify-center bg-black/45 p-3 pb-[calc(env(safe-area-inset-bottom)+6rem)] sm:items-center sm:pb-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="others-title"
        className="panel rise w-full max-w-sm space-y-3 p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="others-title" className="font-display text-xl text-parchment">
            Aussi en cours
          </h2>
          <button onClick={onClose} aria-label="Fermer" className="flex h-11 w-11 items-center justify-center text-parchment-mute hover:text-parchment">
            <X size={18} />
          </button>
        </div>
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto">
          {books.map((b, i) => (
            <li key={b.id}>
              <button
                ref={i === 0 ? first : undefined}
                onClick={(e) => onPick(b, e.currentTarget.getBoundingClientRect())}
                className="flex min-h-11 w-full items-center gap-3 rounded-md p-1.5 text-left hover:bg-brass/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-brass"
              >
                <BookCover book={b} className="w-10 shrink-0" />
                <span className="min-w-0">
                  <span className="block leading-tight text-parchment line-clamp-2">{b.title}</span>
                  {b.author && <span className="block text-sm italic text-parchment-mute line-clamp-1">{b.author}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function RoomHint() {
  return (
    <p className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+6.2rem)] px-3 sm:bottom-3 text-center text-xs italic text-parchment-dim drop-shadow-[0_1px_2px_rgba(0,0,0,1)]">
      Touche une bibliothèque pour t&apos;en approcher
    </p>
  );
}
