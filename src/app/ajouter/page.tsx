import type { Metadata } from "next";
import { Suspense } from "react";
import { AddBook } from "./AddBook";

export const metadata: Metadata = { title: "Ajouter un livre" };

export default function Page() {
  // Sans clé Claude côté serveur, l'ajout par photo ne peut pas marcher : l'onglet s'affiche « À venir ».
  const photoReady = Boolean(process.env.ANTHROPIC_API_KEY);
  return (
    <Suspense>
      <AddBook photoReady={photoReady} />
    </Suspense>
  );
}
