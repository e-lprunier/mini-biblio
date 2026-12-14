import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Sans variables Supabase, l'app tourne en « mode local » (navigateur uniquement). */
export const isCloud = Boolean(url && key);

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!isCloud) throw new Error("Supabase n'est pas configuré");
  client ??= createClient(url!, key!);
  return client;
}
