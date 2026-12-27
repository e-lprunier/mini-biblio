import { isCloud, supabase } from "./supabase";

/** Événement émis quand notre API refuse un appel (session expirée, trop de requêtes) ;
    `LibraryProvider` l'affiche comme message d'erreur. */
export const API_REFUSED = "mini-biblio:api-refused";

const REFUSAL_MESSAGES: Record<number, string> = {
  401: "Session expirée : reconnectez-vous pour rechercher des livres.",
  429: "Trop de recherches d'un coup : réessayez dans un instant.",
};

/** `fetch` vers nos propres routes API, avec le jeton de session Supabase quand l'app est en mode cloud. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (isCloud) {
    const { data } = await supabase().auth.getSession();
    const token = data.session?.access_token;
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(input, { ...init, headers });
  const refusal = REFUSAL_MESSAGES[res.status];
  if (refusal && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(API_REFUSED, { detail: refusal }));
  return res;
}

/** L'API a refusé l'appel : ce n'est pas « livre introuvable », il ne faut ni l'afficher ainsi ni le mémoriser. */
export class ApiRefused extends Error {
  constructor(public status: number) {
    super(REFUSAL_MESSAGES[status] ?? `Refus de l'API (${status})`);
  }
}

export const isRefusal = (res: Response) => res.status in REFUSAL_MESSAGES;
