"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { BookOpen, X } from "lucide-react";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { BookCover } from "@/components/BookCover";
import { Stars } from "@/components/Stars";
import { StatusPicker } from "@/components/StatusPicker";
import { spineColor } from "@/components/Shelf";

type Phase = "start" | "pull" | "fly" | "open" | "closing";

/** Le livre sort du rayon (ou se soulève de la table), vole au centre et devient une carte. */
export function BookReveal({ book, from, onClose }: { book: Book; from: DOMRect; onClose: () => void }) {
  const { update, setStatus, books } = useLibrary();
  const live = books.find((b) => b.id === book.id) ?? book; // reflète les changements (note, statut)
  const [phase, setPhase] = useState<Phase>("start");
  const [vp] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));

  useEffect(() => {
    const raf = requestAnimationFrame(() => setPhase("pull"));
    const t1 = setTimeout(() => setPhase("fly"), 260);
    const t2 = setTimeout(() => setPhase("open"), 260 + 620);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function close() {
    setPhase("closing");
    setTimeout(onClose, 480);
  }

  // Position finale de la couverture : centrée, en haut de l'écran
  const w = Math.min(vp.w * 0.42, 190);
  const target = { left: (vp.w - w) / 2, top: Math.max(56, vp.h * 0.07), width: w, height: w * 1.5 };
  const atShelf = phase === "start" || phase === "pull" || phase === "closing";
  const box = atShelf ? { left: from.left, top: from.top, width: from.width, height: from.height } : target;

  const flying = phase === "fly" || phase === "open";
  const panelOpen = phase === "open";

  // Rendu dans <body> : au-dessus de la barre du bas
  return createPortal(
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal aria-label={book.title}>
      {/* Pénombre */}
      <button
        aria-label="Fermer"
        onClick={close}
        className="absolute inset-0 bg-wood-950/75 backdrop-blur-[3px] transition-opacity duration-500"
        style={{ opacity: phase === "start" || phase === "closing" ? 0 : 1 }}
      />

      {/* Le livre */}
      <div
        className="pointer-events-none fixed [perspective:900px]"
        style={{
          ...box,
          transition:
            phase === "pull"
              ? "transform 0.26s cubic-bezier(.3,.7,.2,1)"
              : "left .62s cubic-bezier(.2,.8,.2,1), top .62s cubic-bezier(.2,.8,.2,1), width .62s cubic-bezier(.2,.8,.2,1), height .62s cubic-bezier(.2,.8,.2,1), opacity .45s, transform .45s",
          transform: phase === "pull" ? "translateY(-10px) scale(1.15)" : "none",
          opacity: phase === "closing" ? 0 : 1,
          zIndex: 2,
        }}
      >
        <div
          className="relative h-full w-full transition-transform duration-[620ms] [transform-style:preserve-3d]"
          style={{ transform: flying ? "rotateY(0deg)" : "rotateY(-70deg)" }}
        >
          {/* tranche (visible au départ) */}
          <div
            className="absolute inset-0 rounded-[2px] transition-opacity duration-300"
            style={{
              opacity: flying ? 0 : 1,
              background: `linear-gradient(90deg, rgba(0,0,0,.3), rgba(255,255,255,.08) 35%, rgba(0,0,0,.25)), ${spineColor(book.title)}`,
              boxShadow: "0 18px 30px -10px rgba(0,0,0,.9)",
            }}
          />
          {/* couverture */}
          <div className="absolute inset-0 transition-opacity duration-500" style={{ opacity: flying ? 1 : 0 }}>
            <BookCover book={live} className="h-full w-full shadow-[0_30px_60px_-12px_rgba(0,0,0,0.95)]" />
          </div>
        </div>
      </div>

      {/* La fiche qui se déplie sous la couverture */}
      <div
        className="fixed inset-x-0 bottom-0 z-[1] mx-auto max-w-md px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] transition-all duration-500"
        style={{ top: target.top + target.height + 14, opacity: panelOpen ? 1 : 0, transform: panelOpen ? "none" : "translateY(24px)", pointerEvents: panelOpen ? "auto" : "none" }}
      >
        <div className="panel flex max-h-full flex-col overflow-hidden">
          <div className="flex items-start gap-3 p-4 pb-2">
            <div className="min-w-0 flex-1">
              <p className="font-display text-2xl font-semibold leading-tight text-parchment line-clamp-2">{live.title}</p>
              <p className="italic text-brass-light line-clamp-1">{live.author}</p>
            </div>
            <button onClick={close} aria-label="Remettre le livre en place" className="btn-ghost shrink-0 p-2">
              <X size={18} />
            </button>
          </div>
          <div className="no-scrollbar flex-1 space-y-3 overflow-y-auto px-4 pb-4">
            <Stars value={live.rating} onChange={(rating) => update(live.id, { rating })} size={24} />
            <StatusPicker value={live.status} onChange={(s) => setStatus(live, s)} />
            {live.summary ? (
              <p className="text-[0.95rem] leading-relaxed text-parchment-dim">{live.summary}</p>
            ) : (
              <p className="text-sm italic text-parchment-mute">Pas encore de résumé pour ce livre.</p>
            )}
            <Link href={`/livre/${live.id}`} className="btn-brass flex items-center justify-center gap-2 py-2.5">
              <BookOpen size={17} /> Voir la fiche
            </Link>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
