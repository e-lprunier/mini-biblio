/* Lancer : npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { addTomes, assignTomes, isPlaceholderTome, MAX_TOMES, placeholderTitle, tomeRows, tomesToAdd } from "./addTomes";
import { ApiRefused } from "./apiFetch";
import { groupSagas, parseSeries } from "./series";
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

/* ───── Liste des tomes (« Ajouter les tomes… ») ───── */

const rowsSummary = (rows: ReturnType<typeof tomeRows>) =>
  rows.map((r) => `${r.numbers.join("&")}:${r.inSaga ? "saga" : r.mine ? "biblio" : r.doubt ? "doute" : r.hit ? r.hit.title : "?"}`);

test("liste des tomes : Harry Potter, sept titres différents, rangés par la série du catalogue", () => {
  const titles = ["Harry Potter à l'école des sorciers", "Harry Potter et la chambre des secrets", "Harry Potter et le prisonnier d'Azkaban",
    "Harry Potter et la coupe de feu", "Harry Potter et l'ordre du phénix", "Harry Potter et le prince de sang-mêlé", "Harry Potter et les reliques de la mort"];
  const hp = book("hp1", titles[0], { author: "J. K. Rowling", series: "Harry Potter", seriesIndex: 1 });
  const saga = groupSagas([hp])[0];
  const hits = titles.map((t, i) => hit(t, i + 1, { author: "Rowling, J. K.", seriesName: "Harry Potter", isbn: `97820705${i}` }));
  const rows = tomeRows(hits.reverse(), saga, [hp]);
  assert.deepEqual(rowsSummary(rows), ["1:saga", ...titles.slice(1).map((t, i) => `${i + 2}:${t}`)]);
});

test("liste des tomes : Bleus, Blancs, Rouges, le tome 2 déjà dans la bibliothèque sans saga est rattaché, pas recréé", () => {
  const t1 = book("bbr1", "Bleus, Blancs, Rouges Tome 1", { author: "Benjamin Dierstein", isbn: "9782073117779", series: "Bleus, Blancs, Rouges", seriesIndex: 1 });
  const t2 = book("bbr2", "L'étendard sanglant est levé", { author: "Benjamin Dierstein", isbn: "9782073117823", status: "en_cours" });
  const saga = groupSagas([t1, t2])[0];
  const hits = [
    hit("L’étendard sanglant est levé", 2, { author: "Dierstein, Benjamin", seriesName: "Bleus, blancs, rouges", isbn: "9782073117823" }),
    hit("14 juillet", 3, { author: "Benjamin Dierstein", seriesName: "Bleus, blancs, rouges", isbn: "9782080473783" }),
  ];
  const rows = tomeRows(hits, saga, [t1, t2]);
  assert.deepEqual(rowsSummary(rows), ["1:saga", "2:biblio", "3:14 juillet"]);
  assert.equal(rows[1].mine?.id, "bbr2");
});

test("liste des tomes : Naruto, même titre et 72 tomes ; une plage au-delà de ce qui est trouvé", () => {
  const owned = [book("n1", "Naruto - Tome 1"), book("n2", "Naruto - Tome 2"), book("x", "Naruto Tome 05")];
  const saga = groupSagas(owned)[0];
  const hits = Array.from({ length: 72 }, (_, i) => hit(`Naruto Tome ${i + 1}`, null));
  const rows = tomeRows(hits, saga, owned);
  assert.equal(rows.length, 72);
  assert.deepEqual(rowsSummary(rows).slice(0, 6), ["1:saga", "2:saga", "3:Naruto Tome 3", "4:Naruto Tome 4", "5:saga", "6:Naruto Tome 6"]);
  assert.equal(rows[71].hit?.title, "Naruto Tome 72");
  // plage demandée au-delà de ce qu'on a trouvé : des lignes sans édition, à chercher tome par tome
  assert.equal(tomeRows([], saga, owned, 30).length, 30);
  assert.equal(tomeRows([], saga, owned, 30)[29].hit, null);
});

test("liste des tomes : Bridgerton, volumes doubles « Tomes 3 & 4 »", () => {
  assert.deepEqual(parseSeries("La chronique des Bridgerton Tomes 3 & 4"), { name: "La chronique des Bridgerton", index: 3 });
  const owned = [book("b12", "La chronique des Bridgerton Tomes 1 & 2", { author: "Julia Quinn" })];
  const saga = groupSagas(owned)[0];
  assert.equal(saga.last, 2);
  const hits = ["Tomes 3 & 4", "Tomes 5 & 6", "Tomes 7 & 8", "Tome 9"].map((t) => hit(`La chronique des Bridgerton ${t}`, null, { author: "Julia Quinn" }));
  assert.deepEqual(rowsSummary(tomeRows(hits, saga, owned)), [
    "1&2:saga", "3&4:La chronique des Bridgerton Tomes 3 & 4", "5&6:La chronique des Bridgerton Tomes 5 & 6",
    "7&8:La chronique des Bridgerton Tomes 7 & 8", "9:La chronique des Bridgerton Tome 9",
  ]);
});

test("« Dune 2/6 » : tome 2 sur 6", () => {
  assert.deepEqual(parseSeries("Dune 2/6"), { name: "Dune", index: 2 });
});
