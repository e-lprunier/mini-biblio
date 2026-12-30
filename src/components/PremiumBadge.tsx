import { Gem } from "lucide-react";

/** Petit badge à côté du nom d'un lecteur Premium (profil, fil des amis). */
export function PremiumBadge({ size = 22 }: { size?: number }) {
  return (
    <span
      role="img"
      aria-label="Premium"
      title="Premium"
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-brass/15 text-brass-light ring-1 ring-brass/60"
      style={{ width: size, height: size }}
    >
      <Gem size={Math.round(size * 0.6)} aria-hidden />
    </span>
  );
}
