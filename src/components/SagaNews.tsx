"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { groupSagas } from "@/lib/series";
import { availableFromCache, type NextTome } from "@/lib/sagaCheck";
import type { Saga } from "@/lib/series";

/** « Du nouveau dans tes sagas » : seulement ce que la page Sagas a déjà trouvé, sans nouvelle recherche. */
export function SagaNews() {
  const { books } = useLibrary();
  const sagas = useMemo(() => groupSagas(books), [books]);
  const [found, setFound] = useState<{ saga: Saga; next: NextTome }[]>([]);
  useEffect(() => setFound(availableFromCache(sagas)), [sagas]); // eslint-disable-line react-hooks/set-state-in-effect -- lecture du cache local après hydratation
  if (found.length === 0) return null;
  const first = found[0];
  return (
    <Link href="/sagas" className="panel flex items-center gap-3 p-3 hover:border-brass/50">
      <Sparkles size={18} className="shrink-0 text-brass" />
      <span className="min-w-0 text-parchment-dim">
        <span className="smallcaps block text-xs text-brass">Du nouveau dans tes sagas</span>
        <span className="line-clamp-1">
          {first.saga.name}, tome {first.next.index}
          {found.length > 1 && ` et ${found.length - 1} autre${found.length > 2 ? "s" : ""}`}
        </span>
      </span>
    </Link>
  );
}
