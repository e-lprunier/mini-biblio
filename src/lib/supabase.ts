import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
// L'intégration Vercel ↔ Supabase fournit l'une ou l'autre selon la version.
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Sans variables Supabase, l'app tourne en « mode local » (navigateur uniquement). */
export const isCloud = Boolean(url && key);

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!isCloud) throw new Error("Supabase n'est pas configuré");
  client ??= createClient(url!, key!, { auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true } });
  return client;
}

/** Client côté serveur agissant au nom de l'utilisateur (le jeton est vérifié par Supabase, RLS appliquée). */
export function supabaseAs(accessToken: string): SupabaseClient {
  return createClient(url!, key!, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
