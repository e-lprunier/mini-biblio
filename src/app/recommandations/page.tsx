"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";
import type { Recommendation } from "@/lib/types";
import { BookCover } from "@/components/BookCover";

const LOCAL_DISMISSED = "mini-biblio:recos-ecartees";
const CACHE = "mini-biblio:recos-cache";

type Seeds = { authors: string[]; themes: string[]; hasLikes: boolean };

export default function RecommendationsPage() {
  const { books, ready, add, session } = useLibrary();
  const [recs, setRecs] = useState<Recommendation[] | null>(null);
  const [similar, setSimilar] = useState<Recommendation[]>([]);
  const [seeds, setSeeds] = useState<Seeds | null>(null);
  const [loading, setLoading] = useState(false);
  const [added, setAdded] = useState<Set<string>>(new Set());

  // Empreinte de la bibliothèque : on recalcule seulement si elle a changé (notes, statuts, ajouts)
  const fingerprint = useMemo(
    () => books.map((b) => `${b.id}:${b.status}:${b.rating ?? ""}`).sort().join(","),
    [books],
  );

  const loadDismissed = useCallback(async (): Promise<string[]> => {
    if (isCloud && session) {
      const { data } = await supabase().from("rec_dismissed").select("rec_key");
      return (data ?? []).map((r: { rec_key: string }) => r.rec_key);
    }
    try {
      return JSON.parse(localStorage.getItem(LOCAL_DISMISSED) ?? "[]");
    } catch {
      return [];
    }
  }, [session]);

  const load = useCallback(
    async (force = false) => {
      if (!force) {
        try {
          const cached = JSON.parse(sessionStorage.getItem(CACHE) ?? "null");
          if (cached?.fingerprint === fingerprint) {
            setRecs(cached.recs);
            setSeeds(cached.seeds);
            return;
          }
        } catch {
          /* cache illisible */
        }
      }
      setLoading(true);
      const dismissed = await loadDismissed();
      const r = await fetch("/api/recommandations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          books: books.map(({ title, author, isbn, categories, status, rating }) => ({ title, author, isbn, categories, status, rating })),
          dismissed,
        }),
      })
        .then((x) => x.json())
        .catch(() => ({ recs: [], seeds: null }));
      setRecs(r.recs ?? []);
      setSeeds(r.seeds ?? null);
      setLoading(false);
      try {
        sessionStorage.setItem(CACHE, JSON.stringify({ fingerprint, recs: r.recs, seeds: r.seeds }));
      } catch {
        /* stockage indisponible */
      }
    },
    [books, fingerprint, loadDismissed],
  );

  // Recommandations par similarité (niveau 2), calculées par le moteur Python
  useEffect(() => {
    if (!isCloud || !session) return;
    supabase()
      .from("recommendations")
      .select("*")
      .order("score", { ascending: false })
      .limit(12)
      .then(({ data }) =>
        setSimilar(
          (data ?? []).map((r: Record<string, unknown>) => ({
            key: r.rec_key as string,
            isbn: (r.isbn as string) ?? null,
            title: r.title as string,
            author: (r.author as string) ?? "",
            coverUrl: (r.cover_url as string) ?? null,
            summary: (r.summary as string) ?? null,
            categories: (r.categories as string[]) ?? [],
            publisher: null,
            publishedYear: null,
            pageCount: null,
            score: r.score as number,
            reason: (r.reason as string) ?? "",
            source: "similarite",
          })),
        ),
      );
  }, [session]);

  useEffect(() => {
    if (ready && books.length) queueMicrotask(() => load());
  }, [ready, books.length, load]);

  async function dismiss(r: Recommendation) {
    setRecs((xs) => xs?.filter((x) => x.key !== r.key) ?? null);
    setSimilar((xs) => xs.filter((x) => x.key !== r.key));
    if (isCloud && session) await supabase().from("rec_dismissed").upsert({ rec_key: r.key });
    else {
      try {
        const cur = JSON.parse(localStorage.getItem(LOCAL_DISMISSED) ?? "[]");
        localStorage.setItem(LOCAL_DISMISSED, JSON.stringify([...cur, r.key]));
      } catch {
        /* stockage indisponible */
      }
    }
  }

  async function toWishlist(r: Recommendation) {
    setAdded((s) => new Set(s).add(r.key));
    const { title, author, isbn, categories, summary, coverUrl, publisher, publishedYear, pageCount } = r;
    await add({ title, author, isbn, categories, summary, coverUrl, publisher, publishedYear, pageCount, status: "wishlist", owned: false });
  }

  if (!ready) return null;

  if (!books.some((b) => b.status !== "wishlist"))
    return (
      <Intro>
        Ajoute quelques livres que tu as lus et <b className="text-brass-light">note-les</b> : les recommandations partent des livres que tu as aimés (4★ et plus).
      </Intro>
    );

  const visible = (recs ?? []).filter((r) => !added.has(r.key));
  const visibleSimilar = similar.filter((r) => !added.has(r.key) && !visible.some((v) => v.key === r.key));

  return (
    <div className="rise space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="gilt text-4xl">Pour toi</h1>
          {seeds && (seeds.authors.length > 0 || seeds.themes.length > 0) && (
            <p className="mt-1 text-sm italic text-parchment-mute">
              D&apos;après tes goûts : {[...seeds.authors.slice(0, 3), ...seeds.themes.slice(0, 2)].join(", ")}
            </p>
          )}
        </div>
        <button onClick={() => load(true)} disabled={loading} aria-label="Actualiser" className="btn-ghost p-2.5 disabled:opacity-50">
          <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
        </button>
      </div>

      {seeds && !seeds.hasLikes && (
        <p className="panel p-3 text-sm text-parchment-dim">
          Astuce : note tes lectures (★) pour des recommandations plus justes. Pour l&apos;instant, je me base sur toute ta bibliothèque.
        </p>
      )}

      {visibleSimilar.length > 0 && (
        <Section title="Lectures proches" subtitle="d'après le contenu des livres que tu as aimés">
          {visibleSimilar.map((r) => (
            <Card key={r.key} r={r} onAdd={() => toWishlist(r)} onDismiss={() => dismiss(r)} />
          ))}
        </Section>
      )}

      {recs === null || (loading && !visible.length) ? (
        <p className="flex items-center justify-center gap-2 py-16 italic text-parchment-mute">
          <Loader2 className="animate-spin" size={18} /> Le libraire parcourt les rayons…
        </p>
      ) : visible.length === 0 ? (
        <p className="py-16 text-center italic text-parchment-mute">Rien de nouveau pour l&apos;instant. Ajoute et note d&apos;autres lectures !</p>
      ) : (
        <Section title="Auteurs et thèmes que tu aimes">
          {visible.map((r) => (
            <Card key={r.key} r={r} onAdd={() => toWishlist(r)} onDismiss={() => dismiss(r)} />
          ))}
        </Section>
      )}

      {added.size > 0 && (
        <p className="text-center text-sm text-parchment-mute">
          <Check size={14} className="mr-1 inline text-brass" />
          {added.size} livre{added.size > 1 ? "s" : ""} ajouté{added.size > 1 ? "s" : ""} à ta <Link href="/wishlist" className="text-brass underline-offset-4 hover:underline">wishlist</Link>
        </p>
      )}
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2>
        <span className="smallcaps text-brass">{title}</span>
        {subtitle && <span className="ml-2 text-sm italic text-parchment-mute">{subtitle}</span>}
      </h2>
      <ul className="grid gap-3 sm:grid-cols-2">{children}</ul>
    </section>
  );
}

