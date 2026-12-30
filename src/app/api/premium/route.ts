import { NextResponse, type NextRequest } from "next/server";
import { guardUser } from "@/lib/apiGuard";
import { isCloud } from "@/lib/supabase";
import { paymentsEnabled, photoQuotaStatus, premiumBackendReady, premiumStatus } from "@/lib/premiumServer";
import type { PremiumState } from "@/lib/premium";

/* GET /api/premium : l'état Premium du lecteur connecté et son compteur de photos. */
export async function GET(req: NextRequest) {
  const g = await guardUser(req, { name: "premium", limit: 30, windowMs: 60_000 });
  if ("denied" in g) return g.denied;
  const off: PremiumState = { premium: false, status: "active", periodEnd: null, source: "manual", hasStripe: false, photos: null, paymentsEnabled: paymentsEnabled() };
  if (!isCloud || !g.userId || !premiumBackendReady()) return NextResponse.json(off);
  try {
    const [s, photos] = await Promise.all([premiumStatus(g.userId), photoQuotaStatus(g.userId)]);
    const state: PremiumState = { ...off, premium: s.premium, status: s.status, periodEnd: s.periodEnd, source: s.source, hasStripe: s.hasStripe, photos };
    return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "L'état Premium est indisponible. Réessaie dans un instant." }, { status: 503 });
  }
}
