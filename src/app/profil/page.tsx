"use client";

import { useMemo, useState } from "react";
import { Cloud, HardDrive, Upload } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { STATUSES } from "@/lib/types";
import { convertLegacy, parseLegacy } from "@/lib/legacy";
import { findMatch } from "@/lib/normalize";
import { isCloud, supabase } from "@/lib/supabase";

export default function ProfilePage() {
  const { books, mode, session } = useLibrary();

  const stats = useMemo(() => {
    const year = new Date().getFullYear();
    const read = books.filter((b) => b.status === "lu");
    const rated = read.filter((b) => b.rating);
    const authors = new Map<string, number>();
    for (const b of read) if (b.author) authors.set(b.author, (authors.get(b.author) ?? 0) + 1);
    return {
      readThisYear: read.filter((b) => b.finishedAt?.startsWith(String(year))).length,
      avg: rated.length ? rated.reduce((s, b) => s + (b.rating ?? 0), 0) / rated.length : null,
      pages: read.reduce((s, b) => s + (b.pageCount ?? 0), 0),
      owned: books.filter((b) => b.owned).length,
      topAuthor: [...authors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    };
  }, [books]);

  return (
    <div className="rise mx-auto max-w-2xl space-y-8">
      <h1 className="gilt text-4xl">Mon cabinet de lecture</h1>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={`Lus en ${new Date().getFullYear()}`} value={stats.readThisYear} />
        <Stat label="Note moyenne" value={stats.avg ? stats.avg.toFixed(1) + " ★" : "—"} />
        <Stat label="Pages lues" value={stats.pages ? stats.pages.toLocaleString("fr-FR") : "—"} />
        <Stat label="Livres possédés" value={stats.owned} />
      </section>

      <section className="panel divide-y divide-brass/10">
        {STATUSES.map((s) => (
          <div key={s.id} className="flex justify-between px-4 py-2.5">
            <span className="text-parchment-dim">{s.label}</span>
            <span className="text-brass-light">{books.filter((b) => b.status === s.id).length}</span>
          </div>
        ))}
      </section>

      <Import />

      <section className="panel space-y-2 p-4 text-sm text-parchment-dim">
        {mode === "cloud" ? (
          <>
            <p className="flex items-center gap-2"><Cloud size={16} className="text-brass" /> Synchronisé — connecté en tant que <b>{session?.user.email}</b></p>
            <button onClick={() => isCloud && supabase().auth.signOut()} className="btn-ghost mt-2 px-4 py-1.5">Se déconnecter</button>
          </>
        ) : (
          <p className="flex items-start gap-2">
            <HardDrive size={16} className="mt-0.5 shrink-0 text-brass" />
            Mode local : tes livres sont enregistrés dans ce navigateur uniquement. Configure Supabase pour les synchroniser entre ton téléphone et ton ordinateur.
          </p>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="panel p-4 text-center">
      <p className="gilt text-3xl">{value}</p>
      <p className="smallcaps mt-1 text-xs text-parchment-mute">{label}</p>
    </div>
  );
}

function Import() {
  const { books, add } = useLibrary();
  const [progress, setProgress] = useState<{ done: number; total: number; skipped: number } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function onFile(file: File) {
    setErr(null);
    try {
      const items = parseLegacy(await file.text());
      let skipped = 0;
      const known = [...books];
      setProgress({ done: 0, total: items.length, skipped: 0 });
      for (let i = 0; i < items.length; i++) {
        const nb = await convertLegacy(items[i]);
        if (findMatch(nb, known)) skipped++;
        else known.push(await add(nb));
        setProgress({ done: i + 1, total: items.length, skipped });
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Fichier illisible");
      setProgress(null);
    }
  }

  return (
    <section id="import" className="panel space-y-3 p-4">
      <h2 className="smallcaps text-brass">Importer l&apos;ancienne bibliothèque</h2>
      <p className="text-sm text-parchment-dim">
        Choisis le fichier <code className="text-brass-light">data/&lt;ton pseudo&gt;/books.json</code> de l&apos;ancienne version. Les couvertures et résumés sont complétés automatiquement ; les livres déjà présents sont ignorés.
      </p>
      <label className="btn-ghost inline-flex cursor-pointer items-center gap-2 px-4 py-2">
        <Upload size={16} /> Choisir le fichier
        <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>
      {progress && (
        <div>
          <div className="h-2 overflow-hidden rounded-full bg-black/40">
            <div className="h-full bg-brass transition-all" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
          <p className="mt-1 text-sm text-parchment-mute">
            {progress.done}/{progress.total} livres
            {progress.skipped ? ` · ${progress.skipped} déjà présents` : ""}
            {progress.done === progress.total ? " — terminé ✓" : "…"}
          </p>
        </div>
      )}
      {err && <p className="text-sm text-leather-light">{err}</p>}
    </section>
  );
}
