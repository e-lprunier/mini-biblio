/* Lancer : npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSagas, parseSeries, pickNext, pickTome, sameAuthor, seriesKey, seriesOf, volumeFor, type Saga } from "./series";
import { fromBnfMarc } from "./bnfMarc";
import { findMatch } from "./normalize";
import type { Book } from "./types";

test("titres réels reconnus", () => {
  assert.deepEqual(parseSeries("Bleus, Blancs, Rouges Tome 1"), { name: "Bleus, Blancs, Rouges", index: 1 });
  assert.deepEqual(parseSeries("Le chat du bibliothécaire (Tome 1) - Succès mortel"), { name: "Le chat du bibliothécaire", index: 1 });
  assert.deepEqual(parseSeries("Dune - Tome 2 : Le messie de Dune"), { name: "Dune", index: 2 });
  assert.deepEqual(parseSeries("The Fellowship of the Ring (The Lord of the Rings, #1)"), { name: "The Lord of the Rings", index: 1 });
  assert.deepEqual(parseSeries("Harry Potter, tome 3 : Harry Potter et le prisonnier d'Azkaban"), { name: "Harry Potter", index: 3 });
  assert.deepEqual(parseSeries("Astérix T3"), { name: "Astérix", index: 3 });
  assert.deepEqual(parseSeries("Les Rois maudits, Tome II"), { name: "Les Rois maudits", index: 2 });
  assert.deepEqual(parseSeries("La Horde du Contrevent, volume deux"), { name: "La Horde du Contrevent", index: 2 });
});

test("pas de saga inventée", () => {
  for (const t of [
    "Une histoire du conflit politique — Élections et inégalités sociales en France, 1789-2022",
    "La désindustrialisation de la France — 1995-2015",
    "1984",
    "Dune ; Le messie de Dune",
    "Tome 1",
    "Le Comte de Monte-Cristo",
    "Les Trois Mousquetaires",
  ])
    assert.equal(parseSeries(t), null, t);
});

const book = (id: string, title: string, status: Book["status"], o: Partial<Book> = {}): Book => ({
  id, isbn: null, title, author: "Frank Herbert", categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null,
  pageCount: null, status, owned: true, rating: null, review: null, startedAt: null, finishedAt: null, currentPage: null,
  series: null, seriesIndex: null, createdAt: "", updatedAt: "", ...o,
});

test("regroupement, choix du lecteur et « pas une saga »", () => {
  const sagas = groupSagas([
    book("1", "Dune - Tome 1", "lu"),
    book("2", "Dune, tome 2 : Le messie", "wishlist"),
    book("3", "Le Messie de Dune", "lu", { series: "Dune", seriesIndex: 2 }),
    book("4", "Astérix T3", "lu", { series: "" }),
  ]);
  assert.equal(sagas.length, 1);
  assert.equal(sagas[0].tomes.length, 3);
  assert.equal(sagas[0].last, 2);
  assert.equal(sagas[0].ongoing, true);
  assert.equal(seriesOf(book("5", "Astérix T3", "lu", { series: "" })), null);
});

test("tome suivant : même saga, même numéro, même auteur", () => {
  const saga = { key: "dune", author: "Frank Herbert" };
  const results = [
    { title: "Dune - Tome 3 : Les enfants de Dune", author: "Brian Herbert" },
    { title: "Dune - Tome 2 : Le messie de Dune", author: "Frank Herbert" },
    { title: "Dune (Tome 3) - Les Enfants de Dune", author: "Herbert, Frank" },
  ];
  assert.equal(pickTome(results, saga, 3)?.author, "Brian Herbert"); // même nom de famille : accepté
  assert.equal(pickTome(results, { key: "dune", author: "Isaac Asimov" }, 3), null);
  assert.ok(sameAuthor("J.K. Rowling", "Rowling, J. K."));
});

test("sagas proposées à la saisie : sans doublon de casse ni d'accents", async () => {
  const { knownSagaNames, suggestSagas, canonicalSagaName } = await import("./series");
  const books = [
    book("a", "Les Rois maudits, Tome I", "lu"),
    book("b", "Livre", "lu", { series: "Les rois maudits", seriesIndex: 2 }),
    book("c", "Élantris", "pile", { series: "Élantris", seriesIndex: 1 }),
    book("d", "Dune - Tome 1", "lu"),
  ];
  const known = knownSagaNames(books);
  assert.deepEqual(known, ["Dune", "Élantris", "Les rois maudits"]);
  assert.deepEqual(suggestSagas(known, "ela"), ["Élantris"]);
  assert.deepEqual(suggestSagas(known, "maud"), ["Les rois maudits"]);
  assert.deepEqual(suggestSagas(known, "Dune"), []);
  assert.equal(canonicalSagaName("ELANTRIS ", known), "Élantris");
  assert.equal(canonicalSagaName("Fondation", known), "Fondation");
});

/* ───────── Tome suivant : auteur + saga, séries des catalogues ───────── */

