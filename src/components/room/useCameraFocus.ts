import { useEffect, useRef, useState } from "react";
import type { Side } from "./constants";

/** Caméra de la pièce : zoom vers une bibliothèque, puis gros plan ; et retour.
    `focus` : bibliothèque visée (pendant et après le zoom) ; `close` : gros plan affiché (après le zoom). */
export function useCameraFocus() {
  const [focus, setFocus] = useState<Side | null>(null);
  const [close, setClose] = useState(false);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  /** Une seule transition de caméra à la fois : la précédente est annulée.
      Sinon un tap juste après « retour » relançait le zoom, puis le `setFocus(null)` en attente tombait en plein zoom. */
  function later(fn: () => void, ms: number) {
    timers.current.forEach(clearTimeout);
    timers.current.length = 0; // on vide le tableau sur place : l'effet de nettoyage en garde la référence
    timers.current.push(setTimeout(fn, ms));
  }

  function approach(side: Side) {
    setFocus(side);
    later(() => setClose(true), 820);
  }

  function back() {
    setClose(false);
    later(() => setFocus(null), 260);
  }

  return { focus, close, approach, back };
}
