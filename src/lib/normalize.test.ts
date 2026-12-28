/* Lancer : npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findDuplicates, findMatch, normalize, sagaKey, sameAuthor, sameBook, sameVolumes, titleKey, volumeNumbers } from "./normalize";
import type { Book } from "./types";

const book = (title: string, author: string, o: Partial<Book> = {}): Book => ({
  id: title, isbn: null, title, author, categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null,
  pageCount: null, status: "lu", owned: true, rating: null, review: null, startedAt: null, finishedAt: null, currentPage: null,
  series: null, seriesIndex: null, createdAt: "", updatedAt: "", ...o,
});
const cand = (title: string, author: string, isbn: string | null = null) => ({ title, author, isbn });

test("numéros de tome lus dans les titres", () => {
  assert.deepEqual(volumeNumbers("La chronique des Bridgerton (Tomes 3 & 4)"), [3, 4]);
  assert.deepEqual(volumeNumbers("La chronique des Bridgerton (Tomes 5 et 6)"), [5, 6]);
  assert.deepEqual(volumeNumbers("Naruto - Tome 1"), [1]);
  assert.deepEqual(volumeNumbers("Naruto T2"), [2]);
  assert.deepEqual(volumeNumbers("Blacksad T.12"), [12]);
  assert.deepEqual(volumeNumbers("One Piece, vol. 2"), [2]);
  assert.deepEqual(volumeNumbers("One Piece (3/72)"), [3]);
  assert.deepEqual(volumeNumbers("Les Rois maudits, Tome II"), [2]);
  assert.deepEqual(volumeNumbers("Harry Potter, II : Harry Potter et la chambre des secrets"), [2]);
  assert.deepEqual(volumeNumbers("The Fellowship of the Ring (The Lord of the Rings, #1)"), [1]);
  assert.deepEqual(volumeNumbers("Le Seigneur des anneaux, livre 3"), [3]);
  for (const t of ["1984", "Les 4 accords toltèques", "Le livre de la jungle", "Le Comte de Monte-Cristo", "Vingt mille lieues sous les mers"])
    assert.deepEqual(volumeNumbers(t), [], t);
});

test("Bridgerton : deux volumes doubles différents ne sont pas une autre édition", () => {
  const owned = [book("La chronique des Bridgerton (Tomes 3 & 4)", "Julia Quinn")];
  assert.equal(findMatch(cand("La chronique des Bridgerton (Tomes 5 & 6)", "Julia Quinn"), owned), null);
  assert.equal(findMatch(cand("La chronique des Bridgerton (Tomes 3 et 4)", "Julia Quinn"), owned)?.kind, "edition");
});

test("Naruto : tome 1 et tome 2 sont deux livres", () => {
  const owned = [book("Naruto - Tome 1", "Masashi Kishimoto")];
  assert.equal(findMatch(cand("Naruto - Tome 2", "Masashi Kishimoto"), owned), null);
  assert.equal(findMatch(cand("Naruto T2", "Masashi Kishimoto"), owned), null);
  assert.equal(findMatch(cand("Naruto, Vol. 1", "Masashi Kishimoto"), owned)?.kind, "edition");
});

test("Harry Potter : l'école des sorciers n'est pas la chambre des secrets", () => {
  for (const [t1, t2] of [
    ["Harry Potter à l'école des sorciers", "Harry Potter et la chambre des secrets"],
    ["Harry Potter - Tome 1 - Harry Potter à l'école des sorciers", "Harry Potter - Tome 2 - Harry Potter et la chambre des secrets"],
    ["Harry Potter, tome 1 : Harry Potter à l'école des sorciers", "Harry Potter, tome 2 : Harry Potter et la chambre des secrets"],
    ["Harry Potter, I : Harry Potter à l'école des sorciers", "Harry Potter, II : Harry Potter et la chambre des secrets"],
  ]) {
    assert.equal(findMatch(cand(t2, "J.K. Rowling"), [book(t1, "J. K. Rowling")]), null, t2);
    assert.equal(findMatch(cand(t1, "J.K. Rowling"), [book(t1, "J. K. Rowling")])?.kind, "edition", t1);
  }
});

test("un titre sans numéro ne vaut que pour le tome 1", () => {
  assert.equal(sameVolumes("Dune", "Dune, tome 1"), true);
  assert.equal(sameVolumes("Dune", "Dune, tome 2"), false);
  assert.equal(sameVolumes("Dune", "Dune : édition collector"), true);
  // l'ISBN identique reste prioritaire
  const owned = [book("Naruto - Tome 1", "Masashi Kishimoto", { isbn: "9782505046294" })];
  assert.equal(findMatch(cand("Naruto vol 1", "Kishimoto", "9782505046294"), owned)?.kind, "exact");
});

/* Cas communs avec le moteur de recos Python : tests/normalisation.json */
const cases = JSON.parse(readFileSync(new URL("../../tests/normalisation.json", import.meta.url), "utf8"));

test("normalisation commune : normalize, titleKey, sagaKey", () => {
  for (const [input, out] of cases.normalize) assert.equal(normalize(input), out, input);
  for (const [input, out] of cases.titleKey) assert.equal(titleKey(input), out, input);
  for (const [input, out] of cases.sagaKey) assert.equal(sagaKey(input), out, input);
});

test("normalisation commune : même auteur, même livre", () => {
  for (const [a, b, out] of cases.sameAuthor) {
    assert.equal(sameAuthor(a, b), out, `${a} / ${b}`);
    assert.equal(sameAuthor(b, a), out, `${b} / ${a}`);
  }
  for (const [[t1, a1, i1], [t2, a2, i2], out] of cases.sameBook) {
    assert.equal(sameBook({ title: t1, author: a1, isbn: i1 }, { title: t2, author: a2, isbn: i2 }), out, `${t1} / ${t2}`);
  }
});

test("le doublon réel : « L’étendard » (apostrophe typographique) est reconnu", () => {
  const owned = [book("L'étendard sanglant est levé", "Benjamin Dierstein", { isbn: "9782073117823" })];
  assert.equal(findMatch(cand("L’étendard sanglant est levé", "Benjamin Dierstein"), owned)?.kind, "edition");
  assert.equal(findMatch(cand("L'etendard sanglant est leve", "Dierstein, Benjamin"), owned)?.kind, "edition");
  // un doute n'est jamais tranché en silence : il est signalé comme tel
  assert.equal(findMatch(cand("L'étendard sanglant est lever", "Benjamin Dierstein"), owned)?.kind, "maybe");
  assert.equal(findMatch(cand("La Cour des mirages", "Benjamin Dierstein"), owned), null);
});

test("doublons : groupes, le plus sûr d'abord", () => {
  const books = [
    book("L'étendard sanglant est levé", "Benjamin Dierstein", { id: "a", isbn: "9782073117823" }),
    book("L’étendard sanglant est levé", "Benjamin Dierstein", { id: "b" }),
    book("Les tueurs de la République", "Vincent Nouzille", { id: "c", isbn: "9782213671765" }),
    book("Les tueurs de la République — Assassinats", "Vincent Nouzille", { id: "d", isbn: "9782213671765" }),
    book("Naruto - Tome 1", "Masashi Kishimoto", { id: "e" }),
    book("Naruto - Tome 2", "Masashi Kishimoto", { id: "f" }),
  ];
  const groups = findDuplicates(books);
  assert.deepEqual(groups.map((g) => [g.kind, g.books.map((b) => b.id)]), [["exact", ["c", "d"]], ["edition", ["a", "b"]]]);
});
