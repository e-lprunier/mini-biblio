"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Check, Gem, ImageUp, Loader2, PenLine, ScanBarcode, Search } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { flyToShelf } from "@/lib/fly";
import { lookupIsbn, lookupSeries, searchBooks } from "@/lib/lookup";
import { apiFetch } from "@/lib/apiFetch";
import { photosLeft, quotaLine, quotaReachedMessage, type PhotoQuota, type PremiumState } from "@/lib/premium";
import { cleanIsbn, findMatch } from "@/lib/normalize";
import { guessSaga } from "@/lib/series";
import { SameBookPrompt } from "@/components/SameBookPrompt";
import { statusLabel, type BookCandidate, type Status } from "@/lib/types";
import { Scanner } from "@/components/Scanner";
import { BookCover } from "@/components/BookCover";
import { EmptyState } from "@/components/EmptyState";
import { StatusPicker } from "@/components/StatusPicker";

type Mode = "scan" | "search" | "photo";

export function AddBook({ photoReady }: { photoReady: boolean }) {
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("mode") === "search" ? "search" : "scan");
  const [candidate, setCandidate] = useState<BookCandidate | null>(null);
  const [notFound, setNotFound] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [seed, setSeed] = useState(params.get("q")?.slice(0, 200) ?? "");

  async function onIsbn(isbn: string) {
    setLoading(true);
    setNotFound(null);
    let c: BookCandidate | null;
    try {
      c = await lookupIsbn(isbn);
    } catch {
      return setLoading(false); // refus de l'API : le message s'affiche en haut, ce n'est pas « introuvable »
    }
    setLoading(false);
    if (c) setCandidate(c);
    else setNotFound(isbn);
  }

  if (candidate) return <Preview candidate={candidate} onBack={() => setCandidate(null)} />;

  return (
    <div className="rise mx-auto max-w-xl space-y-5">
      <h1 className="gilt text-4xl">Ajouter un livre</h1>

      <div className="grid grid-cols-3 gap-1 rounded-full border border-brass/25 p-1">
        {([
          ["scan", "Scanner", ScanBarcode],
          ["search", "Rechercher", Search],
          ["photo", "Photo", Camera],
        ] as const).map(([id, label, Icon]) => {
          const soon = id === "photo" && !photoReady;
          return (
            <button
              key={id}
              onClick={() => setMode(id)}
              disabled={soon}
              aria-pressed={mode === id}
              aria-label={soon ? "Photo : à venir" : undefined}
              className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-[0.95rem] ${
                mode === id ? "bg-brass/15 text-brass-light ring-1 ring-brass/50" : soon ? "text-parchment-mute" : "text-parchment-dim"
              }`}
            >
              <Icon size={17} /> {label}
              {soon && <span className="text-[0.7rem] italic">à venir</span>}
            </button>
          );
        })}
      </div>

      {mode === "scan" && (
        <div className="space-y-4">
          <Scanner onIsbn={onIsbn} paused={loading} ignore={notFound} />
          {loading && (
            <p className="flex items-center justify-center gap-2 text-parchment-dim"><Loader2 className="animate-spin" size={18} /> Recherche du livre…</p>
          )}
          {notFound && (
            <div className="panel p-4 text-center">
              <p>Aucun livre trouvé pour l&apos;ISBN <b className="text-brass-light">{notFound}</b>.</p>
              <button onClick={() => { setNotFound(null); setMode("search"); }} className="mt-2 text-brass underline underline-offset-4">
                Le chercher par son titre
              </button>
            </div>
          )}
          <IsbnInput onSubmit={onIsbn} />
          <p className="text-center text-sm italic text-parchment-mute">Vise le code-barres au dos du livre (ISBN commençant par 978 ou 979).</p>
        </div>
      )}

      {mode === "search" && <SearchPanel key={seed} onPick={setCandidate} initial={seed} />}
      {mode === "photo" && photoReady && (
        <PhotoPanel
          onPick={setCandidate}
          onSearch={(q) => {
            setSeed(q);
            setMode("search");
          }}
        />
      )}
    </div>
  );
}

function IsbnInput({ onSubmit }: { onSubmit: (isbn: string) => void }) {
  const [v, setV] = useState("");
  const isbn = cleanIsbn(v);
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (isbn) onSubmit(isbn);
      }}
    >
      <input value={v} onChange={(e) => setV(e.target.value)} inputMode="numeric" placeholder="…ou tape l'ISBN" className="field" />
      <button disabled={!isbn} className="btn-brass px-5 disabled:opacity-40">OK</button>
    </form>
  );
}

function SearchPanel({ onPick, initial = "" }: { onPick: (c: BookCandidate) => void; initial?: string }) {
  const [q, setQ] = useState(initial);
  const [results, setResults] = useState<BookCandidate[]>([]);
  const [loading, setLoading] = useState(initial.trim().length >= 3);
  const [manual, setManual] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const id = ++seq.current;
    if (q.trim().length < 3) return;
    const t = setTimeout(async () => {
      const r = await searchBooks(q).catch(() => null);
      if (id === seq.current) {
        setFailed(r === null); // panne réseau ou API : ne pas dire « aucun livre »
        setResults(r ?? []);
        setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  if (manual) return <ManualForm initialTitle={q} onDone={onPick} />;

  return (
    <div className="space-y-3">
      <label className="relative block">
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-parchment-mute" />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setLoading(e.target.value.trim().length >= 3); }} placeholder="Titre, auteur ou ISBN" className="field !pl-10 text-lg" />
        {loading && <Loader2 size={18} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-brass" />}
      </label>

      <ResultList books={q.trim().length < 3 ? [] : results} onPick={onPick} />

      {q.trim().length >= 3 && !loading && results.length === 0 && (
        <EmptyState art="search" title={failed ? "La recherche n'a pas abouti" : "Aucun livre ne répond à ce nom"} className="py-4">
          <p className="max-w-xs text-sm text-parchment-dim">
            {failed
              ? "Vérifie ta connexion puis modifie un mot pour relancer, ou ajoute le livre à la main."
              : "Vérifie l'orthographe, essaie le nom de l'auteur seul, ou ajoute-le à la main."}
          </p>
        </EmptyState>
      )}

      <button onClick={() => setManual(true)} className="flex w-full items-center justify-center gap-2 py-3 text-brass hover:text-brass-light">
        <PenLine size={16} /> Introuvable ? L&apos;ajouter à la main
      </button>
    </div>
  );
}

function ResultList({ books, onPick }: { books: BookCandidate[]; onPick: (c: BookCandidate) => void }) {
  return (
    <ul className="space-y-2">
      {books.map((r, i) => (
        <li key={`${r.isbn}-${i}`}>
          <button onClick={() => onPick(r)} className="panel flex w-full gap-3 p-2.5 text-left hover:border-brass/50">
            <BookCover book={r} className="w-12 shrink-0" />
            <span className="min-w-0 py-0.5">
              <span className="block leading-tight text-parchment line-clamp-2">{r.title}</span>
              <span className="block text-sm italic text-parchment-mute line-clamp-1">
                {r.author}
                {r.publishedYear ? ` · ${r.publishedYear}` : ""}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Réduit la photo (1280 px au plus) et la renvoie en JPEG base64, sans l'en-tête data:. */
async function shrink(file: File): Promise<{ base64: string; url: string }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * k);
  canvas.height = Math.round(bmp.height * k);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const url = canvas.toDataURL("image/jpeg", 0.82);
  return { base64: url.slice(url.indexOf(",") + 1), url };
}

type PhotoState =
  | { step: "idle" }
  | { step: "reading"; url: string }
  | { step: "done"; url: string; read: { title: string; author: string; isbn: string | null } | null; books: BookCandidate[] }
  | { step: "error"; url: string | null; message: string };

/** Le compteur de photos du lecteur (en ligne seulement ; null en mode local ou tant qu'il n'est pas chargé). */
function usePhotoQuota() {
  const { mode } = useLibrary();
  const [quota, setQuota] = useState<PhotoQuota | null>(null);
  useEffect(() => {
    if (mode !== "cloud") return;
    let alive = true;
    apiFetch("/api/premium")
      .then((r) => (r.ok ? (r.json() as Promise<PremiumState>) : null))
      .then((s) => { if (alive && s?.photos) setQuota(s.photos); })
      .catch(() => {});
    return () => { alive = false; };
  }, [mode]);
  return [quota, setQuota] as const;
}

/** Plus de photos : écran « Passe Premium » (gratuit) ou rendez-vous le mois prochain (Premium). */
function QuotaReached({ quota }: { quota: PhotoQuota }) {
  return (
    <div className="panel space-y-3 p-5 text-center" role="status">
      <Gem size={28} className="mx-auto text-brass" aria-hidden />
      {quota.plan === "free" && <p className="gilt text-2xl">{quota.quota === 0 ? "Réservé à Premium" : "Passe Premium"}</p>}
      <p className="text-parchment-dim">{quotaReachedMessage(quota)}</p>
      {quota.plan === "free" && (
        <Link href="/premium" className="btn-brass inline-flex items-center justify-center gap-2 px-5 py-2.5">
          <Gem size={17} /> Découvrir Premium
        </Link>
      )}
    </div>
  );
}

function PhotoPanel({ onPick, onSearch }: { onPick: (c: BookCandidate) => void; onSearch: (q: string) => void }) {
  const [state, setState] = useState<PhotoState>({ step: "idle" });
  const [quota, setQuota] = usePhotoQuota();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    let img: { base64: string; url: string };
    try {
      img = await shrink(file);
    } catch {
      return setState({ step: "error", url: null, message: "Ce fichier n'est pas une image lisible." });
    }
    setState({ step: "reading", url: img.url });
    try {
      const r = await apiFetch("/api/couverture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: img.base64 }),
      });
      const data = await r.json().catch(() => ({}));
      if (data.quota) setQuota(data.quota as PhotoQuota);
      if (r.status === 403 && data.quota) return setState({ step: "idle" });
      if (!r.ok)
        return setState({ step: "error", url: img.url, message: data.error ?? "La lecture de la photo a échoué. Réessaie dans un instant." });
      setState({ step: "done", url: img.url, read: data.read ?? null, books: data.books ?? [] });
    } catch {
      setState({ step: "error", url: img.url, message: "Pas de connexion : la photo n'a pas pu être envoyée." });
    }
  }

  const pickers = (
    <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
    </>
  );
  const counter = quota && quotaLine(quota) && (
    <p className="text-center text-sm text-parchment-mute" aria-live="polite">
      {quotaLine(quota)}
      {quota.plan === "free" && photosLeft(quota) > 0 && (
        <>
          {" · "}
          <Link href="/premium" className="text-brass underline-offset-4 hover:underline">100 par mois avec Premium</Link>
        </>
      )}
    </p>
  );
  const again = (label: string) =>
    quota && photosLeft(quota) === 0 ? (
      <QuotaReached quota={quota} />
    ) : (
    <div className="grid grid-cols-2 gap-2">
      <button onClick={() => camera.current?.click()} className="btn-brass flex items-center justify-center gap-2 py-2.5">
        <Camera size={17} /> {label}
      </button>
      <button onClick={() => gallery.current?.click()} className="btn-ghost flex items-center justify-center gap-2 py-2.5">
        <ImageUp size={17} /> Depuis la galerie
      </button>
    </div>
    );

  if (state.step === "idle" && quota && photosLeft(quota) === 0)
    return (
      <div className="space-y-4">
        <QuotaReached quota={quota} />
        {counter}
      </div>
    );

  if (state.step === "idle")
    return (
      <div className="space-y-4">
        {pickers}
        <div className="panel space-y-2 p-5 text-center">
          <Camera size={30} className="mx-auto text-brass" aria-hidden />
          <p className="text-parchment">Photographie la couverture, le dos ou la page de titre.</p>
          <p className="text-sm text-parchment-mute">Pratique pour les livres sans code-barres : anciennes éditions, livres d&apos;occasion.</p>
        </div>
        {again("Prendre une photo")}
        {counter}
        <p className="text-center text-xs italic text-parchment-mute">
          La photo est envoyée à Claude (Anthropic) pour être lue, puis oubliée : mini-biblio ne la conserve pas.
        </p>
      </div>
    );

  const thumb = state.url && (
    // eslint-disable-next-line @next/next/no-img-element -- aperçu local (data:), rien à optimiser
    <img src={state.url} alt="Ta photo" className="h-28 w-auto shrink-0 rounded object-cover ring-1 ring-brass/30" />
  );

  if (state.step === "reading")
    return (
      <div className="flex items-center gap-4 panel p-4" aria-live="polite">
        {thumb}
        <p className="flex items-center gap-2 text-parchment-dim">
          <Loader2 className="animate-spin text-brass" size={18} /> Le libraire déchiffre la couverture…
        </p>
      </div>
    );

  if (state.step === "error")
    return (
      <div className="space-y-4">
        {pickers}
        <div className="flex items-center gap-4 panel p-4" role="alert">
          {thumb}
          <p className="text-parchment-dim">{state.message}</p>
        </div>
        {again("Reprendre une photo")}
        {counter}
      </div>
    );

  const { read, books } = state;
  const query = read ? `${read.title} ${read.author}`.trim() : "";
  return (
    <div className="space-y-4">
      {pickers}
      <div className="flex items-center gap-4 panel p-4" aria-live="polite">
        {thumb}
        {read ? (
          <p className="text-parchment-dim">
            <span className="smallcaps block text-xs text-brass">J&apos;ai lu</span>
            <span className="text-parchment">« {read.title || "titre illisible"} »</span>
            {read.author && <span className="block italic">{read.author}</span>}
          </p>
        ) : (
          <p className="text-parchment-dim">Je ne reconnais pas de livre sur cette photo. Cadre la couverture de plus près, bien éclairée.</p>
        )}
      </div>

      {books.length > 0 && (
        <>
          <p className="text-sm text-parchment-mute">Choisis l&apos;édition qui correspond :</p>
          <ResultList books={books} onPick={onPick} />
        </>
      )}
      {read && books.length === 0 && <p className="text-parchment-dim">Aucun catalogue ne connaît ce livre sous ce nom.</p>}

      {query && (
        <button onClick={() => onSearch(query)} className="flex w-full items-center justify-center gap-2 py-2 text-brass hover:text-brass-light">
          <Search size={16} /> Pas le bon ? Chercher « {query.length > 40 ? `${query.slice(0, 40)}…` : query} »
        </button>
      )}
      {again("Une autre photo")}
      {counter}
    </div>
  );
}

function ManualForm({ initialTitle, onDone }: { initialTitle: string; onDone: (c: BookCandidate) => void }) {
  const [title, setTitle] = useState(initialTitle);
  const [author, setAuthor] = useState("");
  return (
    <form
      className="panel space-y-3 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        onDone({ isbn: null, title: title.trim(), author: author.trim(), categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null, pageCount: null });
      }}
    >
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre" className="field" required />
      <input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Auteur" className="field" />
      <button className="btn-brass w-full py-2.5">Continuer</button>
    </form>
  );
}

function Preview({ candidate, onBack }: { candidate: BookCandidate; onBack: () => void }) {
  const { books, add, addOrAttach, setStatus, notify, reportError } = useLibrary();
  const coverRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [notThatOne, setNotThatOne] = useState(false);
  const found = findMatch(candidate, books);
  // Doute (titre seulement proche) : on demande « C'est ce livre ? » avant de proposer l'ajout.
  const doubt = found?.kind === "maybe" && !notThatOne ? found.book : null;
  const match = found && found.kind !== "maybe" ? found : null;
  const [status, setSt] = useState<Status>("wishlist");
  const [owned, setOwned] = useState(false);
  const [saving, setSaving] = useState(false);
  // Saga : celle d'un catalogue (BnF, Google Books), sinon un motif du titre, sinon une saga du même auteur (à confirmer).
  const [catalogueSeries, setCatalogueSeries] = useState<{ name: string; index: number; source: string } | null>(null);
  const saga = useMemo(() => guessSaga(candidate, catalogueSeries, books), [candidate, catalogueSeries, books]);
  const [sagaChoice, setSagaChoice] = useState<boolean | null>(null);
  const inSaga = sagaChoice ?? (saga ? saga.from !== "auteur" : false);
  useEffect(() => {
    if (!candidate.isbn) return;
    const ctrl = new AbortController();
    lookupSeries(candidate.isbn, ctrl.signal)
      .then((s) => !ctrl.signal.aborted && setCatalogueSeries(s))
      .catch(() => {}); // sans catalogue : motif du titre ou même auteur
    return () => ctrl.abort();
  }, [candidate.isbn]);

  function pick(s: Status) {
    setSt(s);
    setOwned(s !== "wishlist");
  }

  async function save() {
    setSaving(true);
    try {
      const book = await add({ ...candidate, status, owned, ...(saga && inSaga ? { series: saga.name, seriesIndex: saga.index } : {}) });
      // La couverture file vers l'onglet Biblio (la wishlist est dans la pièce, à gauche), puis on ouvre sa fiche.
      await flyToShelf(coverRef.current, "/");
      notify(status === "wishlist" ? "Ajouté à ta wishlist" : "Rangé dans ta bibliothèque");
      router.push(`/livre/${book.id}`);
    } catch (e) {
      setSaving(false);
      reportError(e instanceof Error ? e.message : "Ajout impossible pour l'instant. Réessaie.");
    }
  }

  return (
    <div className="rise mx-auto max-w-xl space-y-5">
      <button onClick={onBack} className="text-sm text-brass">← Autre livre</button>

      <div className="flex gap-4">
        <div ref={coverRef} className="w-28 shrink-0 sm:w-36">
          <BookCover book={candidate} className="w-full" />
        </div>
        <div className="min-w-0">
          <h1 className="font-display text-3xl leading-tight text-parchment">{candidate.title}</h1>
          <p className="mt-1 italic text-parchment-dim">{candidate.author}</p>
          <p className="mt-2 text-sm text-parchment-mute">
            {[candidate.publisher, candidate.publishedYear, candidate.pageCount && `${candidate.pageCount} p.`].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>

      {doubt ? (
        <SameBookPrompt
          existing={doubt}
          onSame={async () => {
            try {
              const placed = await addOrAttach({ ...candidate, status: doubt.status, owned: doubt.owned }, doubt); // complète sa fiche
              router.push(`/livre/${placed.book.id}`);
            } catch (e) {
              reportError(e instanceof Error ? e.message : "Enregistrement impossible pour l'instant.");
            }
          }}
          onOther={() => setNotThatOne(true)}
        />
      ) : match ? (
        <div className="panel space-y-3 border-bottle-light/60 bg-bottle/40 p-4">
          <p className="flex items-start gap-2 text-lg">
            <Check className="mt-1 shrink-0 text-brass-light" size={20} />
            <span>
              {match.kind === "exact" ? "Tu l'as déjà" : "Tu as déjà une autre édition de ce livre"}
              {" — "}
              <b className="text-brass-light">{statusLabel(match.book.status)}</b>
              {match.book.owned ? ", dans ta bibliothèque." : "."}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {match.book.status === "wishlist" && (
              <button
                onClick={async () => { await setStatus(match.book, "pile"); router.push(`/livre/${match.book.id}`); }}
                className="btn-brass px-4 py-2"
              >
                Je l&apos;achète → À lire
              </button>
            )}
            <Link href={`/livre/${match.book.id}`} className="btn-ghost px-4 py-2">Voir la fiche</Link>
          </div>
        </div>
      ) : (
        <div className="panel space-y-4 p-4">
          <div>
            <p className="smallcaps mb-2 text-brass">Où le ranger ?</p>
            <StatusPicker value={status} onChange={pick} />
          </div>
          <label className="flex items-center gap-3 text-parchment-dim">
            <input type="checkbox" checked={owned} onChange={(e) => setOwned(e.target.checked)} className="h-5 w-5 accent-[#c9a45c]" />
            Je le possède
          </label>
          {saga && (
            <label className="flex items-start gap-3 text-parchment-dim">
              <input type="checkbox" checked={inSaga} onChange={(e) => setSagaChoice(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#c9a45c]" />
              <span>
                {saga.from === "auteur" ? "Fait partie de " : "Saga "}« {saga.name} », tome {saga.index}
                {saga.from === "auteur" ? " ?" : ""}
                <span className="block text-xs text-parchment-mute">
                  {saga.from === "catalogue"
                    ? `D'après ${saga.source ?? "le catalogue"}.`
                    : saga.from === "titre"
                      ? "Lu dans le titre."
                      : "Tu as cette saga du même auteur : coche si ce livre en est la suite."}
                </span>
              </span>
            </label>
          )}
          <button onClick={save} disabled={saving} className="btn-brass w-full py-3 text-lg disabled:opacity-60">
            {saving ? "Rangement…" : "Ajouter à ma bibliothèque"}
          </button>
        </div>
      )}

      {candidate.summary && <p className="leading-relaxed text-parchment-dim line-clamp-6">{candidate.summary}</p>}
    </div>
  );
}
