"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { findDuplicates } from "@/lib/normalize";
import { mergePatch, pickKeeper } from "@/lib/duplicates";
import { statusLabel, type Book } from "@/lib/types";
import { BookCover } from "@/components/BookCover";
import { EmptyState } from "@/components/EmptyState";

const IGNORED = "mini-biblio:doublons-ignores";
const groupId = (bs: Book[]) => bs.map((b) => b.id).sort().join("+");

const KIND = {
  exact: "Même ISBN : deux fiches pour la même édition",
  edition: "Même titre et même auteur",
  maybe: "Titres proches : peut-être le même livre",
} as const;

function readIgnored(): string[] {
  try {
    return JSON.parse(localStorage.getItem(IGNORED) ?? "[]");
  } catch {
    return [];
  }
}

/** Écran « Doublons » : les fiches qui désignent sans doute le même livre, et leur fusion (la plus complète est gardée). */
export default function DuplicatesPage() {
  const { books, ready } = useLibrary();
  const [ignored, setIgnored] = useState<string[]>([]);
  useEffect(() => setIgnored(readIgnored()), []); // eslint-disable-line react-hooks/set-state-in-effect -- lecture unique du stockage local après hydratation
  const groups = useMemo(() => findDuplicates(books).filter((g) => !ignored.includes(groupId(g.books))), [books, ignored]);

  function ignore(bs: Book[]) {
    const next = [...ignored, groupId(bs)];
    setIgnored(next);
    try {
      localStorage.setItem(IGNORED, JSON.stringify(next.slice(-500)));
    } catch {
      /* stockage indisponible */
    }
  }

  if (!ready) return null;

  return (
    <div className="rise mx-auto max-w-2xl space-y-6">
      <div>
        <Link href="/profil" className="text-sm text-brass">← Profil</Link>
        <h1 className="gilt mt-2 text-4xl">Doublons</h1>
        <p className="italic text-parchment-mute">
          {groups.length
            ? `${groups.length} livre${groups.length > 1 ? "s" : ""} en plusieurs fiches`
            : "Chaque livre de ta bibliothèque n'a qu'une fiche"}
        </p>
      </div>

      {groups.length === 0 ? (
        <EmptyState art="shelf" title="Aucun doublon" className="panel px-6 py-8">
          <p className="max-w-sm text-parchment-dim">
            Les titres sont comparés sans tenir compte des accents, des apostrophes ni des articles, avec l&apos;auteur et l&apos;ISBN.
          </p>
        </EmptyState>
      ) : (
        <ul className="space-y-4">
          {groups.map((g) => (
            <DuplicateGroup key={groupId(g.books)} books={g.books} kind={g.kind} onIgnore={() => ignore(g.books)} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Ce que la fusion va reprendre, en clair. */
function describe(patch: Partial<Book>): string[] {
  const out: string[] = [];
  if (patch.status) out.push(`statut « ${statusLabel(patch.status)} »`);
  if (patch.series) out.push(`saga « ${patch.series} »${patch.seriesIndex != null ? `, tome ${patch.seriesIndex}` : ""}`);
  else if (patch.seriesIndex != null) out.push(`tome ${patch.seriesIndex}`);
  if (patch.rating) out.push(`note ${patch.rating}★`);
  if (patch.review) out.push("avis");
  if (patch.startedAt || patch.finishedAt) out.push("dates de lecture");
  if (patch.currentPage) out.push(`page ${patch.currentPage}`);
  if (patch.isbn) out.push("ISBN");
  if (patch.coverUrl) out.push("couverture");
  if (patch.summary) out.push("résumé");
  return out;
}

function DuplicateGroup({ books, kind, onIgnore }: { books: Book[]; kind: keyof typeof KIND; onIgnore: () => void }) {
  const { mergeBooks, notify, reportError } = useLibrary();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const keep = pickKeeper(books);
  const others = books.filter((b) => b.id !== keep.id);
  const taken = describe(mergePatch(keep, others));

  async function merge() {
    setBusy(true);
    try {
      await mergeBooks(books);
      notify(`Fiches fusionnées : « ${keep.title} »`);
    } catch (e) {
      setBusy(false);
      reportError(e instanceof Error ? e.message : "Fusion impossible pour l'instant. Réessaie.");
    }
  }

  return (
    <li className="panel space-y-3 p-4">
      <p className="smallcaps flex items-center gap-1.5 text-xs text-brass">
        <Copy size={13} /> {KIND[kind]}
      </p>
      <ul className="space-y-2">
        {[keep, ...others].map((b) => (
          <li key={b.id} className="flex items-center gap-3">
            <Link href={`/livre/${b.id}`} className="w-12 shrink-0">
              <BookCover book={b} className="w-12" />
            </Link>
            <div className="min-w-0 flex-1">
              <p className="leading-tight text-parchment line-clamp-2">{b.title}</p>
              <p className="text-xs text-parchment-mute">
                {[
                  b.author,
                  statusLabel(b.status),
                  b.isbn ? `ISBN ${b.isbn}` : "sans ISBN",
                  b.series ? `${b.series}${b.seriesIndex != null ? ` T${b.seriesIndex}` : ""}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            {b.id === keep.id && <span className="shrink-0 rounded-full bg-brass/20 px-2 py-0.5 text-xs text-brass-light">gardée</span>}
          </li>
        ))}
      </ul>

      {confirm ? (
        <div className="space-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/30">
          <p className="text-sm text-parchment-dim">
            On garde la fiche la plus complète{taken.length ? `, qui reprend : ${taken.join(", ")}` : ""}.{" "}
            {others.length > 1 ? `Les ${others.length} autres fiches sont supprimées` : "L'autre fiche est supprimée"}, ses citations et prêts passent sur la fiche gardée.
          </p>
          <div className="flex flex-wrap gap-2">
            <button onClick={merge} disabled={busy} className="btn-brass flex items-center gap-1.5 px-3 py-1.5 text-sm disabled:opacity-60">
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Oui, fusionner
            </button>
            <button onClick={() => setConfirm(false)} disabled={busy} className="btn-ghost px-3 py-1.5 text-sm">
              Annuler
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setConfirm(true)} className="btn-ghost px-3 py-1.5 text-sm">
            Fusionner…
          </button>
          <button onClick={onIgnore} className="btn-ghost px-3 py-1.5 text-sm text-parchment-mute">
            Ce sont deux livres différents
          </button>
        </div>
      )}
    </li>
  );
}
