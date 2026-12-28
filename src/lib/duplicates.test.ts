/* Lancer : npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergePatch, pickKeeper } from "./duplicates";
import type { Book } from "./types";

const book = (o: Partial<Book>): Book => ({
  id: "x", isbn: null, title: "T", author: "A", categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null,
  pageCount: null, status: "wishlist", owned: false, rating: null, review: null, startedAt: null, finishedAt: null, currentPage: null,
  series: null, seriesIndex: null, createdAt: "2026-01-01T00:00:00Z", updatedAt: "", ...o,
});

test("le doublon réel : on garde la fiche avec l'ISBN, elle reprend la saga du double", () => {
  const withIsbn = book({
    id: "isbn", isbn: "9782073117823", title: "L'étendard sanglant est levé", author: "Benjamin Dierstein", coverUrl: "c", publisher: "Folio",
    publishedYear: 2026, pageCount: 1079, status: "en_cours", owned: true, startedAt: "2026-12-27", currentPage: 120, createdAt: "2026-12-14T14:48:00Z",
  });
  const typed = book({
    id: "typo", title: "L’étendard sanglant est levé", author: "Benjamin Dierstein", pageCount: 1079, status: "en_cours", startedAt: "2026-12-28",
    currentPage: 120, series: "Bleus, Blancs, Rouges", seriesIndex: 2, createdAt: "2026-12-28T12:21:32Z",
  });
  const keep = pickKeeper([typed, withIsbn]);
  assert.equal(keep.id, "isbn");
  assert.deepEqual(mergePatch(keep, [typed]), { series: "Bleus, Blancs, Rouges", seriesIndex: 2 });
});

test("fusion : statut le plus avancé, dates, note, avis, progression, rien de perdu", () => {
  const a = book({ id: "a", isbn: "1", status: "pile", owned: true, createdAt: "2025-05-01T00:00:00Z" });
  const b = book({
    id: "b", status: "lu", rating: 4.5, review: "Superbe.", startedAt: "2025-06-01", finishedAt: "2025-06-20", currentPage: 300,
    createdAt: "2025-04-01T00:00:00Z",
  });
  const c = book({ id: "c", status: "en_cours", review: "Superbe.", startedAt: "2025-05-20", series: "Saga", seriesIndex: null });
  assert.equal(pickKeeper([a, b, c]).id, "a");
  assert.deepEqual(mergePatch(a, [b, c]), {
    status: "lu", rating: 4.5, review: "Superbe.", startedAt: "2025-05-20", finishedAt: "2025-06-20", currentPage: 300,
    series: "Saga", createdAt: "2025-04-01T00:00:00Z",
  });
});

test("fusion : deux avis différents sont gardés tous les deux, la note de la fiche gardée l'emporte", () => {
  const a = book({ id: "a", rating: 3, review: "Bien." });
  const b = book({ id: "b", rating: 5, review: "Relu : génial." });
  assert.deepEqual(mergePatch(a, [b]), { review: "Bien.\n\nRelu : génial." });
});

test("fusion : rien à reprendre, rien ne change", () => {
  const a = book({ id: "a", isbn: "1", coverUrl: "c", status: "lu" });
  assert.deepEqual(mergePatch(a, [book({ id: "b", status: "wishlist" })]), {});
});
