"use client";

import { useEffect, useState } from "react";
import { Plus, Quote as QuoteIcon, Trash2 } from "lucide-react";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { deleteQuote, listQuotes, saveQuote, type Quote } from "@/lib/notes";

/** Citations et notes de lecture d'un livre : privées, jamais partagées. */
export function Quotes({ book }: { book: Book }) {
  const { reportError, notify, dismissToast } = useLibrary();
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [page, setPage] = useState(book.status === "en_cours" && book.currentPage ? String(book.currentPage) : "");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    listQuotes(book.id)
      .then((q) => alive && setQuotes(q))
      .catch(() => alive && setQuotes([]));
    return () => {
      alive = false;
    };
  }, [book.id]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const p = page.trim() ? Math.round(Number(page)) : null;
    setSaving(true);
    try {
      const q = await saveQuote({ bookId: book.id, text: text.trim().slice(0, 2000), page: p != null && p >= 0 && p <= 100000 ? p : null, note: note.trim().slice(0, 2000) || null });
      setQuotes((xs) => [...(xs ?? []), q]);
      setText("");
      setNote("");
      setOpen(false);
    } catch (err) {
      reportError(err instanceof Error ? err.message : "Citation non enregistrée. Réessaie.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(q: Quote) {
    setQuotes((xs) => (xs ?? []).filter((x) => x.id !== q.id));
    try {
      await deleteQuote(q.id);
      notify("Citation supprimée", async () => {
        dismissToast();
        try {
          const back = await saveQuote(q);
          setQuotes((xs) => [...(xs ?? []), back].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)));
        } catch {
          reportError("Impossible de remettre la citation.");
        }
      });
    } catch {
      setQuotes((xs) => [...(xs ?? []), q].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)));
      reportError("Suppression impossible pour l'instant. Réessaie.");
    }
  }

  return (
    <section className="space-y-3" aria-labelledby="citations-titre">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="citations-titre" className="smallcaps text-brass">Citations et notes</h2>
        <span className="text-xs italic text-parchment-mute">Visibles de toi seul</span>
      </div>

      {quotes === null ? (
        <div className="skeleton h-16 rounded" aria-hidden />
      ) : (
        quotes.length > 0 && (
          <ul className="space-y-3">
            {quotes.map((q) => (
              <li key={q.id} className="panel group relative p-4 pr-11">
                <blockquote className="font-display text-lg italic leading-snug text-parchment">
                  <QuoteIcon size={14} className="mr-1.5 inline -translate-y-1 text-brass/70" aria-hidden />
                  {q.text}
                </blockquote>
                {q.page != null && <p className="mt-1 text-sm text-brass-light">p. {q.page}</p>}
                {q.note && <p className="mt-2 whitespace-pre-line text-sm text-parchment-dim">{q.note}</p>}
                <button
                  onClick={() => remove(q)}
                  aria-label="Supprimer cette citation"
                  className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-parchment-mute hover:text-leather-light"
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {open ? (
        <form onSubmit={add} className="panel space-y-3 p-4">
          <label className="block text-sm text-parchment-mute">
            Le passage
            <textarea
              autoFocus
              required
              maxLength={2000}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="« Longtemps, je me suis couché de bonne heure. »"
              className="field mt-1 font-display text-lg italic"
            />
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="text-sm text-parchment-mute">
              Page
              <input type="number" inputMode="numeric" min={0} value={page} onChange={(e) => setPage(e.target.value)} className="field mt-1 !w-24 !py-2" />
            </label>
            <label className="min-w-[12rem] flex-1 text-sm text-parchment-mute">
              Ma note (facultatif)
              <input maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Pourquoi ce passage m'a marqué" className="field mt-1 !py-2" />
            </label>
          </div>
          <div className="flex gap-3">
            <button disabled={saving || !text.trim()} className="btn-brass px-4 py-2 disabled:opacity-60">
              {saving ? "Enregistrement…" : "Garder ce passage"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="hit px-2 text-parchment-mute">
              Annuler
            </button>
          </div>
        </form>
      ) : (
        <button onClick={() => setOpen(true)} className="btn-ghost flex items-center gap-2 px-4 py-2 text-sm">
          <Plus size={16} /> {quotes?.length ? "Ajouter une citation" : "Noter une citation ou une pensée"}
        </button>
      )}
    </section>
  );
}
