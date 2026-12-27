"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { loadFeed, type FeedItem } from "@/lib/friends";
import { Avatar } from "@/components/Avatar";
import { BookCover } from "@/components/BookCover";
import { Stars } from "@/components/Stars";
import { Loading } from "@/components/ClassicLibrary";

const PAGE = 20;
const VERB: Record<FeedItem["kind"], string> = { commence: "a commencé", termine: "a terminé", wishlist: "a ajouté à sa wishlist" };

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), "minute");
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (s < 86400 * 30) return rtf.format(-Math.round(s / 86400), "day");
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

export default function FeedPage() {
  const { ready, mode, session } = useLibrary();
  const uid = mode === "cloud" ? (session?.user.id ?? null) : null;
  const [items, setItems] = useState<FeedItem[]>([]);
  const [state, setState] = useState<"loading" | "idle" | "more" | "end" | "error">("loading");

  useEffect(() => {
    if (!uid) return;
    let cancelled = false;
    loadFeed(null, PAGE)
      .then((r) => {
        if (cancelled) return;
        setItems(r);
        setState(r.length < PAGE ? "end" : "idle");
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, [uid]);

  if (!ready) return <Loading />;
  if (mode !== "cloud") return <p className="py-20 text-center italic text-parchment-mute">Le fil nécessite un compte (synchronisation en ligne).</p>;

  async function more() {
    setState("more");
    try {
      const r = await loadFeed(items[items.length - 1]?.id ?? null, PAGE);
      setItems((xs) => [...xs, ...r]);
      setState(r.length < PAGE ? "end" : "idle");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="rise mx-auto max-w-2xl space-y-6">
      <header className="space-y-2">
        <Link href="/profil" className="inline-flex items-center gap-1 text-sm text-parchment-mute hover:text-brass-light">
          <ArrowLeft size={14} /> Profil
        </Link>
        <h1 className="gilt text-4xl">Fil de mes amis</h1>
      </header>

      {state === "loading" ? (
        <p className="py-10 text-center italic text-parchment-mute">Chargement…</p>
      ) : items.length === 0 && state !== "error" ? (
        <div className="panel space-y-3 p-6 text-center">
          <p className="text-parchment">Rien pour l&apos;instant.</p>
          <p className="text-sm text-parchment-dim">Les lectures commencées, terminées et les envies de tes amis apparaîtront ici.</p>
          <Link href="/profil/amis" className="text-brass underline-offset-4 hover:underline">Inviter des amis</Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((e) => (
            <li key={e.id} className="panel flex gap-3 p-3">
              <Link href={`/u/${e.username}`} className="shrink-0" aria-label={e.displayName || e.username}>
                <Avatar url={e.avatarUrl} name={e.displayName || e.username} size={36} />
              </Link>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-sm text-parchment-dim">
                  <Link href={`/u/${e.username}`} className="text-parchment hover:text-brass-light">{e.displayName || `@${e.username}`}</Link>{" "}
                  {VERB[e.kind]} · <time dateTime={e.createdAt} className="text-parchment-mute">{ago(e.createdAt)}</time>
                </p>
                <p className="leading-tight text-parchment">{e.title}</p>
                {e.author && <p className="text-sm italic text-parchment-mute">{e.author}</p>}
                {e.kind === "termine" && e.rating !== null && <Stars value={e.rating} size={14} />}
              </div>
              <BookCover book={e} className="w-12 shrink-0" />
            </li>
          ))}
        </ul>
      )}

      {state === "error" && (
        <p role="alert" className="text-center text-sm text-alert">Impossible de charger le fil pour l&apos;instant. Réessaie plus tard.</p>
      )}
      {(state === "idle" || state === "more") && (
        <div className="flex justify-center">
          <button onClick={more} disabled={state === "more"} className="btn-ghost flex items-center gap-2 px-5 py-2">
            {state === "more" && <Loader2 size={16} className="animate-spin" />} Voir plus
          </button>
        </div>
      )}
    </div>
  );
}
