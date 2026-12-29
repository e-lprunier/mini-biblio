import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  backfill, bookPatchFromReadings, canRemove, checkReading, journalOf, readCounts, readEntries, readingsAfterBookUpdate,
  readsInYear, READING_TAKEN, LAST_READING, type Reading,
} from "./readings";
import { LocalRepo } from "./repo";
import { tasteWeight as weight } from "./recoSignals";
import type { Book } from "./types";

const book = (id: string, p: Partial<Book> = {}): Book => ({
  id, isbn: null, title: `Livre ${id}`, author: "A", categories: [], summary: null, coverUrl: null, publisher: null,
  publishedYear: null, pageCount: 300, status: "lu", owned: true, rating: null, review: null, startedAt: null,
  finishedAt: null, currentPage: null, series: null, seriesIndex: null, createdAt: "2022-01-15T10:00:00.000Z",
  updatedAt: "2022-01-15T10:00:00.000Z", ...p,
});
let n = 0;
const reading = (bookId: string, readOn: string, rating: number | null = null, p: Partial<Reading> = {}): Reading => ({
  id: `r${++n}`, bookId, readOn, rating, review: null, estimated: false, createdAt: `2026-01-01T00:00:0${n % 10}.000Z`, ...p,
});

test("reprise de l'existant : date de fin, sinon date d'ajout estimée ; note du livre ; jamais en double", () => {
  const books = [
    book("dated", { finishedAt: "2023-03-12", rating: 3 }),
    book("undated", { rating: 4 }),
    book("pile", { status: "pile", rating: 2 }),
  ];
  const rs = backfill(books, []);
  assert.deepEqual(
    rs.map((r) => [r.bookId, r.readOn, r.rating, r.estimated]),
    [["dated", "2023-03-12", 3, false], ["undated", "2022-01-15", 4, true]],
  );
  assert.equal(backfill(books, rs), rs); // rejouée : rien de plus
});

test("passer « Lu » crée la première lecture ; les étoiles de la fiche modifient la plus récente", () => {
  const before = book("b", { status: "en_cours", rating: null });
  const after = { ...before, status: "lu" as const, finishedAt: "2025-06-01", rating: 3 };
  let rs = readingsAfterBookUpdate(before, after, [], "2026-12-29");
  assert.deepEqual(rs.map((r) => [r.readOn, r.rating]), [["2025-06-01", 3]]);
  rs = [...rs, reading("b", "2026-12-28", 4.5)];
  const reread = { ...after, ...bookPatchFromReadings(after, rs) };
  assert.equal(reread.rating, 4.5); // note du livre = relecture la plus récente
  assert.equal(reread.finishedAt, "2025-06-01"); // date de fin = première lecture
  rs = readingsAfterBookUpdate(reread, { ...reread, rating: 5 }, rs, "2026-12-29");
  assert.deepEqual(journalOf(rs, "b").map((r) => r.rating), [3, 5]); // la première lecture garde sa note
});

test("« Terminé le » déplace la première lecture et la rend sûre ; un jour déjà pris ne bouge rien", () => {
  const b = book("b", { finishedAt: null });
  let rs = [reading("b", "2022-01-15", null, { estimated: true }), reading("b", "2024-02-02", 4)];
  rs = readingsAfterBookUpdate(b, { ...b, finishedAt: "2021-09-09" }, rs, "2026-12-29");
  assert.deepEqual(journalOf(rs, "b").map((r) => [r.readOn, r.estimated]), [["2021-09-09", false], ["2024-02-02", false]]);
  const same = readingsAfterBookUpdate(b, { ...b, finishedAt: "2024-02-02" }, rs, "2026-12-29");
  assert.equal(same, rs);
});

test("une lecture par jour, et jamais la suppression de la dernière lecture d'un livre « Lu »", () => {
  const rs = [reading("b", "2023-03-12", 3)];
  assert.equal(checkReading(rs, "b", "2023-03-12"), READING_TAKEN);
  assert.equal(checkReading(rs, "b", "2023-03-12", rs[0].id), null); // la lecture elle-même
  assert.equal(checkReading(rs, "autre", "2023-03-12"), null);
  assert.equal(canRemove(book("b"), rs), false);
  assert.equal(canRemove(book("b"), [...rs, reading("b", "2025-01-01")]), true);
  assert.equal(canRemove(book("b", { status: "pile" }), rs), true);
});

