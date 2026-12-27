import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** GET /api/version : l'identifiant du déploiement en ligne, jamais mis en cache.
    L'app installée sur l'écran d'accueil le compare au sien en revenant au premier plan (AppShell),
    et se recharge si une nouvelle version a été déployée entre-temps. */
export function GET() {
  return NextResponse.json(
    { version: process.env.NEXT_PUBLIC_APP_VERSION ?? "dev" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
