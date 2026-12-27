/** États vides illustrés, dessinés au trait doré comme les filets de la pièce. */

type Art = "shelf" | "search" | "lamp";

const stroke = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;

function Illustration({ art }: { art: Art }) {
  if (art === "shelf")
    // Une étagère vide, un seul livre penché et un serre-livre
    return (
      <svg viewBox="0 0 160 100" className="h-24 w-40" aria-hidden>
        <g {...stroke}>
          <path d="M10 82h140M14 82v8M146 82v8" />
          <path d="M18 82V44h10v38" opacity="0.55" />
          <path d="M31 82l14-34 8 3-14 34" />
          <path d="M37 70l7-17" opacity="0.6" />
          <path d="M126 82V56h14l-6 6v20" />
        </g>
        <path d="M78 66c4-6 10-6 12 0" {...stroke} strokeDasharray="2 4" opacity="0.5" />
      </svg>
    );
  if (art === "search")
    // Un livre ouvert, une loupe qui ne trouve rien
    return (
      <svg viewBox="0 0 160 100" className="h-24 w-40" aria-hidden>
        <g {...stroke}>
          <path d="M20 78c18-8 36-8 54 0V34c-18-8-36-8-54 0z" />
          <path d="M74 78c18-8 36-8 54 0V34c-18-8-36-8-54 0" />
          <path d="M30 46c10-3 22-3 34 0M30 56c10-3 22-3 34 0M84 46c10-3 22-3 34 0" opacity="0.5" />
          <circle cx="112" cy="58" r="14" />
          <path d="M122 68l14 14" strokeWidth="3" />
          <path d="M107 58h10" opacity="0.7" />
        </g>
      </svg>
    );
  // La lampe de la table, allumée : on reviendra plus tard
  return (
    <svg viewBox="0 0 160 100" className="h-24 w-40" aria-hidden>
      <g {...stroke}>
        <path d="M62 42l8-24h20l8 24z" />
        <path d="M80 42v34M68 80h24M64 86h32" />
        <path d="M44 24l-8-6M40 42h-10M116 24l8-6M120 42h10" opacity="0.55" />
      </g>
    </svg>
  );
}

export function EmptyState({
  art,
  title,
  children,
  className = "",
}: {
  art: Art;
  title: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`rise flex flex-col items-center gap-3 text-center ${className}`}>
      <div className="text-brass/80">
        <Illustration art={art} />
      </div>
      <p className="gilt text-2xl">{title}</p>
      {children}
    </div>
  );
}