const tome = (title: string, year: number, author = "Benjamin Dierstein") =>
  ({ book: { id: title, title, author, publishedYear: year, status: "lu" }, index: 1 }) as unknown as Saga["tomes"][number];
const hit = (title: string, year: number | null, extra: { author?: string; volume?: number | null; seriesName?: string | null } = {}) => ({
  title,
  author: extra.author ?? "Benjamin Dierstein",
  publishedYear: year,
  volume: extra.volume ?? null,
  seriesName: extra.seriesName ?? null,
});

// Notice BnF réelle du tome 2 (abrégée) : le titre ne nomme pas la saga, la zone 461 si.
const BNF_TOME_2 = `<mxc:record format="UNIMARC">
<mxc:datafield tag="010" ind1=" " ind2=" "><mxc:subfield code="a">978-2-08-047076-8</mxc:subfield><mxc:subfield code="b">br.</mxc:subfield></mxc:datafield>
<mxc:datafield tag="200" ind1="1" ind2=" "><mxc:subfield code="a">L'étendard sanglant est levé</mxc:subfield><mxc:subfield code="b">Texte imprimé</mxc:subfield><mxc:subfield code="e">roman</mxc:subfield><mxc:subfield code="f">Benjamin Dierstein</mxc:subfield></mxc:datafield>
<mxc:datafield tag="214" ind1=" " ind2="0"><mxc:subfield code="a">Paris</mxc:subfield><mxc:subfield code="c">Flammarion</mxc:subfield><mxc:subfield code="d">DL 2025</mxc:subfield></mxc:datafield>
<mxc:datafield tag="215" ind1=" " ind2=" "><mxc:subfield code="a">1 vol. (911 p.)</mxc:subfield></mxc:datafield>
<mxc:datafield tag="225" ind1="1" ind2="9"><mxc:subfield code="a">Bleus, blancs, rouges</mxc:subfield><mxc:subfield code="v">2</mxc:subfield></mxc:datafield>
<mxc:datafield tag="461" ind1=" " ind2="0"><mxc:subfield code="0">47690174</mxc:subfield><mxc:subfield code="t">Bleus, blancs, rouges</mxc:subfield><mxc:subfield code="v">2</mxc:subfield></mxc:datafield>
<mxc:datafield tag="700" ind1=" " ind2="|"><mxc:subfield code="a">Dierstein</mxc:subfield><mxc:subfield code="b">Benjamin</mxc:subfield><mxc:subfield code="f">1983-....</mxc:subfield></mxc:datafield>
</mxc:record>`;

test("notice BnF : série et numéro du tome lus dans la zone 461, une collection n'est pas une saga", () => {
  const b = fromBnfMarc(BNF_TOME_2)!;
  assert.equal(b.title, "L'étendard sanglant est levé");
  assert.equal(b.author, "Benjamin Dierstein");
  assert.equal(b.isbn, "9782080470768");
  assert.equal(b.publishedYear, 2025);
  assert.equal(b.pageCount, 911);
  assert.equal(b.publisher, "Flammarion");
  assert.deepEqual([b.seriesName, b.volume], ["Bleus, blancs, rouges", 2]);
  const folio = fromBnfMarc(BNF_TOME_2.replace(/<mxc:datafield tag="461"[\s\S]*?<\/mxc:datafield>/, "").replace("Bleus, blancs, rouges</mxc:subfield><mxc:subfield code=\"v\">2", "Folio</mxc:subfield><mxc:subfield code=\"v\">1061"))!;
  assert.equal(volumeFor(folio, seriesKey("Bleus, blancs, rouges")), null);
});

test("Dierstein : chaque tome a son propre titre, le tome 2 est trouvé par la série du catalogue", () => {
  const saga = { key: seriesKey("Bleus, blancs, rouges"), author: "Benjamin Dierstein", tomes: [tome("Bleus, blancs, rouges", 2025)] };
  const hits = [
    hit("Bleus, blancs, rouges", 2026, { volume: 1, seriesName: "Bleus, blancs, rouges" }), // réédition poche du tome 1
    hit("La cour des mirages", 2023),
    fromBnfMarc(BNF_TOME_2)!,
    hit("14 juillet", 2026, { volume: 3, seriesName: "Bleus, blancs, rouges" }),
  ];
  assert.deepEqual(pickNext(hits, saga, 2), { book: hits[2], sure: true });
  assert.equal(pickNext(hits, saga, 3)?.book.title, "14 juillet");
  // Sans aucune information de série : on demande « Est-ce la suite ? » pour le livre paru depuis,
  // jamais pour un livre plus ancien ni pour une réédition du tome 1.
  const bare = [hit("La cour des mirages", 2023), hit("Bleus, blancs, rouges", 2026), hit("L'étendard sanglant est levé", 2025)];
  assert.deepEqual(pickNext(bare, saga, 2), { book: bare[2], sure: false });
  // Écarté par le lecteur (« Non ») ou déjà dans la bibliothèque : plus proposé, et rien n'est affirmé.
  assert.equal(pickNext(bare, saga, 2, (h) => h.title.startsWith("L'étendard")), null);
  // Tome 4 qui n'existe pas encore : une réédition du tome 2 (sans série) n'est pas « la suite ».
  const reissue = [fromBnfMarc(BNF_TOME_2)!, hit("L'étendard sanglant est levé", 2026)];
  assert.equal(pickNext(reissue, saga, 4), null);
});