function Card({ r, onAdd, onDismiss }: { r: Recommendation; onAdd: () => void; onDismiss: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="panel flex gap-3 p-3">
      <BookCover book={r} className="w-20 shrink-0 self-start" />
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="font-display text-xl leading-tight text-parchment line-clamp-2">{r.title}</p>
        <p className="text-sm italic text-parchment-dim line-clamp-1">{r.author}</p>
        <p className="mt-1 text-xs text-brass/90">{r.reason}</p>
        {r.summary && (
          <button onClick={() => setOpen(!open)} className={`mt-1.5 text-left text-sm leading-snug text-parchment-mute ${open ? "" : "line-clamp-2"}`}>
            {r.summary}
          </button>
        )}
        <div className="mt-auto flex gap-2 pt-2">
          <button onClick={onAdd} className="btn-brass flex items-center gap-1.5 px-3 py-1.5 text-sm">
            <Plus size={15} /> Wishlist
          </button>
          <button onClick={onDismiss} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
            <X size={15} /> Pas pour moi
          </button>
        </div>
      </div>
    </li>
  );
}

function Intro({ children }: { children: React.ReactNode }) {
  return (
    <div className="rise mx-auto max-w-md py-12 text-center">
      <p className="gilt text-4xl">Pour toi</p>
      <p className="fleuron my-5 text-lg">❦</p>
      <p className="text-parchment-dim">{children}</p>
      <Link href="/ajouter" className="btn-brass mt-6 inline-block px-5 py-2.5">Ajouter un livre</Link>
    </div>
  );
}
