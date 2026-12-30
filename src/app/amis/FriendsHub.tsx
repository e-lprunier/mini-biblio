"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, Search, Share2, UserPlus } from "lucide-react";
import { useLibrary } from "@/lib/library";
import {
  blockUser, inviteUrl, loadFeed, loadFriendBook, removeFriend, respond, searchProfiles, sendRequest, shareLink, unblockUser, useFriends,
  type FeedItem, type Relation, type SendResult,
} from "@/lib/friends";
import { feedVerb, groupFeed, type FeedGroup } from "@/lib/feed";
import type { Book } from "@/lib/types";
import { Avatar } from "@/components/Avatar";
import { BookCover } from "@/components/BookCover";
import { FriendBook } from "@/components/FriendBook";
import { PremiumBadge } from "@/components/PremiumBadge";
import { PseudoChooser } from "@/components/PseudoChooser";
import { Stars } from "@/components/Stars";
import { Loading } from "@/components/ClassicLibrary";

export type View = "fil" | "amis";

/** Onglet Amis : demandes reçues en tête, puis le fil de leurs lectures ou la gestion des amis (inviter, chercher). */
export function FriendsHub({ initial }: { initial: View }) {
  const { ready, mode, session, profile, reportError } = useLibrary();
  const { list, loaded } = useFriends(mode === "cloud" ? (session?.user.id ?? null) : null);
  const [view, setView] = useState<View>(initial);

  if (!ready) return <Loading />;
  if (mode !== "cloud")
    return <p className="py-20 text-center italic text-parchment-mute">Les amis nécessitent un compte (synchronisation en ligne).</p>;

  const by = (r: Relation["relation"]) => list.filter((x) => x.relation === r);
  const act = (f: () => Promise<unknown>) => () => f().catch((e) => reportError(e instanceof Error ? e.message : "Action impossible"));
  const friends = by("ami").length;

  return (
    <div className="rise mx-auto max-w-2xl space-y-6">
      <header className="space-y-2">
        <h1 className="gilt text-4xl">Amis</h1>
        <p className="text-sm text-parchment-dim">
          Tes amis voient ta bibliothèque, même si ton profil est privé, et suivent tes lectures dans leur fil. Jamais le texte de tes avis.
        </p>
      </header>

      {by("recue").length > 0 && (
        <Group title="Demandes reçues">
          {by("recue").map((r) => (
            <Row key={r.id} r={r}>
              <button onClick={act(() => respond(r.id, true))} className="btn-brass px-3 py-1.5 text-sm">Accepter</button>
              <Menu
                items={[
                  { label: "Refuser", run: act(() => respond(r.id, false)) },
                  { label: "Bloquer", run: act(() => blockUser(r.username)), danger: true },
                ]}
              />
            </Row>
          ))}
        </Group>
      )}

      <div role="tablist" aria-label="Amis" className="flex rounded-full border border-brass/25 p-0.5">
        {(
          [
            ["fil", "Fil"],
            ["amis", friends ? `Mes amis (${friends})` : "Mes amis"],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setView(v)}
            className={`hit flex-1 rounded-full px-4 py-2 text-sm ${view === v ? "bg-brass/20 text-brass-light" : "text-parchment-mute"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === "fil" ? (
        <Feed uid={session?.user.id ?? null} hasFriends={friends > 0 || !loaded} onInvite={() => setView("amis")} />
      ) : (
        <div className="space-y-8">
          <PseudoChooser title="Avant d'inviter tes amis, choisis ton pseudo" />

          {profile?.inviteCode && <Invite code={profile.inviteCode} />}

          <FindReader relations={list} />

          <Group title={`Amis${friends ? ` (${friends})` : ""}`}>
            {!loaded ? (
              <li className="py-3 text-sm italic text-parchment-mute">Chargement…</li>
            ) : friends === 0 ? (
              <li className="py-3 text-sm italic text-parchment-mute">Pas encore d&apos;amis : partage ton lien d&apos;invitation ou cherche un pseudo.</li>
            ) : (
              by("ami").map((r) => (
                <Row key={r.id} r={r}>
                  <Menu
                    items={[
                      { label: "Retirer de mes amis", run: act(() => removeFriend(r.id)) },
                      { label: "Bloquer", run: act(() => blockUser(r.username)), danger: true },
                    ]}
                  />
                </Row>
              ))
            )}
          </Group>

          {by("envoyee").length > 0 && (
            <Group title="Demandes envoyées">
              {by("envoyee").map((r) => (
                <Row key={r.id} r={r}>
                  <button onClick={act(() => removeFriend(r.id))} className="btn-ghost px-3 py-1.5 text-sm">Annuler</button>
                </Row>
              ))}
            </Group>
          )}

          {by("bloque").length > 0 && (
            <Group title="Lecteurs bloqués">
              {by("bloque").map((r) => (
                <Row key={r.id} r={r} link={false}>
                  <button onClick={act(() => unblockUser(r.id))} className="btn-ghost px-3 py-1.5 text-sm">Débloquer</button>
                </Row>
              ))}
            </Group>
          )}
        </div>
      )}
    </div>
  );
}

const PAGE = 30;

/** Fil des amis, regroupé par jour ; un livre touché ouvre sa fiche en lecture seule. */
function Feed({ uid, hasFriends, onInvite }: { uid: string | null; hasFriends: boolean; onInvite: () => void }) {
  const { reportError } = useLibrary();
  const [items, setItems] = useState<FeedItem[]>([]);
  const [state, setState] = useState<"loading" | "idle" | "more" | "end" | "error">("loading");
  const [opened, setOpened] = useState<{ book: Book; owner: string } | null>(null);
  const [opening, setOpening] = useState<number | null>(null);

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

  async function open(e: FeedItem) {
    if (!e.bookId) return;
    setOpening(e.id);
    try {
      const book = await loadFriendBook(e.bookId);
      if (book) setOpened({ book, owner: e.displayName || `@${e.username}` });
      else reportError("Ce livre n'est plus dans sa bibliothèque.");
    } catch {
      reportError("Impossible d'ouvrir ce livre pour l'instant.");
    } finally {
      setOpening(null);
    }
  }

  if (state === "loading") return <p className="py-10 text-center italic text-parchment-mute">Chargement…</p>;
  if (items.length === 0 && state !== "error")
    return (
      <div className="panel space-y-3 p-6 text-center">
        <p className="text-parchment">Rien pour l&apos;instant.</p>
        <p className="text-sm text-parchment-dim">
          Les livres ajoutés, les lectures commencées, terminées et les envies de tes amis apparaîtront ici.
        </p>
        {!hasFriends && (
          <button onClick={onInvite} className="text-brass underline-offset-4 hover:underline">Inviter des amis</button>
        )}
      </div>
    );

  return (
    <div className="space-y-6">
      {groupFeed(items).map((d) => (
        <section key={d.day} className="space-y-3">
          <h2 className="smallcaps text-xs text-parchment-mute first-letter:uppercase">{d.label}</h2>
          <ul className="space-y-3">
            {d.groups.map((g) => (
              <FeedCard key={g.key} g={g} onOpen={open} opening={opening} />
            ))}
          </ul>
        </section>
      ))}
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
      <FriendBook book={opened?.book ?? null} owner={opened?.owner ?? ""} onClose={() => setOpened(null)} />
    </div>
  );
}

function FeedCover({ e, onOpen, opening, className }: { e: FeedItem; onOpen: (e: FeedItem) => void; opening: number | null; className: string }) {
  if (!e.bookId) return <BookCover book={e} className={className} />;
  return (
    <button onClick={() => onOpen(e)} aria-label={`Ouvrir « ${e.title} »`} className={`relative ${className}`} disabled={opening === e.id}>
      <BookCover book={e} />
      {opening === e.id && <Loader2 size={18} className="absolute inset-0 m-auto animate-spin text-brass-light" />}
    </button>
  );
}

function FeedCard({ g, onOpen, opening }: { g: FeedGroup; onOpen: (e: FeedItem) => void; opening: number | null }) {
  const first = g.items[0];
  const name = first.displayName || `@${first.username}`;
  const time = new Date(first.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  const one = g.items.length === 1;

  return (
    <li className="panel space-y-3 p-3">
      <div className="flex gap-3">
        <Link href={`/u/${first.username}`} className="shrink-0" aria-label={name}>
          <Avatar url={first.avatarUrl} name={name} size={36} />
        </Link>
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-sm text-parchment-dim">
            <Link href={`/u/${first.username}`} className="text-parchment hover:text-brass-light">{name}</Link>{" "}
            {feedVerb(g.kind, g.items.length)} · <time dateTime={first.createdAt} className="text-parchment-mute">{time}</time>
          </p>
          {g.kind === "premium" && (
            <Link href="/premium" className="inline-flex items-center gap-2 text-sm text-brass-light hover:text-brass">
              <PremiumBadge size={20} /> Découvrir Premium
            </Link>
          )}
          {one && g.kind !== "premium" && (
            <>
              {first.bookId ? (
                <button onClick={() => onOpen(first)} className="block text-left leading-tight text-parchment hover:text-brass-light">{first.title}</button>
              ) : (
                <p className="leading-tight text-parchment">{first.title}</p>
              )}
              {first.author && <p className="text-sm italic text-parchment-mute">{first.author}</p>}
              {(first.kind === "termine" || first.kind === "relu") && first.rating !== null && <Stars value={first.rating} size={14} />}
            </>
          )}
        </div>
        {one && g.kind !== "premium" && <FeedCover e={first} onOpen={onOpen} opening={opening} className="w-12 shrink-0" />}
      </div>
      {!one && (
        <ul className="no-scrollbar -mx-3 flex gap-3 overflow-x-auto px-3 pb-1">
          {g.items.map((e) => (
            <li key={e.id} className="w-16 shrink-0 space-y-1">
              <FeedCover e={e} onOpen={onOpen} opening={opening} className="block w-16" />
              <p className="text-[0.7rem] leading-tight text-parchment-dim line-clamp-2">{e.title}</p>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Invite({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="panel space-y-3 p-5">
      <h2 className="text-lg text-parchment">Inviter un ami</h2>
      <p className="text-sm text-parchment-dim">
        Envoie ton lien personnel : en l&apos;ouvrant, ton ami voit ton nom et peut t&apos;ajouter en un geste, même sans compte.
      </p>
      <button
        onClick={async () => {
          const c = await shareLink(inviteUrl(code), "Mini-biblio", "Rejoins-moi sur Mini-biblio pour partager nos lectures :");
          if (c) {
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          }
        }}
        className="btn-brass flex w-full items-center justify-center gap-2 py-2.5"
      >
        {copied ? <Check size={18} /> : <Share2 size={18} />} {copied ? "Lien copié" : "Partager mon lien d'invitation"}
      </button>
    </section>
  );
}

const SENT_LABEL: Record<SendResult, string> = {
  envoyee: "Demande envoyée",
  amis: "Vous êtes amis",
  introuvable: "Introuvable",
  soi: "C'est toi",
  indisponible: "Indisponible",
};

function FindReader({ relations }: { relations: Relation[] }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<{ username: string; displayName: string; avatarUrl: string | null }[]>([]);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState<Record<string, SendResult | "envoi">>({});
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const clean = q.trim().toLowerCase().replace(/^@/, "");

  useEffect(() => {
    const id = ++seq.current;
    if (clean.length < 3) return;
    const t = setTimeout(() => {
      searchProfiles(clean)
        .then((r) => id === seq.current && setResults(r))
        .catch(() => id === seq.current && setResults([]))
        .finally(() => id === seq.current && setLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [clean]);

  const rel = (u: string) => relations.find((r) => r.username === u)?.relation;
  const shown = clean.length < 3 ? [] : results;

  async function add(username: string) {
    setError(null);
    setSent((s) => ({ ...s, [username]: "envoi" }));
    try {
      const r = await sendRequest({ username });
      setSent((s) => ({ ...s, [username]: r }));
    } catch (e) {
      setSent((s) => {
        const next = { ...s };
        delete next[username];
        return next;
      });
      setError(e instanceof Error ? e.message : "Demande impossible pour l'instant.");
    }
  }

  return (
    <section className="space-y-3">
      <h2 className="smallcaps text-xs text-parchment-mute">Trouver un lecteur</h2>
      <label className="relative block">
        <span className="sr-only">Chercher un pseudo</span>
        <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-parchment-mute" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setLoading(e.target.value.trim().replace(/^@/, "").length >= 3);
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Pseudo (3 lettres au moins)"
          className="field !pl-10"
        />
        {loading && <Loader2 size={18} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-brass" />}
      </label>
      {error && (
        <p role="alert" className="text-sm text-alert">
          {error}
        </p>
      )}
      {clean.length >= 3 && !loading && shown.length === 0 && <p className="text-sm italic text-parchment-mute">Aucun lecteur avec ce pseudo.</p>}
      <ul className="space-y-2">
        {shown.map((p) => {
          const state = sent[p.username];
          const r = rel(p.username);
          return (
            <li key={p.username} className="panel flex items-center gap-3 p-2.5">
              <Link href={`/u/${p.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar url={p.avatarUrl} name={p.displayName || p.username} size={40} />
                <span className="min-w-0">
                  <span className="block truncate text-parchment">{p.displayName || p.username}</span>
                  <span className="block truncate text-sm text-parchment-mute">@{p.username}</span>
                </span>
              </Link>
              {r === "ami" ? (
                <span className="text-sm text-parchment-mute">Ami</span>
              ) : r === "envoyee" || state === "envoyee" || state === "amis" ? (
                <span className="flex items-center gap-1 text-sm text-parchment-mute">
                  <Check size={14} /> {state && state !== "envoi" ? SENT_LABEL[state] : "Demande envoyée"}
                </span>
              ) : state && state !== "envoi" ? (
                <span className="text-sm text-parchment-mute">{SENT_LABEL[state]}</span>
              ) : (
                <button onClick={() => add(p.username)} disabled={state === "envoi"} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
                  {state === "envoi" ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />} {r === "recue" ? "Accepter" : "Ajouter"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="smallcaps text-xs text-parchment-mute">{title}</h2>
      <ul className="panel divide-y divide-brass/10 px-3">{children}</ul>
    </section>
  );
}

function Row({ r, link = true, children }: { r: Relation; link?: boolean; children: React.ReactNode }) {
  const who = (
    <>
      <Avatar url={r.avatarUrl} name={r.displayName || r.username} size={40} />
      <span className="min-w-0">
        <span className="block truncate text-parchment">{r.displayName || r.username}</span>
        <span className="block truncate text-sm text-parchment-mute">@{r.username}</span>
      </span>
    </>
  );
  return (
    <li className="flex items-center gap-3 py-2.5">
      {link ? (
        <Link href={`/u/${r.username}`} className="flex min-w-0 flex-1 items-center gap-3">{who}</Link>
      ) : (
        <span className="flex min-w-0 flex-1 items-center gap-3">{who}</span>
      )}
      <span className="flex shrink-0 items-center gap-2">{children}</span>
    </li>
  );
}

/** Actions secondaires : un bouton « … » puis une confirmation en un geste (pas de boîte de dialogue). */
function Menu({ items }: { items: { label: string; run: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button onClick={() => setOpen(true)} aria-label="Plus d'actions" className="btn-ghost px-3 py-1.5 text-sm">
        …
      </button>
    );
  return (
    <span className="flex flex-wrap justify-end gap-2">
      {items.map((it) => (
        <button
          key={it.label}
          onClick={() => {
            setOpen(false);
            it.run();
          }}
          className={`rounded-full px-3 py-1.5 text-sm ring-1 ${it.danger ? "text-alert ring-alert/40" : "text-parchment-dim ring-brass/30"}`}
        >
          {it.label}
        </button>
      ))}
      <button onClick={() => setOpen(false)} className="px-2 text-sm text-parchment-mute">
        Annuler
      </button>
    </span>
  );
}

