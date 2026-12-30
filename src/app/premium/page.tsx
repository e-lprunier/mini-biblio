import type { Metadata } from "next";
import { Suspense } from "react";
import { Premium } from "./Premium";

export const metadata: Metadata = { title: "Premium" };

export default function Page() {
  return (
    <Suspense>
      <Premium />
    </Suspense>
  );
}
