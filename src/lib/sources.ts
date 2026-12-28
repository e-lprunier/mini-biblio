import "server-only";
import type { BookCandidate, SagaHit, WithLanguage } from "./types";
import { cleanIsbn, normalize } from "./normalize";
import { fromBnfMarc } from "./bnfMarc";
import { fill, queryWords, rankHits, relevance, type Hit } from "./ranking";
import { parseSeries } from "./series";

/* Recherche de métadonnées côté serveur, en combinant trois sources :
   - Google Books : la plus complète (résumés, couvertures, nouveautés), mais exige une clé d'API ;
   - BnF (catalogue SRU) : la référence pour les livres publiés en France, gratuite et sans clé ;
   - Open Library : complément (couvertures, livres étrangers). */

const UA = { "User-Agent": "mini-biblio (+https://github.com/e-lprunier/mini-biblio)" };

async function get(url: string, timeout = 6000): Promise<Response | null> {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout), next: { revalidate: 86400 } });
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

const empty = (): BookCandidate => ({
  isbn: null, title: "", author: "", categories: [], summary: null,
  coverUrl: null, publisher: null, publishedYear: null, pageCount: null,
});

/* ───────── Google Books ───────── */

interface GBVolume {
  volumeInfo?: {
    title?: string; subtitle?: string; authors?: string[]; publisher?: string;
    publishedDate?: string; description?: string; categories?: string[]; pageCount?: number; language?: string;
    industryIdentifiers?: { type: string; identifier: string }[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    /** Série (Google ne donne pas son nom, seulement un identifiant et le numéro du tome). */
    seriesInfo?: { bookDisplayNumber?: string; volumeSeries?: { seriesId?: string; orderNumber?: number }[] };
  };
}

const stripHtml = (s?: string) => (s ? s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : null);

function fromGoogle(item: GBVolume): (BookCandidate & WithLanguage) | null {
  const v = item.volumeInfo;
  if (!v?.title) return null;
  const ids = v.industryIdentifiers ?? [];
  const year = v.publishedDate ? parseInt(v.publishedDate.slice(0, 4), 10) : NaN;
  const cover = v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail;
  return {
    isbn: cleanIsbn(ids.find((i) => i.type === "ISBN_13")?.identifier) ?? cleanIsbn(ids.find((i) => i.type === "ISBN_10")?.identifier),
    title: v.subtitle && v.subtitle.length < 60 ? `${v.title} — ${v.subtitle}` : v.title,
    author: (v.authors ?? []).join(", "),
    categories: v.categories ?? [],
    summary: stripHtml(v.description),
    coverUrl: cover ? cover.replace(/^http:/, "https:").replace("&edge=curl", "") : null,
    publisher: v.publisher ?? null,
    publishedYear: Number.isFinite(year) ? year : null,
    pageCount: v.pageCount ?? null,
    language: v.language ?? null,
  };
}

export const hasGoogleKey = () => Boolean(process.env.GOOGLE_BOOKS_API_KEY);

async function googleItems(q: string, max: number, extra = ""): Promise<GBVolume[]> {
  // Sans clé (développement, banc d'essai), Google répond aussi, avec un quota plus faible.
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const r = await get(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=${max}&printType=books${extra}${key ? `&key=${key}` : ""}`);
  const data = (await r?.json().catch(() => null)) as { items?: GBVolume[] } | null;
  return data?.items ?? [];
}

export async function google(q: string, max: number, lang?: string): Promise<(BookCandidate & WithLanguage)[]> {
  const items = await googleItems(q, max, lang ? `&langRestrict=${lang}` : "");
  const out = items.map(fromGoogle).filter((b): b is BookCandidate & WithLanguage => !!b);
  return lang ? out.filter((b) => !b.language || b.language === lang) : out;
}

/* ───────── BnF (SRU, Dublin Core) ───────── */

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").trim();

const field = (rec: string, tag: string) => {
  const m = rec.match(new RegExp(`<dc:${tag}[^>]*>([^<]*)</dc:${tag}>`));
  return m ? decode(m[1]) : null;
};
const fields = (rec: string, tag: string) =>
  [...rec.matchAll(new RegExp(`<dc:${tag}[^>]*>([^<]*)</dc:${tag}>`, "g"))].map((m) => decode(m[1]));

/** « Da Empoli, Giuliano (1973-....). Auteur du texte » → « Giuliano Da Empoli » */
function bnfAuthor(c: string) {
  const name = c.replace(/\s*\(.*$/, "").replace(/\.\s*(Auteur|Traducteur|Illustrateur|Préfacier|Éditeur).*$/i, "").trim();
  const [last, first] = name.split(/,\s*/);
  return first ? `${first} ${last}` : last;
}

/** Retire un nom d'auteur collé en fin de titre (« Titre Giuliano da Empoli » → « Titre »). */
function stripTrailingAuthor(title: string, author: string) {
  const authorWords = new Set(normalize(author).split(" "));
  const words = title.trim().split(/\s+/);
  let cut = words.length;
  while (cut > 1 && authorWords.has(normalize(words[cut - 1])) ) cut--;
  // on ne coupe que si au moins deux mots du nom ont été retirés
  return words.length - cut >= 2 ? words.slice(0, cut).join(" ") : title;
}

function fromBnf(rec: string): (BookCandidate & WithLanguage) | null {
  const rawTitle = field(rec, "title");
  if (!rawTitle) return null;
  const creators = fields(rec, "creator").filter((c) => /Auteur/i.test(c));
  // « Titre (Éd. augmentée) Prénom Nom » → « Titre »
  let title = rawTitle.split(" / ")[0].replace(/\s*\[[^\]]*\]\s*/g, " ").replace(/\s*\([^)]*\)/g, " ");
  const firstAuthor = creators[0] ? bnfAuthor(creators[0]) : "";
  if (firstAuthor) title = stripTrailingAuthor(title, firstAuthor);
  title = title.replace(/\s+/g, " ").replace(/\s+:\s+/, " : ").trim();
  const isbn = fields(rec, "identifier").map((i) => (i.startsWith("ISBN") ? cleanIsbn(i) : null)).find(Boolean) ?? null;
  const pages = field(rec, "format")?.match(/\((\d+)\s*p\./)?.[1];
  const year = field(rec, "date")?.match(/\d{4}/)?.[0];
  const subjects = [...new Set(fields(rec, "subject").map((s) => s.split(" -- ")[0].split(". ")[0].trim()))].slice(0, 5);
  return {
    isbn,
    title,
    author: (creators.length ? creators : fields(rec, "creator")).slice(0, 2).map(bnfAuthor).join(", "),
    categories: subjects,
    summary: null,
    coverUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : null,
    publisher: field(rec, "publisher")?.replace(/\s*\(.*\)\s*$/, "") ?? null,
    publishedYear: year ? Number(year) : null,
    pageCount: pages ? Number(pages) : null,
    language: { fre: "fr", eng: "en" }[field(rec, "language") ?? ""] ?? null,
  };
}

async function bnf(cql: string, max: number): Promise<(BookCandidate & WithLanguage)[]> {
  const url = `https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=dublincore&maximumRecords=${max}&query=${encodeURIComponent(cql)}`;
  const r = await get(url, 8000);
  const xml = (await r?.text().catch(() => "")) ?? "";
  return xml.split("<srw:record>").slice(1).map(fromBnf).filter((b): b is BookCandidate & WithLanguage => !!b);
}

/* ───────── BnF, notices complètes (UNIMARC) : la série et le numéro du tome ───────── */

async function bnfMarc(cql: string, max: number): Promise<SagaHit[]> {
  const url = `https://catalogue.bnf.fr/api/SRU?version=1.2&operation=searchRetrieve&recordSchema=unimarcxchange&maximumRecords=${max}&query=${encodeURIComponent(cql)}`;
  // Notices complètes, lentes (8 à 16 s mesurés) : cette recherche tourne en arrière-plan, une fois par semaine et par saga.
  const r = await get(url, 20_000);
  const xml = (await r?.text().catch(() => "")) ?? "";
  return xml.split("<srw:record>").slice(1).map(fromBnfMarc).filter((b): b is SagaHit => !!b);
}

/* ───────── Open Library ───────── */

interface OLDoc {
  title?: string; author_name?: string[]; isbn?: string[]; cover_i?: number; subject?: string[];
  first_publish_year?: number; number_of_pages_median?: number; publisher?: string[];
}

function fromOL(d: OLDoc, preferIsbn?: string): BookCandidate | null {
  if (!d.title) return null;
  const isbn = preferIsbn ?? cleanIsbn(d.isbn?.find((i) => i.length === 13) ?? d.isbn?.[0]);
  return {
    isbn,
    title: d.title,
    author: (d.author_name ?? []).slice(0, 2).join(", "),
    categories: (d.subject ?? []).slice(0, 5),
    summary: null,
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : null,
    publisher: d.publisher?.[0] ?? null,
    publishedYear: d.first_publish_year ?? null,
    pageCount: d.number_of_pages_median ?? null,
  };
}

const OL_FIELDS = "title,author_name,isbn,cover_i,subject,first_publish_year,number_of_pages_median,publisher";

async function openLibrary(params: string, max: number, preferIsbn?: string): Promise<BookCandidate[]> {
  const r = await get(`https://openlibrary.org/search.json?${params}&limit=${max}&fields=${OL_FIELDS}`);
  const data = (await r?.json().catch(() => null)) as { docs?: OLDoc[] } | null;
  return (data?.docs ?? []).map((d) => fromOL(d, preferIsbn)).filter((b): b is BookCandidate => !!b);
}

/* ───────── Fusion ───────── */

const merge = (a: BookCandidate, b?: BookCandidate | null): BookCandidate => {
  const { language: _l, sources: _s, ...book } = fill(a, b); // eslint-disable-line @typescript-eslint/no-unused-vars
  return book;
};

export async function byIsbn(raw: string): Promise<BookCandidate | null> {
  const isbn = cleanIsbn(raw);
  if (!isbn) return null;
  const [g, b, o] = await Promise.all([
    google(`isbn:${isbn}`, 1),
    bnf(`bib.isbn adj "${isbn}"`, 1),
    openLibrary(`isbn=${isbn}`, 1, isbn),
  ]);
  const found = [g[0], b[0], o[0]].filter(Boolean) as BookCandidate[];
  if (!found.length) return null;
  return found.slice(1).reduce((acc, x) => merge(acc, x), { ...found[0], isbn });
}

export async function search(q: string, max = 10): Promise<BookCandidate[]> {
  const words = q.replace(/["()]/g, " ").replace(/\s+/g, " ").trim();
  if (words.length < 2) return [];
  const [g, b, o] = await Promise.all([
    google(words, max),
    bnf(`bib.anywhere all "${words}" and bib.doctype any "a"`, max),
    openLibrary(`q=${encodeURIComponent(words)}`, Math.ceil(max / 2)),
  ]);
  let hits: Hit[] = [...g, ...b, ...o];
  const more: Promise<Hit[]>[] = [];
  // Faute de frappe ou mot de trop : la BnF et Open Library ne trouvent rien quand un mot ne correspond pas.
  // On relance alors avec les mots les plus parlants (les plus longs), par exemple « fourmi werber » → « werber ».
  const qw = queryWords(words);
  if (qw.length >= 2 && !hits.some((h) => relevance(words, h) >= 3.5)) {
    const strong = [...qw].sort((x, y) => y.length - x.length).slice(0, Math.max(1, qw.length - 1)).join(" ");
    more.push(google(strong, max), openLibrary(`q=${encodeURIComponent(strong)}`, Math.ceil(max / 2)));
  }
  // Aucune édition française en tête (Google répond souvent en anglais) : on lui demande aussi les éditions françaises.
  if (!rankHits(words, hits, 3).some((h) => h.language === "fr")) more.push(google(words, max, "fr"));
  if (more.length) hits = [...hits, ...(await Promise.all(more)).flat()];
  return rankHits(words, hits, max).map(({ language: _l, sources: _s, ...c }) => ({ ...empty(), ...c })); // eslint-disable-line @typescript-eslint/no-unused-vars
}

/* ───────── Saga d'une édition ───────── */

/** Saga et numéro de tome d'une édition, d'après les catalogues : la zone série de la notice BnF (UNIMARC),
 *  sinon la série Google Books quand son titre la nomme (« Harry Potter, tome 2 » donne la série, Google le numéro). */
export async function seriesByIsbn(raw: string): Promise<{ name: string; index: number; source: string } | null> {
  const isbn = cleanIsbn(raw);
  if (!isbn) return null;
  const [marc, g] = await Promise.all([bnfMarc(`bib.isbn adj "${isbn}"`, 1), googleItems(`isbn:${isbn}`, 1)]);
  const b = marc.find((h) => h.seriesName && h.volume != null && h.volume > 0);
  if (b) return { name: b.seriesName!, index: b.volume!, source: "la BnF" };
  const si = g[0]?.volumeInfo?.seriesInfo;
  const n = Number(si?.bookDisplayNumber ?? si?.volumeSeries?.[0]?.orderNumber);
  const fromTitle = g[0]?.volumeInfo?.title ? parseSeries(`${g[0].volumeInfo.title}${g[0].volumeInfo.subtitle ? ` - ${g[0].volumeInfo.subtitle}` : ""}`) : null;
  if (fromTitle && Number.isFinite(n) && n > 0) return { name: fromTitle.name, index: n, source: "Google Books" };
  return null;
}

/* ───────── Tome suivant d'une saga ───────── */

/** Livres d'une saga cherchés par AUTEUR + NOM DE SAGA (et non par le titre du tome 1),
 *  avec le numéro de tome quand le catalogue le donne (BnF : zone série ; Google : seriesInfo),
 *  plus les livres récents du même auteur, pour proposer « Est-ce la suite ? » en dernier recours. */
export async function sagaSearch(name: string, author: string, index: number): Promise<SagaHit[]> {
  const clean = (s: string) => s.replace(/["()]/g, " ").replace(/\s+/g, " ").trim();
  const saga = clean(name);
  const surname = clean(author.split(/[,;&]| et /)[0]).split(" ").pop() ?? "";
  if (saga.length < 2 || surname.length < 2) return [];
  const byAuthor = `bib.author all "${surname}" and bib.doctype any "a"`;
  const [ba, bb, bc, g, gNew, o] = await Promise.all([
    bnfMarc(`${byAuthor} and bib.anywhere all "${saga}"`, 15),
    // L'index « titre » couvre aussi la série (zone 461) : « Naruto » + « 2 » donne bien le tome 2, pas 10 tomes au hasard.
    bnfMarc(`${byAuthor} and bib.title all "${saga}" and bib.title all "${index}"`, 6),
    bnfMarc(byAuthor, 15),
    googleItems(`inauthor:"${surname}" ${saga}`, 20),
    googleItems(`inauthor:"${surname}"`, 20, "&orderBy=newest"),
    openLibrary(`q=${encodeURIComponent(saga)}&author=${encodeURIComponent(surname)}`, 20),
  ]);

  // Google ne nomme pas la série : c'est celle d'un résultat dont le titre contient le nom de la saga.
  const key = normalize(saga);
  const gAll = [...g, ...gNew];
  const ids = new Set(
    gAll
      .filter((it) => normalize(`${it.volumeInfo?.title ?? ""} ${it.volumeInfo?.subtitle ?? ""}`).includes(key))
      .flatMap((it) => it.volumeInfo?.seriesInfo?.volumeSeries?.map((v) => v.seriesId) ?? []),
  );
  const fromG = gAll.flatMap((it): SagaHit[] => {
    const b = fromGoogle(it);
    if (!b) return [];
    const si = it.volumeInfo?.seriesInfo;
    const vs = si?.volumeSeries?.find((v) => v.seriesId && ids.has(v.seriesId));
    const n = vs ? (vs.orderNumber ?? Number(si?.bookDisplayNumber)) : NaN;
    const { language: _language, ...rest } = b; // eslint-disable-line @typescript-eslint/no-unused-vars
    return [{ ...rest, volume: Number.isFinite(n) && n > 0 ? n : null, seriesName: Number.isFinite(n) && n > 0 ? saga : null }];
  });
  const fromO = o.map((b): SagaHit => ({ ...empty(), ...b, volume: null, seriesName: null }));

  // Une seule fois chaque édition (ISBN), la notice qui porte la série en premier.
  const seen = new Set<string>();
  return [...ba, ...bb, ...fromG, ...bc, ...fromO]
    .sort((a, b) => Number(b.volume != null) - Number(a.volume != null))
    .filter((h) => {
      const k = h.isbn ?? `${normalize(h.title)}|${h.publishedYear ?? ""}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 60);
}
