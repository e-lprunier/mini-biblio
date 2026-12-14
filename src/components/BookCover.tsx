"use client";

import { useState } from "react";
import type { Book } from "@/lib/types";
import { spineColor } from "./Shelf";

/** Couverture du livre, ou reliure cuir générée si aucune image. */
export function BookCover({
  book,
  className = "",
}: {
  book: Pick<Book, "title" | "author" | "coverUrl">;
  className?: string;
}) {
  const [broken, setBroken] = useState(false);
  const showImg = book.coverUrl && !broken;
  const color = spineColor(book.title);

  return (
    <div
      className={`@container relative aspect-[2/3] overflow-hidden rounded-[3px_8px_8px_3px] shadow-[0_12px_24px_-10px_rgba(0,0,0,0.9),inset_4px_0_6px_rgba(0,0,0,0.35)] ${className}`}
      style={{ background: showImg ? "#2a1c12" : color }}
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
        <div className="flex h-full flex-col items-center justify-center gap-2 border-[3px] border-double border-brass/50 m-[6%] p-2 text-center">
          <span className="gilt text-[clamp(0.6rem,13cqw,1.6rem)] font-semibold leading-tight line-clamp-4 break-words hyphens-auto">
            {book.title}
          </span>
          <span className="text-brass/60 text-xs">❦</span>
          <span className="text-[clamp(0.5rem,8cqw,0.95rem)] italic text-brass-light/80 line-clamp-2">{book.author}</span>
        </div>
      )}
      {/* reflet de reliure */}
      <div className="pointer-events-none absolute inset-y-0 left-0 w-[6%] bg-gradient-to-r from-black/40 to-white/5" />
    </div>
  );
}
