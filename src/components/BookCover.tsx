"use client";

import { useState } from "react";
import type { Book } from "@/lib/types";
import { spineColor } from "./Shelf";
import { isPlaceholderTome } from "@/lib/series";

/** Couverture du livre, ou plat de reliure cuir généré (aux couleurs des tranches de la pièce) si aucune image. */
export function BookCover({
  book,
  className = "",
}: {
  book: Pick<Book, "title" | "author" | "coverUrl">;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const showImg = book.coverUrl && !broken;

  return (
    <div
      className={`@container relative aspect-[2/3] overflow-hidden rounded-[3px_8px_8px_3px] shadow-[0_12px_24px_-10px_rgba(0,0,0,0.9),inset_4px_0_6px_rgba(0,0,0,0.35)] ${showImg ? "" : "cover-leather"} ${isPlaceholderTome(book) ? "opacity-60 grayscale" : ""} ${className}`}
      style={showImg ? { background: "#2a1c12" } : { ["--leather" as string]: spineColor(book.title) }}
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={book.coverUrl!}
          alt={`Couverture de ${book.title}`}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={() => setBroken(true)}
        />
      ) : (
        <>
          {/* mors et nerfs, côté dos */}
          <div className="mors absolute inset-y-0 left-0 w-[11%]" aria-hidden>
            {[18, 38, 62, 82].map((t) => (
              <i key={t} style={{ top: `${t}%` }} />
            ))}
          </div>
          <div className="frame absolute inset-y-[6%] left-[17%] right-[7%] flex flex-col items-center justify-center gap-[6cqw] px-[6cqw] text-center">
            {["left-[3px] top-[3px]", "right-[3px] top-[3px] rotate-90", "bottom-[3px] right-[3px] rotate-180", "bottom-[3px] left-[3px] -rotate-90"].map((c) => (
              <span key={c} className={`corner hidden @min-[64px]:inline ${c}`} aria-hidden>
                ❧
              </span>
            ))}
            <span className="hidden h-px w-1/3 bg-brass/50 @min-[64px]:block" aria-hidden />
            <span className="hidden @min-[48px]:block">
              <span className="gilt text-[clamp(0.6rem,12cqw,1.5rem)] font-semibold leading-tight line-clamp-4 break-words hyphens-auto">
              {book.title}
            </span>
            </span>
            <span className="hidden text-[clamp(0.45rem,7cqw,0.85rem)] text-brass/70 @min-[64px]:inline" aria-hidden>
              ❦
            </span>
            <span className="hidden @min-[64px]:block"><span className="smallcaps text-[clamp(0.45rem,7cqw,0.85rem)] text-brass-light/80 line-clamp-2">{book.author}</span></span>
            <span className="hidden h-px w-1/3 bg-brass/50 @min-[64px]:block" aria-hidden />
          </div>
        </>
      )}
      {/* reflet de reliure */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[6%] bg-gradient-to-r from-black/40 to-white/5" />
    </div>
  );
}
