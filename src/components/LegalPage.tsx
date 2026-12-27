import Link from "next/link";

/** Mise en page commune des pages légales (confidentialité, conditions). */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-2xl space-y-5 pb-10 leading-relaxed text-parchment-dim [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-xl [&_h2]:text-brass-light [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-parchment">
      <header className="space-y-1">
        <h1 className="gilt text-3xl">{title}</h1>
        <p className="text-sm italic text-parchment-mute">Dernière mise à jour : {updated}</p>
      </header>
      {children}
      <p className="pt-6 text-sm">
        <Link href="/" className="text-brass-light underline underline-offset-4">Retour à la bibliothèque</Link>
      </p>
    </article>
  );
}