test("bilan par année : chaque lecture compte à sa date, la relecture est marquée, l'estimée ne compte pas", () => {
  const books = [
    book("dune", { finishedAt: "2020-01-10" }),
    book("sans-journal", { finishedAt: "2026-05-05", rating: 4 }), // base pas encore migrée : sa date de fin
    book("estime"),
    book("abandon", { status: "abandonne", finishedAt: "2026-02-02" }),
  ];
  const rs = [
    reading("dune", "2020-01-10", 3),
    reading("dune", "2026-12-28", 4.5),
    reading("estime", "2026-01-15", null, { estimated: true }),
  ];
  const entries = readEntries(books, rs);
  assert.deepEqual(
    readsInYear(entries, 2026).map((e) => [e.book.id, e.readOn, e.rating, e.reread]),
    [["sans-journal", "2026-05-05", 4, false], ["dune", "2026-12-28", 4.5, true]],
  );
  assert.deepEqual(readsInYear(entries, 2020).map((e) => [e.book.id, e.reread]), [["dune", false]]);
  assert.equal(readCounts(rs).get("dune"), 2);
});

test("recommandations : une relecture pèse plus, sauf si la dernière note est basse", () => {
  const seed = { title: "T", author: "A", isbn: null, categories: [], status: "lu" as const };
  assert.ok(weight({ ...seed, rating: 4, reads: 2 }) > weight({ ...seed, rating: 4 }));
  assert.equal(weight({ ...seed, rating: null, reads: 2 }), 1.5);
  assert.equal(weight({ ...seed, rating: 2, reads: 3 }), 0);
});

/* ---------- Mode local (navigateur) : mêmes règles que la base ---------- */

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

test("mode local : relire, corriger, supprimer, sans jamais écraser une lecture", async () => {
  const repo = new LocalRepo();
  const b = await repo.add({ title: "Le Comte", author: "Dumas", categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null, pageCount: null, isbn: null, status: "en_cours" });
  await repo.update(b.id, { status: "lu", finishedAt: "2025-06-01", rating: 3 });
  await repo.addReading(b.id, { readOn: "2026-12-28", rating: 4.5, review: "Encore mieux" });
  assert.equal((await repo.get(b.id)).rating, 4.5);
  await assert.rejects(repo.addReading(b.id, { readOn: "2026-12-28", rating: 1, review: null }), new RegExp(READING_TAKEN));
  const [first, second] = journalOf(await repo.listReadings(), b.id);
  assert.deepEqual([first.readOn, first.rating, second.readOn, second.rating], ["2025-06-01", 3, "2026-12-28", 4.5]);
  // corriger la première lecture : sa date devient la date de fin ; la note du livre reste la plus récente
  await repo.updateReading(first.id, { readOn: "2025-06-02", rating: 2 });
  assert.deepEqual([(await repo.get(b.id)).finishedAt, (await repo.get(b.id)).rating], ["2025-06-02", 4.5]);
  // supprimer la relecture : la note revient à la lecture restante, qui ne se supprime pas
  await repo.removeReading(second.id);
  assert.equal((await repo.get(b.id)).rating, 2);
  await assert.rejects(repo.removeReading(first.id), new RegExp(LAST_READING.slice(0, 20)));
  // le livre supprimé emporte son journal
  await repo.remove(b.id);
  assert.equal((await repo.listReadings()).length, 0);
});

test("mode local : les livres « Lu » déjà là reçoivent leur première lecture au chargement", async () => {
  store.set("mini-biblio:books:v1", JSON.stringify([book("vieux", { finishedAt: "2019-04-04", rating: 5 }), book("pile", { status: "pile" })]));
  const repo = new LocalRepo();
  await repo.list();
  await repo.list(); // une seule fois
  assert.deepEqual((await repo.listReadings()).map((r) => [r.bookId, r.readOn, r.rating]), [["vieux", "2019-04-04", 5]]);
});
