"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Library } from "lucide-react";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { canonicalSagaName, knownSagaNames, seriesKey, seriesOf, suggestSagas } from "@/lib/series";

/** Saga du livre : reconnue dans le titre ou choisie par le lecteur, modifiable. */
export function SeriesField({ book }: { book: Book }) {
  const { update, books } = useLibrary();
  const known = useMemo(() => knownSagaNames(books), [books]);
  const [focused, setFocused] = useState(false);
  const s = seriesOf(book);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s?.name ?? "");
  const [index, setIndex] = useState(s ? String(s.index) : "");

  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(index.replace(",", "."));
    if (!name.trim()) return;
    update(book.id, { series: canonicalSagaName(name, known).slice(0, 200), seriesIndex: Number.isFinite(n) && n >= 0 && n <= 9999 ? Math.round(n * 2) / 2 : null });
    setEditing(false);
  }

  const suggestions = suggestSagas(known, name);

  if (editing)
    return (
      <form onSubmit={save} className="flex flex-wrap items-end gap-3 rounded-lg bg-black/20 p-3 ring-1 ring-brass/25">
        <div className="relative min-w-[10rem] flex-1">
          <label className="text-sm text-parchment-mute">
            Saga
            <input
              autoFocus
              required
              maxLength={200}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onFocus={() => setFocused(true)}
              onBlur={() => setTimeout(() => setFocused(false), 150)}
              placeholder="Dune"
              autoComplete="off"
              aria-autocomplete="list"
              aria-controls="sagas-connues"
              className="field mt-1 !py-2"
            />
          </label>
          {focused && suggestions.length > 0 && (
            <ul id="sagas-connues" role="listbox" aria-label="Mes sagas" className="panel absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto p-1">
              {suggestions.map((n) => (
                <li key={n} role="option" aria-selected={false}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setName(n);
                      setFocused(false);
                    }}
                    className="hit w-full rounded-md px-3 py-2 text-left text-parchment-dim hover:bg-brass/10 hover:text-parchment"
                  >
                    {n}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className="text-sm text-parchment-mute">
          Tome
          <input inputMode="decimal" value={index} onChange={(e) => setIndex(e.target.value)} className="field mt-1 !w-20 !py-2" />
        </label>
        <button className="btn-brass px-4 py-2">Enregistrer</button>
        <button type="button" onClick={() => setEditing(false)} className="hit px-1 py-2 text-parchment-mute">
          Annuler
        </button>
        {s && (
          <button
            type="button"
            onClick={() => {
              update(book.id, { series: "", seriesIndex: null });
              setEditing(false);
            }}
            className="hit w-full text-left text-sm text-parchment-mute hover:text-parchment-dim"
          >
            Ce livre ne fait pas partie d&apos;une saga
          </button>
        )}
      </form>
    );

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-parchment-dim">
      <Library size={17} className="shrink-0 text-brass" aria-hidden />
      {s ? (
        <>
          <Link href={`/sagas#${seriesKey(s.name).replace(/ /g, "-")}`} className="text-parchment underline-offset-4 hover:underline">
            {s.name}, tome {s.index.toLocaleString("fr-FR")}
          </Link>
          <button onClick={() => setEditing(true)} className="hit text-sm text-brass hover:text-brass-light">
            Modifier
          </button>
        </>
      ) : (
        <button onClick={() => setEditing(true)} className="hit text-brass hover:text-brass-light">
          Fait partie d&apos;une saga ?
        </button>
      )}
    </div>
  );
}
