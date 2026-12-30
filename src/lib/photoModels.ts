/* Les modèles Claude possibles pour lire une photo de couverture, et leurs réglages.
   Utilisé par /api/couverture et par le banc d'essai scripts/photoBench.ts (mêmes réglages des deux côtés).
   Tarifs : https://platform.claude.com/docs/en/about-claude/pricing (dollars par million de tokens, relevés le 30/12/2026). */

export const PHOTO_MODELS = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
} as const;
export type PhotoModel = keyof typeof PHOTO_MODELS;

/** Le modèle utilisé en production : Haiku 5.5, le moins cher (choix du propriétaire, 30/12/2026).
    Le banc d'essai (scripts/photoBench.ts) compare sa justesse à Sonnet et Opus ; COUVERTURE_MODEL permet de revenir à un autre. */
export const DEFAULT_PHOTO_MODEL: PhotoModel = "claude-haiku-5-5";

/** COUVERTURE_MODEL permet d'en essayer un autre sans redéployer le code (valeur inconnue : modèle par défaut). */
export function photoModelFrom(value: string | undefined): PhotoModel {
  return value && value in PHOTO_MODELS ? (value as PhotoModel) : DEFAULT_PHOTO_MODEL;
}

/** Les paramètres propres à chaque modèle : réflexion la plus courte possible, effort bas.
    - Opus 5.5 : la réflexion ne se coupe pas ; repli serveur en cas de refus.
    - Sonnet 5.5 : « between_tools » coupe la réflexion ; repli serveur en cas de refus.
    - Haiku 5.5 : réflexion coupée ; pas de repli serveur pour ce modèle. */
export function photoRequestOptions(model: PhotoModel) {
  if (model === "claude-haiku-5-5") return { thinking: { type: "disabled" as const } };
  if (model === "claude-sonnet-5-5")
    return { thinking: { type: "between_tools" as const }, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  return { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
}

/** Coût d'un appel en dollars, d'après les tokens facturés. */
export function photoCost(model: PhotoModel, usage: { input_tokens: number; output_tokens: number }) {
  const p = PHOTO_MODELS[model];
  return (usage.input_tokens * p.input + usage.output_tokens * p.output) / 1_000_000;
}
