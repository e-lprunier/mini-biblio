"use client";

import { useRef, useState } from "react";
import { LayoutGrid } from "lucide-react";
import type { Book } from "@/lib/types";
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
      />

      {focus && (
        <Closeup side={focus} visible={close} wishlist={wishlist} sections={sections} onBack={back} onPick={pick} />
      )}

      {hint && !focus && <RoomHint />}
      {picked && <BookReveal key={picked.book.id} book={picked.book} from={picked.rect} onClose={putBack} />}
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
