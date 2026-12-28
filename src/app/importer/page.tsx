"use client";

import Link from "next/link";
import { useState } from "react";
import { Check, FileUp, Loader2 } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { ImportError, readGoodreads, type GoodreadsImport } from "@/lib/goodreads";
import { STATUSES } from "@/lib/types";
import { Loading } from "@/components/ClassicLibrary";

const MAX_BYTES = 10 * 1024 * 1024;

export default function ImportPage() {
  const { ready, books, addMany } = useLibrary();
  const [preview, setPreview] = useState<GoodreadsImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [added, setAdded] = useState(0);

  if (!ready) return <Loading />;

  async function onFile(file: File | undefined) {
    setError(null);
    setPreview(null);
    setState("idle");
    if (!file) return;
    if (file.size > MAX_BYTES) return setError("Ce fichier est trop lourd (10 Mo au plus).");
    try {
      setPreview(readGoodreads(await file.text(), books));
    } catch (e) {
      setError(e instanceof ImportError ? e.message : "Impossible de lire ce fichier. Vérifie qu'il s'agit bien du CSV exporté par Goodreads.");
    }
  }

  async function save() {
    if (!preview?.books.length) return;
    setState("saving");
    setError(null);
    try {
      const done = await addMany(preview.books);
      setAdded(done.length);
      setState("done");
    } catch (e) {
      setState("idle");
      setError(
        (e instanceof Error ? e.message : "Erreur d'enregistrement") +
          " — une partie des livres a pu être ajoutée : recharge le fichier, les livres déjà présents seront ignorés.",
      );
    }
  }

  const counts = STATUSES.map((s) => ({ ...s, n: preview?.books.filter((b) => b.status === s.id).length ?? 0 })).filter((s) => s.n);
  const rated = preview?.books.filter((b) => b.rating).length ?? 0;

  return (
    <div className="rise mx-auto max-w-md space-y-6 py-4">
      <header className="space-y-3 text-center">
        <h1 className="gilt text-4xl leading-tight">Importer depuis Goodreads</h1>
        <p className="fleuron text-lg">❦</p>
      </header>

      {state === "done" ? (
        <section className="panel space-y-4 p-5 text-center" role="status">
          <p className="flex items-center justify-center gap-2 text-lg text-parchment">
            <Check size={20} className="text-brass" /> {added} livre{added > 1 ? "s" : ""} ajouté{added > 1 ? "s" : ""}
          </p>
          <p className="text-sm text-parchment-dim">
            Les couvertures et les résumés se complètent petit à petit, à chaque ouverture de l&apos;app.
          </p>
          <div className="flex flex-col items-center gap-3">
            <Link href="/" className="btn-brass px-6 py-2.5">Voir ma bibliothèque</Link>
            <Link href="/bilan" className="text-brass underline-offset-4 hover:underline">Mon année de lecture</Link>
          </div>
        </section>
      ) : (
        <>
          <ol className="panel list-decimal space-y-2 p-5 pl-9 text-sm text-parchment-dim">
            <li>
              Sur goodreads.com, ouvre <strong className="text-parchment">My Books</strong>, puis{" "}
              <strong className="text-parchment">Import and export</strong> (colonne de gauche, rubrique Tools).
            </li>
            <li>
              Clique sur <strong className="text-parchment">Export Library</strong> et télécharge le fichier CSV quand il est prêt.
            </li>
            <li>Choisis ce fichier ci-dessous. Rien n&apos;est ajouté avant ta confirmation.</li>
          </ol>

          <label className="btn-ghost flex cursor-pointer items-center justify-center gap-2 px-4 py-3">
            <FileUp size={18} /> Choisir le fichier CSV
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>

          {error && (
            <p role="alert" className="text-center text-sm text-alert">
              {error}
            </p>
          )}

          {preview && (
            <section className="panel space-y-4 p-5" aria-live="polite">
              {preview.books.length ? (
                <>
                  <p className="text-center text-lg text-parchment">
                    {preview.books.length} livre{preview.books.length > 1 ? "s" : ""} à ajouter
                  </p>
                  <ul className="grid grid-cols-2 gap-2 text-sm">
                    {counts.map((s) => (
                      <li key={s.id} className="flex justify-between rounded-lg bg-black/25 px-3 py-1.5">
                        <span className="text-parchment-dim">{s.label}</span>
                        <span className="text-brass-light">{s.n}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-center text-parchment">Aucun nouveau livre dans ce fichier.</p>
              )}
              <p className="text-center text-sm text-parchment-mute">
                {rated > 0 && `${rated} avec ta note. `}
                {preview.duplicates > 0 && `${preview.duplicates} déjà dans ta bibliothèque ou en double, ignoré${preview.duplicates > 1 ? "s" : ""}. `}
                {preview.doubts > 0 && `${preview.doubts} au titre proche d'un livre déjà là : importé${preview.doubts > 1 ? "s" : ""}, à vérifier ensuite dans Profil › Doublons. `}
                {preview.skipped > 0 && `${preview.skipped} ligne${preview.skipped > 1 ? "s" : ""} sans titre ignorée${preview.skipped > 1 ? "s" : ""}.`}
              </p>
              {preview.books.length > 0 && (
                <button onClick={save} disabled={state === "saving"} className="btn-brass flex w-full items-center justify-center gap-2 py-3 disabled:opacity-70">
                  {state === "saving" ? (
                    <>
                      <Loader2 size={18} className="animate-spin" /> Ajout en cours…
                    </>
                  ) : (
                    `Ajouter ${preview.books.length} livre${preview.books.length > 1 ? "s" : ""}`
                  )}
                </button>
              )}
            </section>
          )}

          <p className="text-center text-xs text-parchment-mute">
            Le fichier est lu dans ton navigateur : seuls les livres retenus sont enregistrés dans ta bibliothèque.
          </p>
        </>
      )}
    </div>
  );
}
