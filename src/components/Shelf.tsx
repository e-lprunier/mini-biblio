"use client";

import Link from "next/link";
import type { Book } from "@/lib/types";
import { isPlaceholderTome } from "@/lib/series";

const LEATHERS = ["#7a2328", "#23412f", "#1e2d45", "#5b3a22", "#8a6220", "#4a1e2e", "#2f3b2a", "#6b2f1e"];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Cuir gris d'un tome pas encore identifié (« Naruto — Tome 7 »). */
const PLACEHOLDER_LEATHER = "#46423e";

export function spineColor(title: string) {
  if (isPlaceholderTome({ title })) return PLACEHOLDER_LEATHER;
  return LEATHERS[hash(title) % LEATHERS.length];
}

/** Bibliothèque vue en étagère : chaque livre est une tranche de reliure. */
export function Shelf({
  books,
  variant = "library",
  linkable = true,
  onPick,
}: {
  books: Book[];
  variant?: "library" | "wishlist";
  linkable?: boolean;
  /** Si fourni, un tap sort le livre du rayon au lieu d'ouvrir sa fiche. */
  onPick?: (book: Book, rect: DOMRect, el: HTMLElement) => void;
}) {
  return (
    <div className={variant === "wishlist" ? "shelf shelf-wishlist" : "shelf"}>
      {books.map((b) => {
        const h = hash(b.id + b.title);
        const height = 150 + (h % 40); // 150 → 189 px
        const pages = b.pageCount ?? 180 + (h % 220);
        const width = Math.max(30, Math.min(54, 22 + pages / 14));
        const tilt = h % 11 === 0 ? -3 : 0;
        const ghost = variant === "wishlist" || !b.owned; // livre qu'on n'a pas
        return (
          <div key={b.id} className="shelf-slot" style={{ marginRight: tilt ? 6 : 1 }}>
            <Link
              href={linkable ? `/livre/${b.id}` : "#"}
              data-book={b.id}
              onClick={
                onPick
                  ? (e) => {
                      e.preventDefault();
                      onPick(b, e.currentTarget.getBoundingClientRect(), e.currentTarget);
                    }
                  : linkable
                    ? undefined
                    : (e) => e.preventDefault()
              }
              title={`${b.title} — ${b.author}`}
              className={`spine relative flex items-center justify-center overflow-hidden px-1 ${ghost ? "spine-ghost" : ""}`}
              style={{
                height,
                width,
                ["--leather" as string]: spineColor(b.title),
                background: ghost
                  ? undefined
                  : `linear-gradient(90deg, rgba(0,0,0,.25), rgba(255,255,255,.06) 35%, rgba(0,0,0,.2)), ${spineColor(b.title)}`,
                rotate: `${tilt}deg`,
              }}
            >
              <span className="bands absolute inset-0" />
              {/* Texte horizontal tourné de -90° : rendu identique sur Safari, Chrome et Firefox
                  (writing-mode + rotation affiche le texte en miroir sur iOS). */}
              <span
                className={`gilt absolute left-1/2 top-1/2 text-center font-semibold ${width >= 38 && b.title.length > 18 ? "line-clamp-2 text-[0.78rem] leading-[1.05]" : "truncate text-[0.9rem] leading-none"}`}
                style={{ width: height - 34, transform: "translate(-50%, -50%) rotate(-90deg)" }}
              >
                {b.title}
              </span>
              {b.status === "en_cours" && (
                <span className="absolute top-0 left-1/2 h-8 w-[6px] -translate-x-1/2 bg-leather-light shadow" aria-label="En cours" />
              )}
            </Link>
          </div>
        );
      })}
    </div>
  );
}
