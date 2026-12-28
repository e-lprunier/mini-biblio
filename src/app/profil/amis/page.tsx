import { redirect } from "next/navigation";

/** Ancienne adresse (avant l'onglet Amis) : liens déjà partagés ou en favori. */
export default function Page() {
  redirect("/amis?vue=amis");
}
