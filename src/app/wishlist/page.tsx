"use client";

import Link from "next/link";
import { useLibrary } from "@/lib/library";
import { Books, ViewToggle, useView } from "@/components/Books";
import { buyLinks } from "@/lib/links";
import { BookCover } from "@/components/BookCover";
import { MapPin, ShoppingBag } from "lucide-react";

export default function WishlistPage() {
  const { books, ready } = useLibrary();
  const [view, setView] = useView();
  const wished = books.filter((b) => b.status === "wishlist");

  if (!ready) return null;

  return (
    <div className="rise space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="gilt text-4xl">Ma wishlist</h1>
          <p className="italic text-parchment-mute">
            {wished.length ? `${wished.length} livre${wished.length > 1 ? "s" : ""} pas encore sur mes étagères` : "Les livres qui me font envie"}
          </p>
        </div>
        {wished.length > 0 && <ViewToggle view={view} onChange={setView} />}
      </div>

      {wished.length === 0 ? (
        <div className="panel p-6 text-center">
          <p className="text-parchment-dim">Ta wishlist est vide.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Link href="/ajouter?mode=search" className="btn-brass px-4 py-2">Ajouter un livre</Link>
            <Link href="/recommandations" className="btn-ghost px-4 py-2">Voir mes recommandations</Link>
          </div>
        </div>
      ) : (
        <>
          <Books books={wished} view={view} variant="wishlist" />

          <section className="space-y-2">
            <h2 className="smallcaps text-brass">En librairie</h2>
            <ul className="panel divide-y divide-brass/10">
              {wished.map((b) => {
                const l = buyLinks(b);
                return (
                  <li key={b.id} className="flex items-center gap-3 p-3">
                    <Link href={`/livre/${b.id}`} className="w-10 shrink-0"><BookCover book={b} /></Link>
                    <Link href={`/livre/${b.id}`} className="min-w-0 flex-1">
                      <p className="leading-tight text-parchment line-clamp-1">{b.title}</p>
                      <p className="text-sm italic text-parchment-mute line-clamp-1">{b.author}</p>
                    </Link>
                    <a href={l.store[0].url} target="_blank" rel="noopener noreferrer" aria-label="Trouver en librairie" className="hit btn-ghost p-2"><MapPin size={17} /></a>
                    <a href={l.online[0].url} target="_blank" rel="noopener noreferrer" aria-label="Acheter en ligne" className="hit btn-ghost p-2"><ShoppingBag size={17} /></a>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
