/* Lancer : npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSagas, parseSeries, pickTome, sameAuthor, seriesOf } from "./series";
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
