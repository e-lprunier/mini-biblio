import type { Metadata } from "next";

/** Titre de l'onglet : la page elle-même est un composant client, qui ne peut pas exporter de metadata. */
export const metadata: Metadata = { title: "Nouveau mot de passe" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
