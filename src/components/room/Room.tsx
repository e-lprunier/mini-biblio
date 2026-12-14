"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, LayoutGrid } from "lucide-react";
import type { Book } from "@/lib/types";
import { Shelf, spineColor } from "@/components/Shelf";
import { BookReveal } from "./BookReveal";

type Side = "left" | "right";
type Picked = { book: Book; rect: DOMRect };

/* Position de la caméra quand on s'approche d'une bibliothèque.
   Chaque bibliothèque occupe ~40 % de la largeur, centrée à 23 % (gauche) ou 77 % (droite) :
   on décale la scène pour la ramener au centre, puis on agrandit. */
const CAMERA: Record<Side, string> = {
  left: "scale(2.35) translate(27%, 11%)",
  right: "scale(2.35) translate(-27%, 11%)",
};

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Répartit les livres sur les rayons de la vue d'ensemble. */
function toRows(books: Book[], rows: number) {
  const perRow = Math.max(7, Math.ceil(books.length / rows));
  return Array.from({ length: rows }, (_, i) => books.slice(i * perRow, (i + 1) * perRow));
}

export function Room({ books, onClassic }: { books: Book[]; onClassic: () => void }) {
  const [focus, setFocus] = useState<Side | null>(null);
  const [close, setClose] = useState(false); // gros plan affiché (après le zoom)
  const [picked, setPicked] = useState<Picked | null>(null);
  const [hint, setHint] = useState(true);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pickedEl = useRef<HTMLElement | null>(null);

  const wishlist = useMemo(() => books.filter((b) => b.status === "wishlist"), [books]);
  const reading = useMemo(() => books.filter((b) => b.status === "en_cours"), [books]);
  const sections = useMemo(
    () =>
      [
        { label: "À lire", books: books.filter((b) => b.status === "pile") },
        { label: "Lus", books: books.filter((b) => b.status === "lu") },
        { label: "Abandonnés", books: books.filter((b) => b.status === "abandonne") },
      ].filter((s) => s.books.length > 0),
    [books],
  );
  const owned = useMemo(() => sections.flatMap((s) => s.books), [sections]);

  useEffect(() => {
    try {
      if (sessionStorage.getItem("mini-biblio:piece-vue")) queueMicrotask(() => setHint(false));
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
    timers.current.push(setTimeout(() => setClose(true), 820));
  }

  function back() {
    setClose(false);
    timers.current.push(setTimeout(() => setFocus(null), 260));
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
    <div className="rise space-y-3">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="gilt text-3xl leading-none">Ma bibliothèque</h1>
          <p className="mt-1 text-sm italic text-parchment-mute">
            {owned.length + reading.length} livre{owned.length + reading.length > 1 ? "s" : ""} · {wishlist.length} en wishlist
          </p>
        </div>
        <button onClick={onClassic} aria-label="Vue liste et recherche" className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
          <LayoutGrid size={15} /> Liste
        </button>
      </div>

      <div className="room h-[calc(100dvh-14rem)] min-h-[460px] sm:h-[min(74vh,720px)]">
        {/* ── La pièce ── */}
        <div
          className="room-stage"
          style={{ transform: focus ? CAMERA[focus] : "none", filter: close ? "blur(2px) brightness(.6)" : "none" }}
        >
          <div className="room-wall" />
          <div className="room-floor" />
          <div className="room-painting" />
          <div className="room-rug" />

          <Bookcase side="left" label="Wishlist" count={wishlist.length} books={wishlist} ghost onOpen={() => approach("left")} />
          <Bookcase side="right" label="Ma bibliothèque" count={owned.length} books={owned} onOpen={() => approach("right")} />

          {/* Table basse, lampe et lecture en cours */}
          <div className="room-table">
            <div className="room-table-top" />
            <div className="room-table-leg" style={{ left: "8%" }} />
            <div className="room-table-leg" style={{ right: "8%" }} />
            {reading.slice(0, 2).map((b, i) => (
              <button
                key={b.id}
                aria-label={`En cours : ${b.title}`}
                className="table-book overflow-hidden"
                style={{
                  left: i === 0 ? "44%" : "68%",
                  ["--rot" as string]: i === 0 ? "-9deg" : "7deg",
                  background: b.coverUrl ? `center/cover url("${b.coverUrl}"), ${spineColor(b.title)}` : spineColor(b.title),
                }}
                onClick={(e) => pick(b, e.currentTarget.getBoundingClientRect(), e.currentTarget)}
              />
            ))}
            {reading.length === 0 && (
              <div className="table-book" style={{ left: "52%", ["--rot" as string]: "6deg", background: "#5b3a22", cursor: "default" }} />
            )}
          </div>
          <div className="room-lamp">
            <div className="room-lamp-shade" />
            <div className="room-lamp-foot" />
          </div>
          <div className="room-glow" />
          <div className="room-vignette" />
        </div>

        {/* ── Gros plan sur une bibliothèque ── */}
        {focus && (
          <div className="closeup" style={{ opacity: close ? 1 : 0, pointerEvents: close ? "auto" : "none" }}>
            <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-wood-950 to-transparent px-3 py-2.5">
              <button onClick={back} className="btn-ghost flex items-center gap-1.5 bg-wood-950/60 px-3 py-1.5 text-sm backdrop-blur">
                <ArrowLeft size={15} /> La pièce
              </button>
              <span className="brass-plate text-sm">{focus === "left" ? "Wishlist" : "Ma bibliothèque"}</span>
            </div>

            {focus === "left" ? (
              wishlist.length ? (
                <div className="space-y-2">
                  <p className="px-1 text-sm italic text-parchment-mute">Les livres qui me font envie — touche-en un pour le sortir du rayon.</p>
                  <Shelf books={wishlist} variant="wishlist" onPick={pick} />
                </div>
              ) : (
                <p className="py-16 text-center italic text-parchment-mute">Aucun livre en wishlist pour l&apos;instant.</p>
              )
            ) : (
              <div className="space-y-5">
                {sections.map((s) => (
                  <section key={s.label} className="space-y-2">
                    <div className="flex items-baseline gap-2 px-1">
                      <span className="brass-plate text-xs">{s.label}</span>
                      <span className="text-xs text-parchment-mute">{s.books.length}</span>
                    </div>
                    <Shelf books={s.books} onPick={pick} />
                  </section>
                ))}
                {sections.length === 0 && <p className="py-16 text-center italic text-parchment-mute">Les rayonnages sont vides.</p>}
              </div>
            )}
          </div>
        )}

        {hint && !focus && (
          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs italic text-parchment-dim/90 drop-shadow">
            Touche une bibliothèque pour t&apos;en approcher · le livre sur la table pour ta lecture en cours
          </p>
        )}
      </div>

      {picked && <BookReveal key={picked.book.id} book={picked.book} from={picked.rect} onClose={putBack} />}
    </div>
  );
}

function Bookcase({
  side,
  label,
  count,
  books,
  ghost,
  onOpen,
}: {
  side: Side;
  label: string;
  count: number;
  books: Book[];
  ghost?: boolean;
  onOpen: () => void;
}) {
  const ROWS = 5;
  const rows = toRows(books, ROWS);
  return (
    <button aria-label={`S'approcher de : ${label} (${count} livres)`} onClick={onOpen} className={`case case-${side}`}>
      <span className="case-plaque">
        {label} · {count}
      </span>
      <div className="case-shelves" style={{ ["--rows" as string]: ROWS }}>
        {rows.map((row, i) => (
          <div key={i} className="case-row">
            {row.length === 0 && <Decor kind={(i + (side === "left" ? 1 : 0)) % 3} />}
            {row.map((b) => {
              const h = hash(b.id + b.title);
              const pages = b.pageCount ?? 180 + (h % 220);
              return (
                <span
                  key={b.id}
                  className={`mini-spine ${ghost || !b.owned ? "ghost" : ""}`}
                  style={{
                    width: `${Math.max(5, Math.min(11, 4 + pages / 70))}%`,
                    height: `${62 + (h % 26)}%`,
                    backgroundColor: ghost || !b.owned ? `${spineColor(b.title)}55` : spineColor(b.title),
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </button>
  );
}

/** Un objet sur un rayon vide : globe, pile de livres couchés ou bougeoir. */
function Decor({ kind }: { kind: number }) {
  if (kind === 0) return <span className="decor-globe" />;
  if (kind === 1)
    return (
      <span className="decor-stack">
        <span style={{ background: "#7a2328", width: "100%" }} />
        <span style={{ background: "#23412f", width: "88%", marginLeft: "6%" }} />
        <span style={{ background: "#8a6220", width: "94%" }} />
      </span>
    );
  return <span className="decor-candle" />;
}
