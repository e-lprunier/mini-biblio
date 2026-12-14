import { Suspense } from "react";
import { AddBook } from "./AddBook";

export default function Page() {
  return (
    <Suspense>
      <AddBook />
    </Suspense>
  );
}
