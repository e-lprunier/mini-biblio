export type Side = "left" | "right";

export const RATIO = 1536 / 2720; // proportions de la photo

export const plural = (n: number) => `${n} livre${n > 1 ? "s" : ""}`;

/* Repères dans la photo (en % de l'image 1536 × 2720) */
export const SPOTS = {
  left: { left: 0, top: 4, width: 33, height: 67 }, // bibliothèque de gauche : Wishlist
  right: { left: 69, top: 4, width: 31, height: 67 }, // bibliothèque de droite : mes livres
  table: { left: 25, top: 67.6, width: 48, height: 3.7 }, // plateau de la table basse (mesuré)
  openBook: { left: 33.8, top: 68.2, width: 21, height: 3 }, // livre ouvert peint sur la table (mesuré)
  spine: { x: 45, y: 70.8 }, // bas de la reliure du livre ouvert : départ du marque-page
  redBook: { left: 55.3, top: 67.5, width: 13.4, height: 3.5 }, // livre rouge fermé, à droite de la table (mesuré)
  lamp: { x: 49, y: 60 }, // abat-jour
};

/* Caméra : on ramène le centre de la bibliothèque au centre de l'écran, puis on s'approche. */
export const CAMERA: Record<Side, string> = {
  left: "scale(2.5) translate(33.5%, 12%)",
  right: "scale(2.5) translate(-34.5%, 12%)",
};
