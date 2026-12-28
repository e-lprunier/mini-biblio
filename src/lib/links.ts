import type { Book } from "./types";

/** Nom de famille approximatif (dernier mot du premier auteur). */
function lastName(author: string) {
  const first = author.split(/,|&| et /)[0].trim();
  return first.split(/\s+/).pop() ?? "";
}

/** Liens d'achat : recherche par titre + nom d'auteur (plus fiable que l'ISBN sur ces sites). */
export function buyLinks(book: Pick<Book, "title" | "author">) {
  const title = book.title.split(/\s[—:]\s/)[0].trim(); // sans sous-titre
  const q = encodeURIComponent(`${title} ${lastName(book.author)}`.trim());
  const qTitle = encodeURIComponent(title);
  return {
    online: [
      { name: "Fnac", url: `https://www.fnac.com/SearchResult/ResultList.aspx?Search=${q}&sft=1&sa=0` },
      { name: "Amazon", url: `https://www.amazon.fr/s?k=${q}&i=stripbooks` },
    ],
    store: [
      {
        name: "Paris Librairies",
        hint: "Voir les librairies qui l'ont en stock",
        url: `https://www.parislibrairies.fr/listeliv.php?base=allbooks&mots_recherche=${qTitle}`,
      },
      {
        // Réseau national des librairies indépendantes ; même moteur de recherche que Paris Librairies.
        name: "Place des Libraires",
        hint: "Le réserver dans une librairie indépendante, partout en France",
        url: `https://www.placedeslibraires.fr/listeliv.php?base=allbooks&mots_recherche=${qTitle}`,
      },
    ],
  };
}
