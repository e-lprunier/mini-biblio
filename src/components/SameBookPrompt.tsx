"use client";

import { Check } from "lucide-react";
import { statusLabel, type Book } from "@/lib/types";
import { BookCover } from "./BookCover";

/** « C'est ce livre ? » : le titre ajouté ressemble à une fiche existante sans lui être identique.
 *  Jamais tranché en silence : « Oui » rattache la fiche existante, « Non » crée une nouvelle fiche. */
export function SameBookPrompt({
  existing,
  onSame,
  onOther,
  busy = false,
}: {
  existing: Book;
  onSame: () => void;
  onOther: () => void;
  busy?: boolean;
}) {
  return (
    <div role="group" aria-label="C'est ce livre ?" className="space-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/30">
      <p className="smallcaps text-xs text-brass">C&apos;est ce livre ?</p>
      <div className="flex items-center gap-3">
        <BookCover book={existing} className="w-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="leading-tight text-parchment line-clamp-2">{existing.title}</p>
          <p className="text-xs text-parchment-mute">
            {existing.author ? `${existing.author} · ` : ""}déjà dans ta bibliothèque, {statusLabel(existing.status).toLowerCase()}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button onClick={onSame} disabled={busy} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm disabled:opacity-50">
          <Check size={15} /> Oui, c&apos;est lui
        </button>
        <button onClick={onOther} disabled={busy} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute disabled:opacity-50">
          Non, c&apos;en est un autre
        </button>
      </div>
    </div>
  );
}
