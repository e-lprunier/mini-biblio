"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, LayoutGrid } from "lucide-react";

const RATIO = 1536 / 2720; // proportions de la photo
import type { Book } from "@/lib/types";
import { Shelf, spineColor } from "@/components/Shelf";
import { BookReveal } from "./BookReveal";
import { useImmersive } from "@/lib/useImmersive";

type Side = "left" | "right";

const plural = (n: number) => `${n} livre${n > 1 ? "s" : ""}`;
type Picked = { book: Book; rect: DOMRect };

/* Repères dans la photo (en % de l'image 1536 × 2720) */
const SPOTS = {
  left: { left: 0, top: 4, width: 33, height: 67 }, // bibliothèque de gauche : Wishlist
  right: { left: 69, top: 4, width: 31, height: 67 }, // bibliothèque de droite : mes livres
  table: { left: 25, top: 67.6, width: 48, height: 3.7 }, // plateau de la table basse (mesuré)
  lamp: { x: 49, y: 60 }, // abat-jour
};

/* Caméra : on ramène le centre de la bibliothèque au centre de l'écran, puis on s'approche. */
const CAMERA: Record<Side, string> = {
  left: "scale(2.5) translate(33.5%, 12%)",
  right: "scale(2.5) translate(-34.5%, 12%)",
};

