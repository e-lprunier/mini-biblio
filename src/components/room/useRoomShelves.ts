import { useMemo } from "react";
import type { Book } from "@/lib/types";

/** Date de la lecture en cours : début de lecture, sinon dernière modification. */
const readingKey = (b: Book) => `${b.startedAt ?? b.updatedAt.slice(0, 10)}|${b.updatedAt}`;

/** Répartition des livres dans la pièce : wishlist à gauche, lectures en cours sur la table (la plus récente d'abord),
    le reste (à lire, lus, collection, abandonnés) dans « Ma bibliothèque » à droite. */
export function useRoomShelves(books: Book[]) {
  const wishlist = useMemo(() => books.filter((b) => b.status === "wishlist"), [books]);
  const reading = useMemo(
    () => books.filter((b) => b.status === "en_cours").sort((a, b) => readingKey(b).localeCompare(readingKey(a))),
    [books],
  );
  const sections = useMemo(
    () =>
      [
        { label: "À lire", books: books.filter((b) => b.status === "pile") },
        { label: "Lus", books: books.filter((b) => b.status === "lu") },
        { label: "Ma collection", books: books.filter((b) => b.status === "collection") },
        { label: "Abandonnés", books: books.filter((b) => b.status === "abandonne") },
      ].filter((s) => s.books.length > 0),
    [books],
  );
  const owned = useMemo(() => sections.flatMap((s) => s.books), [sections]);
  return { wishlist, reading, sections, owned };
}

export type RoomSection = ReturnType<typeof useRoomShelves>["sections"][number];
