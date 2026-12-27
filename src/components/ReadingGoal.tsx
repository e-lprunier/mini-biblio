"use client";

import { useState } from "react";
import { Target } from "lucide-react";
import { useLibrary } from "@/lib/library";
import type { Book } from "@/lib/types";
import { ProgressBar } from "./ReadingProgress";

/** Livres terminés dans l'année (date de fin connue). */
export function readThisYear(books: Book[], year = new Date().getFullYear()) {
  return books.filter((b) => b.status === "lu" && b.finishedAt?.startsWith(String(year))).length;
}

/** Objectif annuel choisi par le lecteur : un compteur, une félicitation, jamais de retard ni de rappel. */
export function ReadingGoal() {
  const { books, readingGoal, setReadingGoal } = useLibrary();
  const year = new Date().getFullYear();
  const done = readThisYear(books, year);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function save(n: number | null) {
    setErr(await setReadingGoal(n));
    setEditing(false);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Math.round(Number(value));
    if (!(n >= 1 && n <= 365)) return setErr("Choisis un nombre entre 1 et 365.");
    save(n);
  }

  const form = (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-2 text-parchment-dim">
        Lire
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          autoFocus={editing}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="field !w-20 !py-1.5 text-center"
        />
        livres en {year}
      </label>
      <button className="btn-brass px-4 py-1.5 text-sm">Enregistrer</button>
      {editing && (
        <button type="button" onClick={() => setEditing(false)} className="hit px-2 text-sm text-parchment-mute">
          Annuler
        </button>
      )}
    </form>
  );

  return (
    <section className="panel space-y-3 p-4" aria-labelledby="objectif-titre">
      <h2 id="objectif-titre" className="smallcaps flex items-center gap-2 text-brass">
        <Target size={16} /> Objectif {year}
      </h2>
      {readingGoal && !editing ? (
        <>
          <p className="text-parchment">
            <span className="gilt text-3xl">{done}</span>
            <span className="text-parchment-dim"> sur {readingGoal} livre{readingGoal > 1 ? "s" : ""}</span>
            {done >= readingGoal && <span className="ml-2 text-brass-light">· atteint ✦</span>}
          </p>
          <ProgressBar value={Math.min(1, done / readingGoal)} />
          <div className="flex gap-4 text-sm">
            <button onClick={() => { setValue(String(readingGoal)); setEditing(true); }} className="hit text-brass hover:text-brass-light">
              Modifier
            </button>
            <button onClick={() => save(null)} className="hit text-parchment-mute hover:text-parchment-dim">
              Retirer l&apos;objectif
            </button>
          </div>
        </>
      ) : (
        <>
          {!editing && <p className="text-sm text-parchment-dim">Fixe-toi un nombre de livres pour l&apos;année, si ça te motive. Rien ne te sera reproché.</p>}
          {form}
        </>
      )}
      {err && <p role="alert" className="text-sm text-alert">{err}</p>}
    </section>
  );
}
