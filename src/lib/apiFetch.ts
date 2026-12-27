import { isCloud, supabase } from "./supabase";

/** `fetch` vers nos propres routes API, avec le jeton de session Supabase quand l'app est en mode cloud. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (isCloud) {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(input, { ...init, headers });
}
