"use client";

import { useEffect } from "react";

/** Écran plein cadre sur mobile : masque le bandeau de l'app tant que le composant est affiché. */
export function useImmersive() {
  useEffect(() => {
    document.body.dataset.immersive = "1";
    return () => {
      delete document.body.dataset.immersive;
    };
  }, []);
}

/** Variante composant, à placer dans un rendu conditionnel. */
export function Immersive() {
  useImmersive();
  return null;
}
