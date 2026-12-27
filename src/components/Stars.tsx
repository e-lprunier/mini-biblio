"use client";

import { Star } from "lucide-react";

/** « 1 étoile », « 1,5 étoile », « 2 étoiles » (le pluriel commence à 2 en français). */
const starsLabel = (n: number) => `${n.toLocaleString("fr-FR")} étoile${n >= 2 ? "s" : ""}`;

/** Note sur 5 par demi-points. Un clic sur la moitié gauche d'une étoile donne x,5. */
export function Stars({
  value,
  onChange,
  size = 22,
}: {
  value: number | null;
  onChange?: (v: number | null) => void;
  size?: number;
}) {
  const v = value ?? 0;
  return (
    <div className="flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={v ? `Note : ${v.toLocaleString("fr-FR")} sur 5` : "Pas encore noté"}>
      {[1, 2, 3, 4, 5].map((i) => {
        const fill = v >= i ? 1 : v >= i - 0.5 ? 0.5 : 0;
        return (
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <Star size={size} strokeWidth={1.4} className="absolute text-brass-dark" />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Star size={size} strokeWidth={1.4} className="text-brass fill-brass" />
            </span>
            {onChange && (
              <>
                {/* Zone tactile plus haute que l'étoile (44 px au moins), invisible */}
                <button
                  type="button"
                  role="radio"
                  aria-checked={v === i - 0.5}
                  aria-label={starsLabel(i - 0.5)}
                  className="absolute -inset-y-2.5 left-0 w-1/2"
                  onClick={() => onChange(v === i - 0.5 ? null : i - 0.5)}
                />
                <button
                  type="button"
                  role="radio"
                  aria-checked={v === i}
                  aria-label={starsLabel(i)}
                  className="absolute -inset-y-2.5 right-0 w-1/2"
                  onClick={() => onChange(v === i ? null : i)}
                />
              </>
            )}
          </span>
        );
      })}
    </div>
  );
}
