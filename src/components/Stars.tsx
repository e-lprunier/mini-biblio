"use client";

import { Star } from "lucide-react";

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
    <div className="flex items-center gap-0.5" role={onChange ? "radiogroup" : undefined} aria-label={`Note : ${v} sur 5`}>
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
                <button
                  type="button"
                  aria-label={`${i - 0.5} étoiles`}
                  className="absolute inset-y-0 left-0 w-1/2"
                  onClick={() => onChange(v === i - 0.5 ? null : i - 0.5)}
                />
                <button
                  type="button"
                  aria-label={`${i} étoiles`}
                  className="absolute inset-y-0 right-0 w-1/2"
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
