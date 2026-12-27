"use client";

import Link from "next/link";
import { HandHeart } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { loanAge, setReturned, useLoans, LOAN_REMINDER_DAYS } from "@/lib/notes";
import { BookCover } from "./BookCover";

/** Livres prêtés en ce moment ; ceux partis depuis plus d'un mois sont signalés, sans insister. */
export function LoansList() {
  const { mode, session, books, reportError, notify, dismissToast } = useLibrary();
  const loans = useLoans(mode === "cloud" ? (session?.user.id ?? null) : "local");
  const open = (loans ?? [])
    .filter((l) => !l.returnedOn)
    .map((l) => ({ loan: l, book: books.find((b) => b.id === l.bookId), age: loanAge(l.lentOn) }))
    .filter((x) => x.book)
    .sort((a, b) => b.age.days - a.age.days);
  if (open.length === 0) return null;
  const long = open.filter((x) => x.age.days >= LOAN_REMINDER_DAYS).length;

  return (
    <section aria-labelledby="prets-titre">
      <h2 id="prets-titre" className="smallcaps mb-1 flex items-center gap-2 text-brass">
        <HandHeart size={16} /> Prêtés
      </h2>
      {long > 0 && (
        <p className="mb-3 text-sm text-parchment-dim">
          {long > 1 ? `${long} livres sont partis` : "Un livre est parti"} depuis plus d&apos;un mois : peut-être le moment d&apos;en reparler.
        </p>
      )}
      <ul className="panel divide-y divide-brass/10">
        {open.map(({ loan, book, age }) => (
          <li key={loan.id} className="flex items-center gap-3 p-3">
            <Link href={`/livre/${book!.id}`} className="flex min-w-0 flex-1 items-center gap-3">
              <BookCover book={book!} className="w-10 shrink-0" />
              <span className="min-w-0">
                <span className="block leading-tight text-parchment line-clamp-1">{book!.title}</span>
                <span className="block text-sm text-parchment-mute">
                  chez <strong className="font-semibold text-parchment-dim">{loan.borrower}</strong>{" "}
                  <span className={age.days >= LOAN_REMINDER_DAYS ? "text-brass-light" : ""}>{age.label}</span>
                </span>
              </span>
            </Link>
            <button
              onClick={async () => {
                try {
                  await setReturned(loan);
                  notify(`« ${book!.title} » est de retour`, () => {
                    dismissToast();
                    setReturned(loan, null).catch(() => reportError("Impossible d'annuler le retour."));
                  });
                } catch {
                  reportError("Retour non enregistré. Réessaie.");
                }
              }}
              className="btn-ghost shrink-0 px-3 py-1.5 text-sm"
            >
              Rendu
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
