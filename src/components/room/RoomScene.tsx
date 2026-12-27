"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Book } from "@/lib/types";
import { SPOTS, CAMERA, plural, type Side } from "./constants";
import type { SceneSize } from "./useSceneFit";

type Pick = (book: Book, rect: DOMRect, el: HTMLElement) => void;

/** La pièce : la photo, sa lumière, les deux bibliothèques tactiles et les livres peints de la table, qui portent les lectures en cours. */
export function RoomScene({
  scene,
  focus,
  close,
  wishlistCount,
  ownedCount,
  reading,
  onApproach,
  onPick,
  onOthers,
}: {
  scene: SceneSize | null;
  focus: Side | null;
  close: boolean;
  wishlistCount: number;
  ownedCount: number;
  reading: Book[];
  onApproach: (side: Side) => void;
  onPick: Pick;
  onOthers: (el: HTMLElement) => void;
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
        <TableReading reading={reading} onPick={onPick} onOthers={onOthers} />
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

const GLOW_KEY = "mini-biblio:table-visites";
const GLOW_VISITS = 3;

/** Visite comptée une seule fois par chargement de l'app (pas à chaque retour depuis la vue liste). */
let glowThisLoad: boolean | null = null;

/** Lueur sur le livre ouvert : seulement lors des 3 premières visites où un livre est en cours. */
function useFirstVisitsGlow(active: boolean) {
  const [glow, setGlow] = useState(false);
  useEffect(() => {
    if (!active) return;
    if (glowThisLoad === null) {
      try {
        const n = Number(localStorage.getItem(GLOW_KEY) ?? 0) + 1;
        localStorage.setItem(GLOW_KEY, String(n));
        glowThisLoad = n <= GLOW_VISITS;
      } catch {
        glowThisLoad = false; // stockage indisponible : pas de lueur
      }
    }
    if (glowThisLoad) queueMicrotask(() => setGlow(true));
  }, [active]);
  return glow;
}

const box = (s: { left: number; top: number; width: number; height: number }) => ({
  left: `${s.left}%`,
  top: `${s.top}%`,
  width: `${s.width}%`,
  height: `${s.height}%`,
});

/** Lectures en cours : le livre ouvert peint sur la table porte la plus récente, le livre rouge les autres. */
function TableReading({ reading, onPick, onOthers }: { reading: Book[]; onPick: Pick; onOthers: (el: HTMLElement) => void }) {
  const current = reading[0];
  const others = reading.length - 1;
  const glow = useFirstVisitsGlow(!!current);
  const { openBook, spine, table } = SPOTS;

  // Sous la table, assez bas pour laisser pendre l'étiquette du marque-page
  const label = { left: `${table.left + table.width / 2}%`, top: "78.5%" };
  if (!current)
    return (
      <span className="room-label" style={label}>
        Aucune lecture en cours
      </span>
    );

  return (
    <>
      <span className="room-label" style={label}>
        En cours
        <span className="room-count">{plural(reading.length)}</span>
      </span>
      <button
        aria-label={`En cours : ${current.title}`}
        className="table-spot"
        style={box(openBook)}
        onClick={(e) => onPick(current, e.currentTarget.getBoundingClientRect(), e.currentTarget)}
      >
        {glow && <span className="table-glow" aria-hidden />}
        {/* Marque-page : un ruban doré glissé dans la reliure, et son étiquette de papier */}
        <span
          className="bookmark"
          aria-hidden
          style={{
            left: `${((spine.x - openBook.left) / openBook.width) * 100}%`,
            top: `${((spine.y - openBook.top) / openBook.height) * 100}%`,
          }}
        >
          <span className="bookmark-ribbon" />
          <span className="bookmark-tag">{current.title}</span>
        </span>
      </button>

      {others > 0 && (
        <button
          aria-label={`Autres lectures en cours (${others})`}
          aria-haspopup="dialog"
          className="table-spot"
          style={box(SPOTS.redBook)}
          onClick={(e) => onOthers(e.currentTarget)}
        >
          <span className="table-more" aria-hidden>
            + {others} autre{others > 1 ? "s" : ""}
          </span>
        </button>
      )}
    </>
  );
}
