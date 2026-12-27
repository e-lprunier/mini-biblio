import type { Metadata } from "next";
import { Suspense } from "react";
import { AddBook } from "./AddBook";

export const metadata: Metadata = { title: "Ajouter un livre" };

export default function Page() {
  return (
    <Suspense>
      <AddBook />
    </Suspense>
  );
}
