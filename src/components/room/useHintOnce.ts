import { useCallback, useEffect, useState } from "react";

const SEEN = "mini-biblio:piece-vue";

/** L'indication « Touche une bibliothèque… » n'apparaît que tant que le lecteur ne s'est jamais approché (par session). */
export function useHintOnce(): [boolean, () => void] {
  const [hint, setHint] = useState(true);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(SEEN)) queueMicrotask(() => setHint(false));
    } catch {
      /* stockage indisponible */
    }
  }, []);

  const dismiss = useCallback(() => {
    setHint(false);
    try {
      sessionStorage.setItem(SEEN, "1");
    } catch {
      /* stockage indisponible */
    }
  }, []);

  return [hint, dismiss];
}
