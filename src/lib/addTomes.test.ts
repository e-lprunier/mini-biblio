/* Lancer : npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { addTomes, assignTomes, isPlaceholderTome, MAX_TOMES, placeholderTitle, tomesToAdd } from "./addTomes";
import { ApiRefused } from "./apiFetch";
import { groupSagas } from "./series";
import type { Book, BookCandidate, SagaHit } from "./types";

const book = (id: string, title: string, o: Partial<Book> = {}): Book => ({
  id, isbn: null, title, author: "Masashi Kishimoto", categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: 2002,
  pageCount: null, status: "lu", owned: true, rating: null, review: null, startedAt: null, finishedAt: null, currentPage: null,
  series: null, seriesIndex: null, createdAt: "", updatedAt: "", ...o,
});
const hit = (title: string, volume: number | null, o: Partial<SagaHit> = {}): SagaHit => ({
  isbn: null, title, author: "Masashi Kishimoto", categories: [], summary: null, coverUrl: "https://x/c.jpg", publisher: null, publishedYear: 2003,
  pageCount: null, volume, seriesName: volume ? "Naruto" : null, ...o,
});
const mine = [book("1", "Naruto - Tome 1"), book("3", "Naruto - Tome 3")];
const naruto = groupSagas(mine)[0];

test("plage : tomes déjà là sautés, ordre croissant, 100 au plus", () => {
  assert.deepEqual(tomesToAdd(5, 1, [1, 3]), { indices: [2, 4, 5], present: [1, 3], capped: false });
  const big = tomesToAdd(1, 250, []);
  assert.equal(big.indices.length, MAX_TOMES);
  assert.equal(big.indices.at(-1), 100);
  assert.ok(big.capped);
  assert.deepEqual(tomesToAdd(0, 2, []).indices, [1, 2]);
});

test("tome introuvable : « {Saga} — Tome N », couverture grisée", () => {
  assert.equal(placeholderTitle("Naruto", 7), "Naruto — Tome 7");
  assert.ok(isPlaceholderTome({ title: "Naruto — Tome 7", coverUrl: null }));
  assert.ok(!isPlaceholderTome({ title: "Naruto — Tome 7", coverUrl: "https://x/c.jpg" }));
  assert.ok(!isPlaceholderTome({ title: "Naruto - Tome 7", coverUrl: null }));
});

test("attribution : seulement un numéro sûr, jamais un tome que j'ai déjà ni deux fois la même édition", () => {
  const hits = [hit("Naruto - Tome 2", 2), hit("Naruto - Tome 2", 2, { isbn: "9782505000002" }), hit("Boruto", null, { publishedYear: 2018 }), hit("Naruto - Tome 1", 1)];
  const m = assignTomes(hits, naruto, [2, 4], mine);
  assert.equal(m.get(2)?.title, "Naruto - Tome 2");
  assert.equal(m.has(4), false); // Boruto n'est pas une supposition acceptée ici
});

test("ajout : cherche chaque tome manquant, profite des résultats déjà reçus, crée les tomes introuvables", async () => {
  const searched: number[] = [];
  const saved: [string, number][] = [];
  const search = async (n: number) => {
    searched.push(n);
    return n === 2 ? [hit("Naruto - Tome 2", 2), hit("Naruto - Tome 4", 4)] : [];
  };
  const p = await addTomes({
    saga: naruto, indices: [2, 4, 5], books: mine, search, sleep: async () => {},
    save: async (b: BookCandidate, n: number) => void saved.push([b.title, n]),
  });
  assert.deepEqual(searched, [2, 5]); // le tome 4 était dans la réponse du tome 2
  assert.deepEqual(saved, [["Naruto - Tome 2", 2], ["Naruto - Tome 4", 4], ["Naruto — Tome 5", 5]]);
  assert.deepEqual([p.done, p.found, p.placeholders], [3, 2, 1]);
});

test("ajout : « trop de recherches » → une attente, un nouvel essai, puis les tomes restants sans recherche", async () => {
  const waits: number[] = [];
  let calls = 0;
  const p = await addTomes({
    saga: naruto, indices: [2, 4], books: mine, gapMs: 1000, retryMs: 30_000,
    sleep: async (ms) => void waits.push(ms),
    search: async () => {
      calls++;
      throw new ApiRefused(429);
    },
    save: async () => {},
  });
  assert.equal(calls, 2);
  assert.ok(waits.includes(30_000));
  assert.ok(p.searchStopped);
  assert.deepEqual([p.done, p.placeholders], [2, 2]);
});

test("ajout : annulé en cours de route, rien de plus n'est ajouté", async () => {
  const abort = new AbortController();
  const saved: number[] = [];
  const p = await addTomes({
    saga: naruto, indices: [2, 4, 5], books: mine, sleep: async () => {}, signal: abort.signal,
    search: async () => [],
    save: async (_b, n) => {
      saved.push(n);
      abort.abort();
    },
  });
  assert.deepEqual(saved, [2]);
  assert.equal(p.done, 1);
});
