import { supabase } from "./supabase";
import type { RecSource } from "./types";

/* Journal des réactions aux recommandations (table rec_events, migration 0013) : ce qui a été affiché, ouvert,
   ajouté, écarté, et combien de temps une carte est restée à l'écran. Il ne sert qu'au lecteur lui-même
   (lassitude, mesures), ne part chez aucun tiers, et ne bloque jamais l'écran : les lignes partent par paquets,
   une erreur est ignorée (au pire, une mesure manque). */

export type RecEventKind = "affichee" | "ouverte" | "wishlist" | "ecartee" | "duree";
export interface RecLogEntry {
  rec_key: string;
  source: RecSource;
  event: RecEventKind;
  position?: number;
  duration_ms?: number;
}

const queue: RecLogEntry[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const batch = queue.splice(0, 200);
  if (!batch.length) return;
  supabase()
    .from("rec_events")
    .insert(batch)
    .then(
      () => undefined,
      () => undefined,
    );
}

export function logRec(entry: RecLogEntry) {
  queue.push({ ...entry, rec_key: entry.rec_key.slice(0, 300) });
  if (queue.length >= 50) return flush();
  timer ??= setTimeout(flush, 4000);
  if (!listening && typeof window !== "undefined") {
    listening = true;
    // L'onglet passe en arrière-plan ou se ferme : on envoie ce qui attend.
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  }
}
