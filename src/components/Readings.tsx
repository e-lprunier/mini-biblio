"use client";

import { useState } from "react";
import { Pencil, RotateCcw } from "lucide-react";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { canRemove, journalOf, type Reading, type ReadingInput } from "@/lib/readings";
import { Stars } from "./Stars";

const today = () => new Date().toLocaleDateString("sv-SE"); // AAAA-MM-JJ, heure locale

/** « 12 mars 2023 » */
export function longDate(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
}

/** « Lu le 12 mars 2023 », « Relu le 28 décembre 2026 », ou une date estimée lors de la reprise de l'existant. */
export function readingLabel(r: Reading, reread: boolean): string {
  if (r.estimated) return `Lu à une date inconnue (ajouté le ${longDate(r.readOn)})`;
  return `${reread ? "Relu" : "Lu"} le ${longDate(r.readOn)}`;
}

/** Journal des lectures d'un livre : chaque lecture garde sa date et sa note ; « J'ai relu » en ajoute une. */
export function Readings({ book }: { book: Book }) {
  const { readings, readingsReady, addReading } = useLibrary();
  const journal = journalOf(readings, book.id);
  const [adding, setAdding] = useState(false);
  if (!readingsReady || (book.status !== "lu" && !journal.length)) return null;
  const removable = canRemove(book, readings);

  return (
    <section className="space-y-3" aria-labelledby="lectures-titre">
      <h2 id="lectures-titre" className="smallcaps text-brass">Mes lectures</h2>
      {journal.length > 0 && (
        <ul className="space-y-2">
          {journal.map((r, i) => (
            <ReadingRow key={r.id} reading={r} reread={i > 0} removable={removable} />
          ))}
        </ul>
      )}
      {book.status === "lu" &&
        (adding ? (
          <ReadingForm
            title="Ma relecture"
            initial={{ readOn: today(), rating: null, review: null }}
            submitLabel="Ajouter la relecture"
            onCancel={() => setAdding(false)}
            onSubmit={async (r) => {
              const err = await addReading(book.id, r);
              if (!err) setAdding(false);
              return err;
            }}
          />
        ) : (
          <button onClick={() => setAdding(true)} className="btn-ghost flex items-center gap-2 px-4 py-2 text-sm">
            <RotateCcw size={15} /> J&apos;ai relu
          </button>
        ))}
    </section>
  );
}

function ReadingRow({ reading, reread, removable }: { reading: Reading; reread: boolean; removable: boolean }) {
  const { updateReading, removeReading } = useLibrary();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (editing)
    return (
      <li>
        <ReadingForm
          title={reread ? "Corriger la relecture" : "Corriger la lecture"}
          initial={{ readOn: reading.readOn, rating: reading.rating, review: reading.review }}
          submitLabel="Enregistrer"
          onCancel={() => {
            setEditing(false);
            setConfirm(false);
            setError(null);
          }}
          onSubmit={async (r) => {
            const patch: Partial<ReadingInput> = { rating: r.rating, review: r.review };
            // Une date estimée non modifiée reste estimée (elle n'est pas confirmée par un simple enregistrement).
            if (r.readOn !== reading.readOn) patch.readOn = r.readOn;
            const err = await updateReading(reading, patch);
            if (!err) setEditing(false);
            return err;
          }}
          extra={
            removable ? (
              <button
                type="button"
                onClick={async () => {
                  if (!confirm) return setConfirm(true);
                  const err = await removeReading(reading);
                  if (err) setError(err);
                }}
                className={`hit ml-auto px-2 text-sm ${confirm ? "text-leather-light" : "text-parchment-mute hover:text-leather-light"}`}
              >
                {confirm ? "Confirmer la suppression" : "Supprimer"}
              </button>
            ) : (
              <span className="ml-auto self-center text-xs italic text-parchment-mute">Seule lecture : elle ne se supprime pas</span>
            )
          }
          error={error}
        />
      </li>
    );

  return (
    <li className="panel flex items-start gap-3 p-3">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-parchment-dim">
          <span className={reading.estimated ? "italic text-parchment-mute" : ""}>{readingLabel(reading, reread)}</span>
          {reading.rating !== null && (
            <>
              <span aria-hidden className="text-parchment-mute">·</span>
              <Stars value={reading.rating} size={15} />
            </>
          )}
        </p>
        {reading.review && <p className="mt-1 whitespace-pre-line text-sm italic text-parchment-mute">{reading.review}</p>}
      </div>
      <button
        onClick={() => setEditing(true)}
        aria-label={`Corriger : ${readingLabel(reading, reread)}`}
        className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center text-parchment-mute hover:text-brass-light"
      >
        <Pencil size={15} />
      </button>
    </li>
  );
}

function ReadingForm({ title, initial, submitLabel, onSubmit, onCancel, extra, error: outerError }: {
  title: string;
  initial: ReadingInput;
  submitLabel: string;
  onSubmit: (r: ReadingInput) => Promise<string | null>;
  onCancel: () => void;
  extra?: React.ReactNode;
  error?: string | null;
}) {
  const [readOn, setReadOn] = useState(initial.readOn);
  const [rating, setRating] = useState<number | null>(initial.rating);
  const [review, setReview] = useState(initial.review ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = error ?? outerError ?? null;

  return (
    <form
      className="panel space-y-3 p-4"
      aria-label={title}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!readOn) return setError("Choisis une date.");
        setSaving(true);
        setError(await onSubmit({ readOn, rating, review: review.trim() || null }));
        setSaving(false);
      }}
    >
      <p className="smallcaps text-sm text-brass">{title}</p>
      <label className="block text-sm text-parchment-mute">
        Date
        <input type="date" required value={readOn} max={today()} onChange={(e) => setReadOn(e.target.value)} className="field mt-1 !py-2" />
      </label>
      <div className="text-sm text-parchment-mute">
        <span>Note</span>
        <div className="mt-1">
          <Stars value={rating} onChange={setRating} size={30} />
        </div>
      </div>
      <label className="block text-sm text-parchment-mute">
        Avis (facultatif)
        <textarea
          value={review}
          maxLength={5000}
          rows={2}
          onChange={(e) => setReview(e.target.value)}
          placeholder="Ce qui a changé cette fois"
          className="field mt-1 !py-2"
        />
      </label>
      {shown && (
        <p role="alert" className="text-sm text-leather-light">
          {shown}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button disabled={saving} className="btn-brass px-4 py-2 disabled:opacity-60">
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="hit px-2 text-parchment-mute">
          Annuler
        </button>
        {extra}
      </div>
    </form>
  );
}