export function Room({
  books,
  onClassic,
}: {
  books: Book[];
  onClassic: () => void;
}) {
  const [focus, setFocus] = useState<Side | null>(null);
  const [close, setClose] = useState(false); // gros plan affiché (après le zoom)
  const [picked, setPicked] = useState<Picked | null>(null);
  const [hint, setHint] = useState(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pickedEl = useRef<HTMLElement | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<{ w: number; h: number; contain?: boolean } | null>(null);

  // La photo couvre tout l'écran disponible en gardant ses proportions (« cover ») :
  // la scène est donc parfois plus large que l'écran, et les repères restent en % de la photo.
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      const r = w / h;
      if (r > RATIO * 1.3)
        setScene({ w: h * RATIO, h }); // écran large : photo entière (« contain »)
      else setScene(r > RATIO ? { w, h: w / RATIO } : { w: h * RATIO, h }); // téléphone : plein écran (« cover »)
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Écran immersif : le bandeau de l'app est masqué tant que la pièce est affichée (mobile)
  useImmersive();

  const wishlist = useMemo(
    () => books.filter((b) => b.status === "wishlist"),
    [books],
  );
  const reading = useMemo(
    () => books.filter((b) => b.status === "en_cours"),
    [books],
  );
  const sections = useMemo(
    () =>
      [
        { label: "À lire", books: books.filter((b) => b.status === "pile") },
        { label: "Lus", books: books.filter((b) => b.status === "lu") },
        {
          label: "Abandonnés",
          books: books.filter((b) => b.status === "abandonne"),
        },
      ].filter((s) => s.books.length > 0),
    [books],
  );
  const owned = useMemo(() => sections.flatMap((s) => s.books), [sections]);

  useEffect(() => {
    try {
      if (sessionStorage.getItem("mini-biblio:piece-vue"))
        queueMicrotask(() => setHint(false));
    } catch {
      /* stockage indisponible */
    }
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  function approach(side: Side) {
    setHint(false);
    try {
      sessionStorage.setItem("mini-biblio:piece-vue", "1");
    } catch {
      /* stockage indisponible */
    }
    setFocus(side);
    later(() => setClose(true), 820);
  }

  function back() {
    setClose(false);
    later(() => setFocus(null), 260);
  }

  /** Une seule transition de caméra à la fois : la précédente est annulée.
      Sinon un tap juste après « retour » relançait le zoom, puis le `setFocus(null)` en attente tombait en plein zoom. */
  function later(fn: () => void, ms: number) {
    timers.current.forEach(clearTimeout);
    timers.current.length = 0; // on vide le tableau sur place : l'effet de nettoyage en garde la référence
    timers.current.push(setTimeout(fn, ms));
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
          className="absolute left-1/2 top-[calc(env(safe-area-inset-top)+0.5rem)] z-20 flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full bg-black/35 text-brass-light ring-1 ring-brass/30 backdrop-blur-md transition hover:bg-black/50 sm:top-3"
        >
          <LayoutGrid size={18} />
        </button>
      )}

      <div
        className="absolute left-1/2 top-1/2"
        style={
          scene
            ? {
                width: scene.w,
                height: scene.h,
                transform: "translate(-50%, -50%)",
              }
            : { inset: 0 }
        }
      >
        {/* ── La pièce (photo) ── */}
        <div
          className="room-scene"
          style={{
            transform: focus ? CAMERA[focus] : undefined,
            filter: close ? "blur(2.5px) brightness(.62)" : "none",
          }}
        >
          <div className={`room-photo ${focus ? "" : "breathing"}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/piece/bibliotheque.webp"
              alt=""
              draggable={false}
              fetchPriority="high"
              className="h-full w-full select-none object-cover"
            />
          </div>

          {/* Lumière de la lampe qui vacille + poussière dorée dans le faisceau */}
          <div
            className="room-lamplight"
            style={{ left: `${SPOTS.lamp.x}%`, top: `${SPOTS.lamp.y}%` }}
          />
          <div
            className="room-dust"
            style={{
              left: `${SPOTS.lamp.x - 14}%`,
              top: `${SPOTS.lamp.y - 16}%`,
            }}
          >
            {Array.from({ length: 9 }, (_, i) => (
              <span
                key={i}
                style={{
                  left: `${(i * 37) % 100}%`,
                  animationDelay: `${(i * 1.3) % 7}s`,
                  animationDuration: `${7 + (i % 4) * 2}s`,
                }}
              />
            ))}
          </div>

          {/* Zones tactiles : les deux bibliothèques */}
          {(["left", "right"] as const).map((side) => (
            <button
              key={side}
              aria-label={
                side === "left"
                  ? `S'approcher de la Wishlist (${wishlist.length} livres)`
                  : `S'approcher de ma bibliothèque (${owned.length} livres)`
              }
              onClick={() => approach(side)}
              className="room-hotspot"
              style={{
                left: `${SPOTS[side].left}%`,
                top: `${SPOTS[side].top}%`,
                width: `${SPOTS[side].width}%`,
                height: `${SPOTS[side].height}%`,
              }}
            >
              <span
                className="room-plaque"
                style={{ ["--px" as string]: side === "left" ? "60%" : "40%" }}
              >
                {side === "left" ? "Wishlist" : "Ma bibliothèque"}
                <span className="room-count">
                  {plural(side === "left" ? wishlist.length : owned.length)}
                </span>
              </span>
            </button>
          ))}

          {/* Lecture en cours : livres en volume posés sur le plateau de la table */}
          {reading.length > 0 && (
            <div
              className="table-plane"
              style={{
                left: "25%",
                width: "48%",
                top: "61.1%",
                height: "10.2%",
              }} /* plateau mesuré sur la photo : x 25–73 %, y 67,6–71,3 % */
            >
              {reading.slice(0, 5).map((b, i) => {
                const pile = i > 0;
                const color = spineColor(b.title);
                // vu depuis ce point de vue, seules la couverture et la tranche avant sont visibles
                return (
                  <button
                    key={b.id}
                    aria-label={`En cours : ${b.title}`}
                    className="book3d"
                    style={{
                      width: "23%",
                      left: pile ? `${63 - (i - 1) * 1.5}%` : "9%",
                      top: pile ? `${2 + (i - 1) * 1}%` : "8%",
                      ["--z" as string]: pile ? `${(i - 1) * 8}px` : "0px", // = épaisseur : les livres se touchent
                      ["--rot" as string]: pile
                        ? `${[0, 6, -4, 9, -2][i]}deg`
                        : "-12deg",
                      ["--lx" as string]: pile ? "15%" : "75%", // le reflet vient du côté de la lampe
                    }}
                    onClick={(e) =>
                      pick(
                        b,
                        e.currentTarget.getBoundingClientRect(),
                        e.currentTarget,
                      )
                    }
                  >
                    {(!pile || i === 1) && <span className="shadow" />}
                    <span className="front" />
                    <span
                      className="cover"
                      style={{
                        backgroundImage: b.coverUrl
                          ? `url("${b.coverUrl}")`
                          : undefined,
                        backgroundColor: color,
                      }}
                    >
                      {!b.coverUrl && (
                        <span className="gilt absolute inset-[10%] flex items-center justify-center border border-brass/50 p-1 text-center text-[0.5rem] leading-tight">
                          {b.title}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {reading.length > 0 && (
            <span
              className="room-label"
              style={{
                left: `${SPOTS.table.left + SPOTS.table.width / 2}%`,
                top: `${SPOTS.table.top + 5.5}%`,
              }}
            >
              En cours
              <span className="room-count">{plural(reading.length)}</span>
            </span>
          )}
        </div>
      </div>

      {/* ── Gros plan sur une bibliothèque ── */}
      {focus && (
        <div
          className="closeup"
          style={{
            opacity: close ? 1 : 0,
            pointerEvents: close ? "auto" : "none",
          }}
        >
          <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-wood-950 to-transparent px-3 pb-2.5 pt-[calc(env(safe-area-inset-top)+0.6rem)]">
            <button
              onClick={back}
              className="btn-ghost flex items-center gap-1.5 bg-wood-950/60 px-3 py-1.5 text-sm backdrop-blur"
            >
              <ArrowLeft size={15} /> La pièce
            </button>
            <span className="brass-plate text-sm">
              {focus === "left" ? "Wishlist" : "Ma bibliothèque"}
            </span>
          </div>

          {focus === "left" ? (
            wishlist.length ? (
              <div className="space-y-2">
                <p className="px-1 text-sm italic text-parchment-mute">
                  Les livres qui me font envie — touche-en un pour le sortir du
                  rayon.
                </p>
                <Shelf books={wishlist} variant="wishlist" onPick={pick} />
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
                  <Shelf books={s.books} onPick={pick} />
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
      )}

      {hint && !focus && (
        <p className="pointer-events-none absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+6.2rem)] px-3 sm:bottom-3 text-center text-xs italic text-parchment-dim drop-shadow-[0_1px_2px_rgba(0,0,0,1)]">
          Touche une bibliothèque pour t&apos;en approcher
        </p>
      )}
      {picked && (
        <BookReveal
          key={picked.book.id}
          book={picked.book}
          from={picked.rect}
          onClose={putBack}
        />
      )}
    </div>
  );
}
