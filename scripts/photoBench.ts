/* Banc d'essai de l'ajout par photo : quel modèle, quelle taille d'image ?
   Lancer : npm run test:photos -- <dossier>               (à blanc : liste les photos et estime le coût, sans appel payant)
            npm run test:photos -- <dossier> --oui-payant  (appelle Claude : facturé sur le compte Anthropic utilisé)

   <dossier> (hors du dépôt : ce sont tes photos) contient les photos et un fichier attendu.json :
     [{ "fichier": "dune.jpg", "titre": "Dune", "auteur": "Frank Herbert", "type": "roman" }, …]
   type : roman, bd, manga, dos (photo du dos), ou ce que tu veux ; « isbn » facultatif.
   Identifiants Claude : ANTHROPIC_API_KEY, ou une session `ant auth login`.

   Pour chaque modèle (Haiku 5.5, Sonnet 5.5, Opus 5.5) et chaque taille (1280, 1024, 768 px au plus long côté),
   chaque photo est réduite comme dans l'app (JPEG qualité 82) puis lue avec les MÊMES réglages que /api/couverture.
   Bonne identification : le titre lu correspond au titre attendu (même titre et même tome), ou l'ISBN lu est l'attendu.
   Résultat : taux de réussite, tokens moyens, coût moyen par photo et coût de 100 photos, d'après les tarifs de
   src/lib/photoModels.ts. Le modèle à garder : le moins cher qui réussit au moins autant de photos qu'Opus. */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { readCover } from "../src/lib/coverReader";
import { PHOTO_MODELS, photoCost, type PhotoModel } from "../src/lib/photoModels";
import { cleanIsbn, sameAuthor, similarTitles, titleKey, sameVolumes } from "../src/lib/normalize";

type Case = { fichier: string; titre: string; auteur?: string; type?: string; isbn?: string };

const SIZES = [1280, 1024, 768];
const MODELS = Object.keys(PHOTO_MODELS) as PhotoModel[];

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith("--"));
const paid = args.includes("--oui-payant");
if (!dir) {
  console.error("Usage : npm run test:photos -- <dossier> [--oui-payant]");
  process.exit(1);
}
const cases = JSON.parse(readFileSync(join(resolve(dir), "attendu.json"), "utf8")) as Case[];

async function shrink(file: string, max: number) {
  const out = await sharp(file).rotate().resize({ width: max, height: max, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer({ resolveWithObject: true });
  return { base64: out.data.toString("base64"), width: out.info.width, height: out.info.height };
}

/** Tokens d'image estimés (page « Vision » de la documentation Claude) : ⌈largeur/28⌉ × ⌈hauteur/28⌉. */
const imageTokens = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);

function correct(c: Case, read: { title: string; author: string; isbn: string } | null) {
  if (!read) return false;
  const want = cleanIsbn(c.isbn ?? "");
  if (want && cleanIsbn(read.isbn) === want) return true;
  const titleOk = titleKey(read.title) === titleKey(c.titre) || similarTitles(read.title, c.titre);
  return titleOk && sameVolumes(read.title, c.titre) && (!c.auteur || !read.author || sameAuthor(read.author, c.auteur));
}

const pct = (n: number, d: number) => `${Math.round((100 * n) / d)} %`;
const usd = (x: number) => `${x.toFixed(x < 0.01 ? 5 : 4)} $`;

async function main() {
  console.log(`${cases.length} photos, types : ${[...new Set(cases.map((c) => c.type ?? "?"))].join(", ")}`);
  // Estimation avant tout appel : tokens d'image + ~500 tokens de consignes, ~300 tokens de réponse au plus.
  let estimate = 0;
  for (const size of SIZES)
    for (const c of cases) {
      const img = await shrink(join(resolve(dir!), c.fichier), size);
      for (const m of MODELS) estimate += photoCost(m, { input_tokens: imageTokens(img.width, img.height) + 500, output_tokens: 300 });
    }
  console.log(`${cases.length * SIZES.length * MODELS.length} appels prévus, coût estimé au plus : ${usd(estimate)}`);
  if (!paid) {
    console.log("À blanc : rien n'a été envoyé. Relance avec --oui-payant pour lancer le banc d'essai (facturé).");
    return;
  }

  const client = new Anthropic({ maxRetries: 2, timeout: 60_000 });
  const rows: { model: PhotoModel; size: number; ok: number; input: number; output: number; cost: number; misses: string[] }[] = [];
  for (const model of MODELS)
    for (const size of SIZES) {
      const r = { model, size, ok: 0, input: 0, output: 0, cost: 0, misses: [] as string[] };
      for (const c of cases) {
        const img = await shrink(join(resolve(dir!), c.fichier), size);
        try {
          const { read, usage } = await readCover(client, model, img.base64);
          r.input += usage.input_tokens;
          r.output += usage.output_tokens;
          r.cost += photoCost(model, usage);
          if (correct(c, read)) r.ok += 1;
          else r.misses.push(`${c.fichier} → « ${read?.title ?? "(rien)"} »`);
        } catch (e) {
          r.misses.push(`${c.fichier} → erreur ${e instanceof Anthropic.APIError ? e.status : "réseau"}`);
        }
      }
      rows.push(r);
      const n = cases.length;
      console.log(
        `${model.padEnd(18)} ${String(size).padStart(4)} px  ${r.ok}/${n} (${pct(r.ok, n)})  ` +
          `entrée ${Math.round(r.input / n)} · sortie ${Math.round(r.output / n)} tokens  ` +
          `${usd(r.cost / n)} / photo  ${usd((100 * r.cost) / n)} / 100 photos`,
      );
      for (const m of r.misses) console.log(`    raté : ${m}`);
    }

  const opusBest = Math.max(...rows.filter((r) => r.model === "claude-opus-5-5").map((r) => r.ok));
  const keep = rows.filter((r) => r.ok >= opusBest).sort((a, b) => a.cost - b.cost)[0];
  console.log(`\nÀ garder : ${keep.model} à ${keep.size} px (${keep.ok}/${cases.length}, Opus au mieux ${opusBest}/${cases.length}), ${usd((100 * keep.cost) / cases.length)} les 100 photos.`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
