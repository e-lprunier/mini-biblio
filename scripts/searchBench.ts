/* Banc d'essai de la recherche : 30 recherches de référence (tests/recherches.json), contre les vraies sources.
   Lancer : npm run test:recherche            (version actuelle de src/lib/sources.ts)
            npm run test:recherche -- <dossier> (une autre version, ex. celle de main, pour mesurer l'avant/après)
   Réussite : le livre attendu est dans les 3 premiers résultats. Les recherches partent une par une, à 1,5 s d'écart,
   pour rester sous les limites des catalogues. Sans clé GOOGLE_BOOKS_API_KEY, Google Books est interrogé sans clé
   (quota réduit, assez pour 30 recherches). */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createJiti } from "jiti";
import { sameAuthor, titleKey } from "../src/lib/normalize";
import type { BookCandidate } from "../src/lib/types";

type Case = { q: string; titre: string; auteur: string; type: string };

const root = resolve(import.meta.dirname, "..");
const { recherches } = JSON.parse(readFileSync(join(root, "tests", "recherches.json"), "utf8")) as { recherches: Case[] };
const dir = process.argv[2] ? resolve(process.argv[2]) : join(root, "src", "lib");
process.env.GOOGLE_BOOKS_KEYLESS = "1";
// Hors de Next.js, « server-only » (garde-fou des modules serveur) est remplacé par sa version vide, comme côté serveur.
const jiti = createJiti(import.meta.url, { alias: { "server-only": join(root, "node_modules", "server-only", "empty.js") } });
const { search } = (await jiti.import(pathToFileURL(join(dir, "sources.ts")).href)) as { search: (q: string, max?: number) => Promise<BookCandidate[]> };

const found = (c: Case, r: BookCandidate) => ` ${titleKey(r.title)} `.includes(` ${c.titre} `) && c.auteur.split("|").some((a) => sameAuthor(r.author, a));

let top1 = 0;
let top3 = 0;
const misses: string[] = [];
for (const c of recherches) {
  const results = await search(c.q, 10);
  const rank = results.findIndex((r) => found(c, r));
  if (rank === 0) top1++;
  if (rank >= 0 && rank < 3) top3++;
  else misses.push(`  ✗ « ${c.q} » (${c.type}) → ${results.slice(0, 3).map((r) => `${r.title} / ${r.author}`).join(" | ") || "aucun résultat"}`);
  console.log(`${rank >= 0 && rank < 3 ? "✓" : "✗"} ${String(rank + 1 || "-").padStart(2)}  ${c.q}`);
  await new Promise((ok) => setTimeout(ok, 1500));
}
console.log(`\nRéussite (dans les 3 premiers) : ${top3}/${recherches.length} = ${Math.round((100 * top3) / recherches.length)} %`);
console.log(`En premier : ${top1}/${recherches.length} = ${Math.round((100 * top1) / recherches.length)} %`);
if (misses.length) console.log(`\nManqués :\n${misses.join("\n")}`);
