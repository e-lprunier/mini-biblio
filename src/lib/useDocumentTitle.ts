"use client";

import { useEffect } from "react";

/** Titre de l'onglet pour une page dont le contenu n'est connu que dans le navigateur (fiche livre, profil public).
    Les autres pages ont leur titre par `metadata` (gabarit « %s · Mini-biblio » dans app/layout.tsx).
    Next.js applique ses metadata après l'hydratation et remet alors le titre par défaut : on surveille la balise
    <title> et on rétablit le nôtre tant que la page est affichée. */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    const wanted = `${title} · Mini-biblio`;
    const apply = () => {
      if (document.title !== wanted) document.title = wanted;
    };
    apply();
    const watcher = new MutationObserver(apply);
    watcher.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => watcher.disconnect();
  }, [title]);
}
