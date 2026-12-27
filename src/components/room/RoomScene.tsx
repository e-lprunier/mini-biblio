"use client";

import { useLayoutEffect, useRef } from "react";
import type { Book } from "@/lib/types";
import { spineColor } from "@/components/Shelf";
import { SPOTS, CAMERA, plural, type Side } from "./constants";
import type { SceneSize } from "./useSceneFit";

type Pick = (book: Book, rect: DOMRect, el: HTMLElement) => void;

/** La pièce : la photo, sa lumière, les deux bibliothèques tactiles et la table des lectures en cours. */
export function RoomScene({
  scene,
  focus,
  close,
  wishlistCount,
  ownedCount,
  reading,
  onApproach,
  onPick,
}: {
  scene: SceneSize | null;
  focus: Side | null;
  close: boolean;
  wishlistCount: number;
  ownedCount: number;
  reading: Book[];
  onApproach: (side: Side) => void;
  onPick: Pick;
}) {
  return (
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
      {/* Performance iPhone (F12) : le flou n'est plus animé (il s'applique d'un coup, sous le gros plan qui apparaît en fondu),
          l'assombrissement est un voile animé en opacité, et lampe et poussière s'arrêtent pendant le gros plan. */}
      <div
        className={`room-scene${close ? " still" : ""}`}
        style={{
          transform: focus ? CAMERA[focus] : undefined,
          filter: close ? "blur(2.5px)" : "none",
        }}
      >
        <RoomPhoto breathing={!focus} />
        <LampLight />
        <DustMotes />
        <RoomHotspots scene={scene} wishlistCount={wishlistCount} ownedCount={ownedCount} onApproach={onApproach} />
        <TableBooks reading={reading} onPick={onPick} />
        <div className={`room-veil${close ? " on" : ""}`} aria-hidden />
      </div>
    </div>
  );
}

function RoomPhoto({ breathing }: { breathing: boolean }) {
  return (
    <div className={`room-photo ${breathing ? "breathing" : ""}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/piece/bibliotheque.webp"
        alt=""
        draggable={false}
        fetchPriority="high"
        className="h-full w-full select-none object-cover"
      />
    </div>
  );
}

/** Lumière de la lampe qui vacille */
function LampLight() {
  return (
    <div
      className="room-lamplight"
      style={{ left: `${SPOTS.lamp.x}%`, top: `${SPOTS.lamp.y}%` }}
    />
  );
}

/** Poussière dorée dans le faisceau */
function DustMotes() {
  return (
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
  );
}

/** Zones tactiles : les deux bibliothèques */
function RoomHotspots({
  scene,
  wishlistCount,
  ownedCount,
  onApproach,
}: {
  scene: SceneSize | null;
  wishlistCount: number;
  ownedCount: number;
  onApproach: (side: Side) => void;
}) {
  const plaques = useRef<(HTMLSpanElement | null)[]>([]);

  // Sur les écrans étroits, la photo est rognée : une plaque centrée sur sa bibliothèque peut sortir de l'écran
  // (« Ma bibliothèque » dépassait de 9 px à 375 px). On la décale juste assez pour qu'elle reste visible.
  useLayoutEffect(() => {
    const fit = () => {
      for (const el of plaques.current) {
        const room = el?.closest(".room");
        if (!el || !room) continue;
        el.style.setProperty("--nudge", "0px");
        const r = el.getBoundingClientRect();
        const box = room.getBoundingClientRect();
        const margin = 6;
        const nudge = Math.min(0, box.right - margin - r.right) + Math.max(0, box.left + margin - r.left);
        el.style.setProperty("--nudge", `${Math.round(nudge)}px`);
      }
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [scene, wishlistCount, ownedCount]);

  return (["left", "right"] as const).map((side, i) => (
    <button
      key={side}
      aria-label={
        side === "left"
          ? `S'approcher de la Wishlist (${wishlistCount} livre${wishlistCount > 1 ? "s" : ""})`
          : `S'approcher de ma bibliothèque (${ownedCount} livre${ownedCount > 1 ? "s" : ""})`
      }
      onClick={() => onApproach(side)}
      className="room-hotspot"
      style={{
        left: `${SPOTS[side].left}%`,
        top: `${SPOTS[side].top}%`,
        width: `${SPOTS[side].width}%`,
        height: `${SPOTS[side].height}%`,
      }}
    >
      <span
        ref={(el) => {
          plaques.current[i] = el;
        }}
        className="room-plaque"
        style={{ ["--px" as string]: side === "left" ? "60%" : "40%" }}
      >
        {side === "left" ? "Wishlist" : "Ma bibliothèque"}
        <span className="room-count">
          {plural(side === "left" ? wishlistCount : ownedCount)}
        </span>
      </span>
    </button>
  ));
}

/** Lecture en cours : livres en volume posés sur le plateau de la table */
function TableBooks({ reading, onPick }: { reading: Book[]; onPick: Pick }) {
  if (reading.length === 0) return null;
  return (
    <>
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
                onPick(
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
                  <span className="gilt absolute inset-[10%] flex items-center justify-center border border-brass/50 overflow-hidden break-words p-0.5 text-center text-[11px] leading-none">
                    {b.title}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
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
    </>
  );
}
