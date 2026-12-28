import { ExternalLink, MapPin, ShoppingBag } from "lucide-react";
import type { Book } from "@/lib/types";
import { buyLinks } from "@/lib/links";

export function BuyLinks({ book }: { book: Pick<Book, "isbn" | "title" | "author"> }) {
  const l = buyLinks(book);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="panel p-4">
        <p className="smallcaps mb-2 flex items-center gap-2 text-brass"><ShoppingBag size={16} /> Acheter en ligne</p>
        <div className="flex flex-wrap gap-2">
          {l.online.map((x) => (
            <a key={x.name} href={x.url} target="_blank" rel="noopener noreferrer" className="hit btn-ghost flex items-center gap-1.5 px-3.5 py-1.5">
              {x.name} <ExternalLink size={14} />
            </a>
          ))}
        </div>
      </div>
      <div className="panel p-4">
        <p className="smallcaps mb-2 flex items-center gap-2 text-brass"><MapPin size={16} /> En librairie</p>
        <div className="space-y-2.5">
          {l.store.map((x) => (
            <div key={x.name}>
              <a href={x.url} target="_blank" rel="noopener noreferrer" className="hit btn-ghost inline-flex items-center gap-1.5 px-3.5 py-1.5">
                {x.name} <ExternalLink size={14} />
              </a>
              <p className="mt-1 text-sm italic text-parchment-mute">{x.hint}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
