import type { Metadata } from "next";
import { Suspense } from "react";
import { Login } from "./Login";

export const metadata: Metadata = { title: "Connexion" };

export default function Page() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
