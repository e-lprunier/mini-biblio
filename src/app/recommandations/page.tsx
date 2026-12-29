"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronsUp, Heart, RefreshCw, ShoppingBag, X } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { isCloud, supabase } from "@/lib/supabase";
import { apiFetch } from "@/lib/apiFetch";
import { REC_SOURCES, type RecSource, type Recommendation } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { spineColor } from "@/components/Shelf";
import { EmptyState } from "@/components/EmptyState";
import { buyLinks } from "@/lib/links";
import { Immersive } from "@/lib/useImmersive";
import { interleave, parisDay, sameAuthorAfter, shiftDay, tiredKeys, tiredLast, type RecEvent, type Refusal } from "@/lib/recoSignals";
import { logRec, type RecEventKind } from "@/lib/recLog";
import { readCounts } from "@/lib/readings";

const LOCAL_DISMISSED = "mini-biblio:recos-ecartees";
const CACHE = "mini-biblio:recos-cache";

type Seeds = { authors: string[]; themes: string[]; hasLikes: boolean };
/** Un livre écarté, avec ce qu'on en sait (les anciens n'ont que la clé). */
type Dismissed = Refusal & { key: string };

/** Retire des livres du cache de la session : sans cela, un livre écarté revenait au rechargement de la page. */
function dropFromCache(keys: Set<string>) {
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE) ?? "null");
    if (!cached?.recs) return;
    sessionStorage.setItem(CACHE, JSON.stringify({ ...cached, recs: cached.recs.filter((r: Recommendation) => !keys.has(r.key)) }));
  } catch {
    /* stockage indisponible */
  }
}

/** Ce qu'on garde d'un livre écarté : de quoi affaiblir son auteur ou son thème ensuite. */
const refusalOf = (r: Recommendation) => ({
  rec_key: r.key,
  title: r.title.slice(0, 500),
  author: r.author.slice(0, 300) || null,
  categories: r.categories.slice(0, 20).map((c) => c.slice(0, 100)),
  source: r.source,
  seed: r.seed?.slice(0, 300) ?? null,
});

