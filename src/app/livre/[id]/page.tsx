import { Suspense } from "react";
import { BookDetail } from "./BookDetail";

export default function Page() {
  return (
    <Suspense>
      <BookDetail />
    </Suspense>
  );
}
