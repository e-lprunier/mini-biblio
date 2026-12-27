"use client";

import { useEffect, useState } from "react";
import { useLibrary } from "@/lib/library";
import { ClassicLibrary, Empty, Loading } from "@/components/ClassicLibrary";
import { Room } from "@/components/room/Room";

const KEY = "mini-biblio:accueil";

export default function LibraryPage() {
  const { books, ready } = useLibrary();
  const [mode, setMode] = useState<"piece" | "liste">("piece");

  useEffect(() => {
    try {
      if (localStorage.getItem(KEY) === "liste") queueMicrotask(() => setMode("liste"));
    } catch {
      /* stockage indisponible */
    }
  }, []);

  function choose(m: "piece" | "liste") {
    setMode(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* stockage indisponible */
    }
  }

  if (!ready) return <Loading />;
  if (books.length === 0) return <Empty />;
  return (
    <>
      {/* Titre pour les lecteurs d'écran : la pièce et la liste n'en affichent pas */}
      <h1 className="sr-only">Ma bibliothèque</h1>
      {mode === "liste" ? <ClassicLibrary onRoom={() => choose("piece")} /> : <Room books={books} onClassic={() => choose("liste")} />}
    </>
  );
}
