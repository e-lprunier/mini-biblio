import { redirect } from "next/navigation";

/** Ancienne adresse du fil (avant l'onglet Amis). */
export default function Page() {
  redirect("/amis");
}
