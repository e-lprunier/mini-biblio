import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { RATIO } from "./constants";

export type SceneSize = { w: number; h: number; contain?: boolean };

/** La photo couvre tout l'écran disponible en gardant ses proportions (« cover ») :
    la scène est donc parfois plus large que l'écran, et les repères restent en % de la photo. */
export function useSceneFit(): [RefObject<HTMLDivElement | null>, SceneSize | null] {
  const frame = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<SceneSize | null>(null);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const fit = () => {
      const { width: w, height: h } = el.getBoundingClientRect();
      const r = w / h;
      if (r > RATIO * 1.3)
        setScene({ w: h * RATIO, h }); // écran large : photo entière (« contain »)
      else setScene(r > RATIO ? { w, h: w / RATIO } : { w: h * RATIO, h }); // téléphone : plein écran (« cover »)
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [frame, scene];
}
