import type { Book } from "./types";

/** Liens d'achat construits depuis l'ISBN, ou titre + auteur à défaut. */
export function buyLinks(book: Pick<Book, "isbn" | "title" | "author">) {
  const q = encodeURIComponent(book.isbn ?? `${book.title} ${book.author}`.trim());
  return {
    online: [
      { name: "Fnac", url: `https://www.fnac.com/SearchResult/ResultList.aspx?Search=${q}` },
      { name: "Amazon", url: `https://www.amazon.fr/s?k=${q}&i=stripbooks` },
    ],
    store: [
      {
        name: "Paris Librairies",
        hint: "Voir les librairies qui l'ont en stock",
        // Site sur la plateforme ePagine : page de recherche par mots-clés / EAN.
        url: `https://www.parislibrairies.fr/listeliv.php?base=allbooks&mots_recherche=${q}`,
      },
    ],
  };
}
