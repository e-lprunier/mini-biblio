"use client";

import { useState } from "react";
import { HandHeart, Undo2 } from "lucide-react";
import type { Book } from "@/lib/types";
import { useLibrary } from "@/lib/library";
import { lend, loanAge, setReturned, useLoans, LOAN_REMINDER_DAYS } from "@/lib/notes";

const fmtDate = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric" });

/** Prêt d'un livre : à qui, depuis quand, et « rendu ». Privé. */
export function LoanBox({ book }: { book: Book }) {
  const { mode, session, reportError, notify, dismissToast } = useLibrary();
  const loans = useLoans(mode === "cloud" ? (session?.user.id ?? null) : "local");
  const mine = (loans ?? []).filter((l) => l.bookId === book.id);
  const current = mine.find((l) => !l.returnedOn);
  const past = [...new Set(mine.filter((l) => l.returnedOn).map((l) => l.borrower))];
  const [open, setOpen] = useState(false);
  const [who, setWho] = useState("");
  const [on, setOn] = useState(() => new Date().toLocaleDateString("sv-SE"));
  const [busy, setBusy] = useState(false);

  if (loans === null) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!who.trim()) return;
    setBusy(true);
    try {
      await lend(book.id, who, on);
      setOpen(false);
      setWho("");
    } catch (err) {
      reportError(err instanceof Error ? err.message : "Prêt non enregistré. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  async function giveBack() {
    if (!current) return;
    try {
      await setReturned(current);
      notify(`« ${book.title} » est de retour`, () => {
        dismissToast();
        setReturned(current, null).catch(() => reportError("Impossible d'annuler le retour."));
      });
    } catch {
      reportError("Retour non enregistré. Réessaie.");
    }
  }

  if (current) {
    const age = loanAge(current.lentOn);
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-black/20 p-3 ring-1 ring-brass/25">
        <HandHeart size={18} className="shrink-0 text-brass" aria-hidden />
        <p className="min-w-0 flex-1 text-parchment-dim">
          Prêté à <strong className="text-parchment">{current.borrower}</strong> le {fmtDate(current.lentOn)}
          <span className={age.days >= LOAN_REMINDER_DAYS ? " text-brass-light" : " text-parchment-mute"}> · {age.label}</span>
        </p>
        <button onClick={giveBack} className="btn-ghost flex items-center gap-1.5 px-3 py-1.5 text-sm">
          <Undo2 size={15} /> Rendu
        </button>
      </div>
    );
  }

  return open ? (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 rounded-lg bg-black/20 p-3 ring-1 ring-brass/25">
      <label className="min-w-[10rem] flex-1 text-sm text-parchment-mute">
        Prêté à
        <input autoFocus required maxLength={80} value={who} onChange={(e) => setWho(e.target.value)} placeholder="Julie" className="field mt-1 !py-2" />
      </label>
      <label className="text-sm text-parchment-mute">
        Le
        <input type="date" required value={on} max={new Date().toLocaleDateString("sv-SE")} onChange={(e) => setOn(e.target.value)} className="field mt-1 !py-2" />
      </label>
      <button disabled={busy || !who.trim()} className="btn-brass px-4 py-2 disabled:opacity-60">Prêter</button>
      <button type="button" onClick={() => setOpen(false)} className="hit px-1 py-2 text-parchment-mute">Annuler</button>
    </form>
  ) : (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <button onClick={() => setOpen(true)} className="hit flex items-center gap-2 text-brass hover:text-brass-light">
        <HandHeart size={17} /> Je l&apos;ai prêté
      </button>
      {past.length > 0 && <span className="text-xs text-parchment-mute">Déjà prêté à {past.join(", ")}</span>}
    </div>
  );
}
