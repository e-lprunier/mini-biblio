import type { Metadata } from "next";
import { Suspense } from "react";
import { AddBook } from "./AddBook";
import { isCloud } from "@/lib/supabase";

export const metadata: Metadata = { title: "Ajouter un livre" };

export default function Page() {
  // Sans clé Claude côté serveur, l'ajout par photo ne peut pas marcher : l'onglet s'affiche « À venir ».
  // En ligne, il faut aussi la clé serveur Supabase, qui tient le compteur de photos (3 offertes, 100/mois en Premium).
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  const photoReady = Boolean(process.env.ANTHROPIC_API_KEY) && (!isCloud || Boolean(serviceKey));
  return (
    <Suspense>
      <AddBook photoReady={photoReady} />
    </Suspense>
  );
}
