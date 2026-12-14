import { Suspense } from "react";
import { PublicProfile } from "./PublicProfile";

export default function Page() {
  return (
    <Suspense>
      <PublicProfile />
    </Suspense>
  );
}