export default function RecommendationsPage() {
  const { books, readings, ready, addOrAttach, notify, session, reportError } = useLibrary();
  // Nombre de lectures par livre : une relecture pèse plus dans les goûts.
  const reads = useMemo(() => readCounts(readings), [readings]);
  const inflight = useRef<AbortController | null>(null);
  const [recs, setRecs] = useState<Recommendation[] | null>(null);
  const [similar, setSimilar] = useState<Recommendation[]>([]);
  const [seeds, setSeeds] = useState<Seeds | null>(null);
  const [loading, setLoading] = useState(false);
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [tired, setTired] = useState<Set<string>>(new Set());
  const logging = isCloud && !!session; // le journal n'existe que dans le compte en ligne
  const log = useCallback(
    (r: Recommendation, event: RecEventKind, extra: { position?: number; duration_ms?: number } = {}) => {
      if (logging) logRec({ rec_key: r.key, source: r.source, event, ...extra });
    },
    [logging],
  );

  // Empreinte de la bibliothèque et du jour : on recalcule si elle a changé (notes, statuts, ajouts) ou le lendemain
  const fingerprint = useMemo(
    () => `${parisDay()}|${books.map((b) => `${b.id}:${b.status}:${b.rating ?? ""}:${reads.get(b.id) ?? 1}`).sort().join(",")}`,
    [books, reads],
  );

  const loadDismissed = useCallback(async (): Promise<Dismissed[]> => {
    if (isCloud && session) {
      const full = await supabase().from("rec_dismissed").select("rec_key, author, categories, source, seed");
      // Base pas encore migrée (0013) : la clé seule suffit à masquer.
      const { data, error } = full.error ? await supabase().from("rec_dismissed").select("rec_key") : full;
      if (error) throw error; // sans cette liste, des livres écartés réapparaîtraient : on n'affiche rien de faux
      return (data ?? []).map((r: Record<string, unknown>) => ({ ...(r as Refusal), key: r.rec_key as string }));
    }
    try {
      const raw: unknown[] = JSON.parse(localStorage.getItem(LOCAL_DISMISSED) ?? "[]");
      // Anciennes entrées : la clé seule ; nouvelles : la clé et ce qu'on sait du livre.
      return raw.map((x) => (typeof x === "string" ? { key: x } : (x as Dismissed))).filter((x) => typeof x?.key === "string");
    } catch {
      return [];
    }
  }, [session]);

  /** Livres montrés plusieurs jours sans réaction : ils passent en fin de liste. */
  const loadTired = useCallback(async (): Promise<string[]> => {
    if (!isCloud || !session) return [];
    const today = parisDay();
    const { data, error } = await supabase().from("rec_events").select("rec_key, event, day").gte("day", shiftDay(today, -21)).limit(5000);
    return error ? [] : tiredKeys((data ?? []) as RecEvent[], today);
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
      // Un seul calcul à la fois : le précédent est annulé, sa réponse ne pourra pas écraser la nouvelle (F9).
      inflight.current?.abort();
      const ctrl = new AbortController();
      inflight.current = ctrl;
      setLoading(true);
      let r: { recs?: Recommendation[]; seeds?: Seeds } | null = null;
      try {
        const [dismissed, tiredNow] = await Promise.all([loadDismissed(), loadTired()]);
        setTired(new Set(tiredNow));
        const res = await apiFetch("/api/recommandations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            books: books.map(({ id, title, author, isbn, categories, status, rating }) => ({
              title, author, isbn, categories, status, rating, reads: reads.get(id) ?? 1,
            })),
            dismissed: dismissed.map((d) => d.key),
            refused: dismissed.filter((d) => d.author || d.categories?.length || d.seed).map(({ author, categories, source, seed }) => ({ author, categories, source, seed })),
            tired: tiredNow,
          }),
          signal: ctrl.signal,
        });
        if (res.ok) r = await res.json();
      } catch {
        r = null;
      }
      if (ctrl.signal.aborted) return; // remplacé par un calcul plus récent, ou page quittée
      inflight.current = null;
      setLoading(false);
      if (!r) {
        // Échec ou refus (le message s'affiche en haut) : on garde ce qui est affiché et on ne met rien en cache.
        setRecs((prev) => prev ?? []);
        return;
      }
      setRecs(r.recs ?? []);
      setSeeds(r.seeds ?? null);
      try {
        sessionStorage.setItem(CACHE, JSON.stringify({ fingerprint, recs: r.recs, seeds: r.seeds }));
      } catch {
        /* stockage indisponible */
      }
    },
    [books, reads, fingerprint, loadDismissed, loadTired],
  );

  useEffect(() => () => inflight.current?.abort(), []);

  // Recommandations du moteur nocturne (plusieurs sources : proches, amis, nouveautés…), dans l'ordre qu'il a choisi
  useEffect(() => {
    if (!isCloud || !session) return;
    let cancelled = false;
    const nightly = () => supabase().from("recommendations").select("*");
    nightly()
      .order("rank", { ascending: true, nullsFirst: false })
      .order("score", { ascending: false })
      .limit(20)
      // Base pas encore migrée (0014, pas de colonne rank) : l'ordre par score suffit.
      .then((res) => (res.error ? nightly().order("score", { ascending: false }).limit(20) : res))
      .then(({ data, error }) => {
        if (cancelled || error) return; // en cas d'erreur, le flux garde les suggestions auteurs / thèmes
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
            source: (REC_SOURCES as readonly unknown[]).includes(r.source) ? (r.source as RecSource) : "similarite",
          })),
        );
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  useEffect(() => {
    if (ready && books.length) queueMicrotask(() => load());
  }, [ready, books.length, load]);

  async function dismiss(r: Recommendation, feed: Recommendation[]) {
    const before = { recs, similar };
    // Les cartes suivantes du même auteur partent aussi tout de suite (elles ne seront pas écartées pour autant).
    const gone = new Set([r.key, ...sameAuthorAfter(feed, r)]);
    setRecs((xs) => xs?.filter((x) => !gone.has(x.key)) ?? null);
    setSimilar((xs) => xs.filter((x) => !gone.has(x.key)));
    if (isCloud && session) {
      const details = refusalOf(r);
      let { error } = await supabase().from("rec_dismissed").upsert(details);
      // Base pas encore migrée (0013) : on enregistre au moins la clé.
      if (error) ({ error } = await supabase().from("rec_dismissed").upsert({ rec_key: r.key }));
      if (!error) {
        dropFromCache(gone);
        log(r, "ecartee", { position: Math.max(0, feed.findIndex((x) => x.key === r.key)) });
        if (gone.size > 1) notify(`Compris : ${gone.size - 1} autre${gone.size > 2 ? "s" : ""} livre${gone.size > 2 ? "s" : ""} de ${r.author.split(",")[0]} retiré${gone.size > 2 ? "s" : ""}.`);
      } else {
        // Pas enregistré : on remet la suggestion plutôt que de faire croire qu'elle est écartée.
        setRecs(before.recs);
        setSimilar(before.similar);
        reportError("Impossible d'écarter ce livre pour l'instant. Réessaie.");
      }
    } else {
      try {
        const cur = JSON.parse(localStorage.getItem(LOCAL_DISMISSED) ?? "[]");
        const { rec_key, ...rest } = refusalOf(r);
        localStorage.setItem(LOCAL_DISMISSED, JSON.stringify([...cur, { key: rec_key, ...rest }]));
        dropFromCache(gone);
      } catch {
        /* stockage indisponible */
      }
    }
  }

  async function toWishlist(r: Recommendation) {
    if (added.has(r.key)) return; // déjà ajouté : pas de doublon sur un double tap
    setAdded((s) => new Set(s).add(r.key));
    const { title, author, isbn, categories, summary, coverUrl, publisher, publishedYear, pageCount } = r;
    try {
      // Déjà là (même ISBN, ou même titre + auteur) : la fiche existante est complétée, rien n'est créé.
      // Un simple doute (titre proche) : on n'ajoute rien et on le dit, plutôt que de risquer un doublon.
      const placed = await addOrAttach({ title, author, isbn, categories, summary, coverUrl, publisher, publishedYear, pageCount, status: "wishlist", owned: false });
      if (placed.kind === "doubt") {
        setAdded((s) => {
          const next = new Set(s);
          next.delete(r.key);
          return next;
        });
        notify(`Tu as peut-être déjà ce livre : « ${placed.book.title} ». Ajoute-le depuis « Ajouter » si c'en est un autre.`);
      } else {
        log(r, "wishlist");
        if (placed.kind === "attached") notify(`« ${placed.book.title} » est déjà dans ta bibliothèque.`);
      }
    } catch (e) {
      setAdded((s) => {
        const next = new Set(s);
        next.delete(r.key);
        return next;
      });
      reportError(e instanceof Error ? e.message : "Ajout à la wishlist impossible.");
    }
  }

  if (!ready) return null;

  if (!books.some((b) => b.status !== "wishlist"))
    return (
      <Intro>
        Ajoute quelques livres que tu as lus et <b className="text-brass-light">note-les</b> : les recommandations partent des livres que tu as aimés (4★ et plus).
      </Intro>
    );

  // Un seul flux : « lectures proches » (similarité) et auteurs / thèmes, mêlés tour à tour ;
  // les livres montrés plusieurs jours sans réaction passent à la fin.
  const feed = tiredLast(interleave(similar, recs ?? []), tired);

  return (
    <div className="fixed inset-0 z-10 sm:top-[4.4rem]">
      <Immersive />
      <div className="relative mx-auto h-full max-w-md">
        {/* En-tête flottant */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between bg-gradient-to-b from-wood-950/80 to-transparent px-4 pb-6 pt-[calc(env(safe-area-inset-top)+0.75rem)] sm:pt-3">
          <div>
            <h1 className="gilt text-2xl leading-none">Pour toi</h1>
            {seeds && (seeds.authors.length > 0 || seeds.themes.length > 0) && (
              <p className="mt-1 max-w-[16rem] truncate text-xs italic text-parchment-mute">
                D&apos;après {[...seeds.authors.slice(0, 3), ...seeds.themes.slice(0, 1)].join(", ")}
              </p>
            )}
          </div>
          <button onClick={() => load(true)} disabled={loading} aria-label="Actualiser" className="pointer-events-auto rounded-full bg-black/30 p-2.5 text-brass-light backdrop-blur disabled:opacity-50">
            <RefreshCw size={18} className={loading ? "animate-spin" : ""} />
          </button>
        </div>

        {recs === null || (loading && feed.length === 0) ? (
          <div role="status" className="flex h-full flex-col items-center justify-center gap-4 px-8">
            <div className="skeleton aspect-[2/3] w-40 rounded-[3px]" aria-hidden />
            <div className="skeleton h-6 w-56 rounded" aria-hidden />
            <div className="skeleton h-4 w-40 rounded" aria-hidden />
            <p className="text-sm italic text-parchment-mute">Le libraire parcourt les rayons…</p>
          </div>
        ) : (
          <div className="no-scrollbar h-full snap-y snap-mandatory overflow-y-scroll overscroll-contain">
            {feed.map((r, i) => (
              <FeedCard
                key={r.key}
                r={r}
                first={i === 0}
                added={added.has(r.key)}
                onAdd={() => toWishlist(r)}
                onDismiss={() => dismiss(r, feed)}
                onShown={() => log(r, "affichee", { position: i })}
                onOpen={() => log(r, "ouverte", { position: i })}
                onDwell={(ms) => log(r, "duree", { position: i, duration_ms: Math.min(ms, 600000) })}
              />
            ))}
            <section className="flex h-full snap-start flex-col items-center justify-center gap-4 px-8 text-center">
              <EmptyState art="lamp" title="Tu as fait le tour des rayons" />
              <p className="max-w-sm text-parchment-dim">
                {seeds && !seeds.hasLikes
                  ? "Note tes lectures (★) pour des suggestions plus justes."
                  : "Ajoute et note d'autres lectures pour en découvrir de nouvelles."}
              </p>
              <button onClick={() => load(true)} className="btn-brass flex items-center gap-2 px-5 py-2.5">
                <RefreshCw size={16} /> Actualiser
              </button>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

/** Une recommandation plein écran, façon TikTok : toucher = résumé, glisser = suivant. */
function FeedCard({
  r,
  first,
  added,
  onAdd,
  onDismiss,
  onShown,
  onOpen,
  onDwell,
}: {
  r: Recommendation;
  first: boolean;
  added: boolean;
  onAdd: () => void;
  onDismiss: () => void;
  onShown: () => void;
  onOpen: () => void;
  onDwell: (ms: number) => void;
}) {
  const [flipped, setFlipped] = useState(false);
  const [hint, setHint] = useState(first);
  const hasCover = r.coverUrl && !r.coverUrl.includes("default=false");
  const buy = buyLinks(r).online[0];
  const ref = useRef<HTMLElement>(null);
  const opened = useRef(false);
  const cb = useRef({ onShown, onDwell });
  useEffect(() => {
    cb.current = { onShown, onDwell };
  });
  const open = () => {
    if (opened.current) return;
    opened.current = true;
    onOpen();
  };

  // Carte à l'écran (aux deux tiers au moins) : « affichée » une fois, puis le temps passé dessus.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let shown = false;
    let since: number | null = null;
    const stop = () => {
      if (since !== null && performance.now() - since >= 1000) cb.current.onDwell(Math.round(performance.now() - since));
      since = null;
    };
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          if (!shown) {
            shown = true;
            cb.current.onShown();
          }
          since ??= performance.now();
        } else stop();
      },
      { threshold: 0.66 },
    );
    io.observe(el);
    const hide = () => document.visibilityState === "hidden" && stop();
    document.addEventListener("visibilitychange", hide);
    return () => {
      stop();
      io.disconnect();
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);

  return (
    <section ref={ref} className="relative flex h-full snap-start snap-always items-center justify-center overflow-hidden" onTouchStart={() => hint && setHint(false)}>
      {/* Fond : la couverture floutée, ou la couleur de reliure */}
      <div className="absolute inset-0" style={{ background: `radial-gradient(circle at 50% 35%, ${spineColor(r.title)}cc, #140d08 75%)` }} />
      {hasCover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={r.coverUrl!} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-125 object-cover opacity-35 blur-2xl" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-wood-950 via-wood-950/30 to-wood-950/40" />

      {/* Couverture / résumé */}
      <button
        onClick={() => {
          if (!flipped) open();
          setFlipped((f) => !f);
          setHint(false);
        }}
        aria-label={flipped ? "Revenir à la couverture" : "Lire le résumé"}
        className="relative z-10 -mt-24 w-[min(62vw,17rem)] [perspective:1200px]"
      >
        <div className={`relative transition-transform duration-500 [transform-style:preserve-3d] ${flipped ? "[transform:rotateY(180deg)]" : ""}`}>
          <div className="[backface-visibility:hidden]">
            <BookCover book={r} className="w-full shadow-[0_30px_60px_-15px_rgba(0,0,0,0.9)]" />
          </div>
          <div className="panel absolute inset-0 flex flex-col overflow-hidden p-4 text-left [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <p className="smallcaps mb-2 text-xs text-brass">Résumé</p>
            <div className="no-scrollbar flex-1 overflow-y-auto text-[0.95rem] leading-snug text-parchment-dim">
              {r.summary ?? <span className="italic text-parchment-mute">Pas de résumé disponible pour ce livre.</span>}
            </div>
          </div>
        </div>
        {!flipped && r.summary && !first && (
          <span className="mt-3 block text-center text-xs italic text-parchment-mute">Touche la couverture pour le résumé</span>
        )}
      </button>

      {/* Actions, à droite comme sur TikTok */}
      <div className="absolute bottom-[calc(env(safe-area-inset-bottom)+10.5rem)] right-3 z-20 sm:bottom-24 flex flex-col items-center gap-4">
        <Action label={added ? "Ajouté" : "Wishlist"} onClick={onAdd} active={added}>
          <Heart size={26} className={added ? "fill-brass-light text-brass-light" : ""} />
        </Action>
        <Action label="Pas pour moi" onClick={onDismiss}>
          <X size={26} />
        </Action>
        <a href={buy.url} target="_blank" rel="noopener noreferrer" onClick={open} className="flex flex-col items-center gap-1 text-[0.65rem] smallcaps text-parchment-dim">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/35 text-parchment ring-1 ring-brass/30 backdrop-blur">
            <ShoppingBag size={22} />
          </span>
          Acheter
        </a>
      </div>

      {/* Titre, auteur, raison */}
      <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-[calc(env(safe-area-inset-bottom)+5.8rem)] pr-20 sm:pb-5">
        <p className="mb-1 text-xs text-brass">{r.reason}</p>
        <p className="font-display text-[1.7rem] font-semibold leading-[1.05] text-parchment line-clamp-3">{r.title}</p>
        <p className="mt-1 italic text-parchment-dim line-clamp-1">
          {r.author}
          {r.publishedYear ? ` · ${r.publishedYear}` : ""}
        </p>
      </div>

      {hint && !flipped && (
        <div className="pointer-events-none absolute bottom-[calc(env(safe-area-inset-bottom)+18rem)] left-1/2 z-30 flex -translate-x-1/2 flex-col items-center text-parchment-dim">
          <span className="mb-1 text-xs italic">Touche la couverture pour le résumé</span>
          <ChevronsUp className="animate-bounce" size={26} />
          <span className="text-xs smallcaps">Glisse vers le haut pour le suivant</span>
        </div>
      )}
    </section>
  );
}

function Action({ label, onClick, active, children }: { label: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className="flex flex-col items-center gap-1 text-[0.65rem] smallcaps text-parchment-dim">
      <span className={`flex h-12 w-12 items-center justify-center rounded-full backdrop-blur ring-1 transition ${active ? "bg-parchment/90 ring-brass" : "bg-black/35 text-parchment ring-brass/30"}`}>
        {children}
      </span>
      {label}
    </button>
  );
}

function Intro({ children }: { children: React.ReactNode }) {
  return (
    <div className="rise mx-auto max-w-md py-12 text-center">
      <h1 className="gilt text-4xl">Pour toi</h1>
      <p className="fleuron my-5 text-lg">❦</p>
      <p className="text-parchment-dim">{children}</p>
      <Link href="/ajouter" className="btn-brass mt-6 inline-block px-5 py-2.5">Ajouter un livre</Link>
    </div>
  );
}