test("Naruto : titre constant, le numéro vient du titre ou de la série, jamais d'un autre auteur", () => {
  const saga = { key: "naruto", author: "Masashi Kishimoto", tomes: [tome("Naruto - Tome 1", 2002, "Masashi Kishimoto")] };
  const k = { author: "Masashi Kishimoto" };
  const hits = [
    hit("Naruto 33", 2006, k),
    hit("Le roman de Naruto", 2022, { ...k, seriesName: "Naruto" }),
    hit("Naruto - Tome 2", 2002, { author: "Autre Auteur" }),
    hit("Naruto 02", 2002, k),
    hit("Naruto", 2022, { ...k, volume: 2, seriesName: "Naruto" }),
  ];
  assert.equal(volumeFor(hits[0], "naruto"), 33);
  assert.equal(volumeFor(hits[1], "naruto"), null);
  // La notice qui porte la série passe devant le titre seul.
  assert.deepEqual(pickNext(hits, saga, 2), { book: hits[4], sure: true });
  assert.equal(pickNext(hits, saga, 33)?.book.title, "Naruto 33");
  assert.equal(pickNext([hit("Naruto - Tome 2", 2002, { author: "Autre Auteur" })], saga, 2), null);
  // Notice BnF « Naruto » + numéro de partie 02 : titrée « Naruto - Tome 2 », jamais confondue avec mon tome 1.
  const bnf = fromBnfMarc(`<r><mxc:datafield tag="200" ind1="1" ind2=" "><mxc:subfield code="a">Naruto</mxc:subfield><mxc:subfield code="h">02</mxc:subfield></mxc:datafield>
<mxc:datafield tag="461" ind1=" " ind2="0"><mxc:subfield code="t">Naruto</mxc:subfield><mxc:subfield code="v">2</mxc:subfield></mxc:datafield>
<mxc:datafield tag="700" ind1=" " ind2="|"><mxc:subfield code="a">Kishimoto</mxc:subfield><mxc:subfield code="b">Masashi</mxc:subfield></mxc:datafield></r>`)!;
  assert.deepEqual([bnf.title, bnf.volume], ["Naruto - Tome 2", 2]);
  const spinOff = fromBnfMarc(`<r><mxc:datafield tag="200" ind1="1" ind2=" "><mxc:subfield code="a">Naruto</mxc:subfield><mxc:subfield code="h">2</mxc:subfield></mxc:datafield>
<mxc:datafield tag="461" ind1=" " ind2="0"><mxc:subfield code="t">Naruto, Konoha shinden</mxc:subfield><mxc:subfield code="v">2</mxc:subfield></mxc:datafield></r>`)!;
  assert.equal(volumeFor(spinOff, "naruto"), null);
  assert.equal(findMatch(bnf, [{ id: "x", isbn: null, title: "Naruto - Tome 1", author: "Masashi Kishimoto" } as unknown as Book]), null);
});

test("saga d'un livre ajouté : catalogue, sinon titre, sinon même auteur (à confirmer)", async () => {
  const { guessSaga } = await import("./series");
  const lib = [book("1", "Bleus, Blancs, Rouges Tome 1", "lu", { author: "Benjamin Dierstein", series: "Bleus, Blancs, Rouges", seriesIndex: 1 })];
  // catalogue : le nom déjà connu l'emporte sur sa graphie (« Bleus, blancs, rouges »)
  assert.deepEqual(guessSaga({ title: "L'étendard sanglant est levé", author: "Benjamin Dierstein" }, { name: "Bleus, blancs, rouges", index: 2, source: "BnF" }, lib),
    { name: "Bleus, Blancs, Rouges", index: 2, from: "catalogue", source: "BnF" });
  assert.deepEqual(guessSaga({ title: "Astérix T.3", author: "Goscinny" }, null, lib), { name: "Astérix", index: 3, from: "titre" });
  assert.deepEqual(guessSaga({ title: "L'étendard sanglant est levé", author: "Dierstein, Benjamin" }, null, lib), { name: "Bleus, Blancs, Rouges", index: 2, from: "auteur" });
  assert.equal(guessSaga({ title: "Un autre livre", author: "Jean Martin" }, null, lib), null);
});
