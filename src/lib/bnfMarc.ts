/** Notices complètes de la BnF (SRU, format UNIMARC) : on y lit la série et le numéro du tome,
 *  absents du format Dublin Core. Module pur (sans réseau), utilisé par sources.ts et testé seul. */
import type { SagaHit } from "./types";
import { cleanIsbn, volumeNumbers } from "./normalize";

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").trim();

/** Valeurs d'une sous-zone (« 461 $v ») dans une notice. */
const marc = (rec: string, tag: string, code: string) =>
  [...rec.matchAll(new RegExp(`<mxc:datafield tag="${tag}"[^>]*>([\\s\\S]*?)</mxc:datafield>`, "g"))].flatMap((f) =>
    [...f[1].matchAll(new RegExp(`<mxc:subfield code="${code}">([^<]*)</mxc:subfield>`, "g"))].map((m) => decode(m[1])),
  );

const num = (v?: string) => {
  const n = v ? Number(v.replace(/[^\d.]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 && n < 1000 ? n : null;
};

/** Notice UNIMARC → livre, avec la série (zone 461, sinon 225 numérotée) et le numéro du tome.
 *  Une collection (« Folio », 225 sans lien 461) garde son nom : elle ne correspondra simplement à aucune saga. */
export function fromBnfMarc(rec: string): SagaHit | null {
  let title = marc(rec, "200", "a")[0]?.replace(/\s+/g, " ").trim();
  if (!title) return null;
  // Numéro de partie (200 $h, « 02 ») : « Naruto » devient « Naruto - Tome 2 », sinon on le confondrait avec le tome 1.
  const part = num(marc(rec, "200", "h")[0]);
  if (part != null && !volumeNumbers(title).length) title = `${title} - Tome ${part}`;
  const last = marc(rec, "700", "a")[0];
  const first = marc(rec, "700", "b")[0];
  const author = last ? (first ? `${first} ${last}` : last) : (marc(rec, "200", "f")[0] ?? "");
  const year = [...marc(rec, "214", "d"), ...marc(rec, "210", "d")].join(" ").match(/\d{4}/)?.[0];
  const pages = marc(rec, "215", "a")[0]?.match(/(\d+)\s*p\./)?.[1];
  const isbn = marc(rec, "010", "a").map((i) => cleanIsbn(i)).find(Boolean) ?? null;
  let seriesName = marc(rec, "461", "t")[0] ?? null;
  let volume = num(marc(rec, "461", "v")[0]) ?? num(marc(rec, "200", "h")[0]);
  if (!seriesName && marc(rec, "225", "v")[0]) {
    seriesName = marc(rec, "225", "a")[0] ?? null;
    volume = num(marc(rec, "225", "v")[0]);
  }
  return {
    isbn,
    title,
    author,
    categories: [],
    summary: marc(rec, "330", "a")[0] ?? null,
    coverUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : null,
    publisher: [...marc(rec, "214", "c"), ...marc(rec, "210", "c")][0] ?? null,
    publishedYear: year ? Number(year) : null,
    pageCount: pages ? Number(pages) : null,
    volume: seriesName ? volume : null,
    seriesName,
  };
}
