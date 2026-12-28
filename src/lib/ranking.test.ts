/* Lancer : npm run test:unit (sans réseau). Le banc d'essai contre les vrais catalogues : npm run test:recherche */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeHits, rankHits, relevance, type Hit } from "./ranking";

const hit = (o: Partial<Hit>): Hit => ({
  isbn: null, title: "", author: "", categories: [], summary: null, coverUrl: null, publisher: null, publishedYear: null, pageCount: null, ...o,
});

test("fusion : même ISBN (10 ou 13 chiffres), puis même titre et même auteur ; les tomes restent séparés", () => {
  const merged = mergeHits([
    hit({ isbn: "9782070360024", title: "L'Étranger", author: "Albert Camus", coverUrl: "https://g/c.jpg", language: "fr" }),
    hit({ isbn: "2070360024", title: "L'étranger", author: "Camus, Albert", summary: "Aujourd'hui, maman est morte." }),
    hit({ title: "L’étranger", author: "Albert Camus", publisher: "Folio" }),
    hit({ title: "Naruto Tome 1", author: "Masashi Kishimoto" }),
    hit({ title: "Naruto Tome 2", author: "Masashi Kishimoto" }),
  ]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].sources, 3);
  assert.equal(merged[0].summary, "Aujourd'hui, maman est morte.");
  assert.equal(merged[0].publisher, "Folio");
});

test("fautes de frappe et recherches partielles", () => {
  const hp = hit({ title: "Harry Potter à l'école des sorciers", author: "J. K. Rowling" });
  const other = hit({ title: "Les potiers de Harrow", author: "Jean Martin" });
  assert.ok(relevance("harry poter", hp) > relevance("harry poter", other));
  const horde = hit({ title: "La Horde du Contrevent", author: "Alain Damasio" });
  assert.ok(relevance("horde contrevent", horde) >= 4.5); // tous les mots, titre complet
  assert.ok(relevance("contre", horde) > 0); // début de mot
  assert.ok(relevance("madame bovari", hit({ title: "Madame Bovary", author: "Gustave Flaubert" })) > 4);
});

test("classement : titre exact, auteur, français, couverture et résumé passent devant", () => {
  const ranked = rankHits("persepolis", [
    hit({ title: "The ritual landscape at Persepolis : glyptic imagery", author: "Mark B. Garrison", language: "en" }),
    hit({ title: "Persépolis : publication de l'association franco-persane", author: "Persépolis" }),
    hit({ title: "Persepolis", author: "Marjane Satrapi", language: "fr", coverUrl: "https://g/p.jpg", summary: "Iran, 1979.", publishedYear: 2017 }),
  ]);
  assert.equal(ranked[0].author, "Marjane Satrapi");
  const camus = rankHits("etranger camus", [
    hit({ title: "Camus et l'étranger : essai", author: "Pierre Dupont" }),
    hit({ title: "L'Étranger", author: "Albert Camus", language: "fr" }),
  ]);
  assert.equal(camus[0].author, "Albert Camus");
});

test("un numéro de tome ne se confond pas avec un autre", () => {
  const t1 = hit({ title: "Naruto Tome 1", author: "Masashi Kishimoto" });
  const t7 = hit({ title: "Naruto Tome 7", author: "Masashi Kishimoto" });
  assert.equal(rankHits("naruto tome 1", [t7, t1])[0].title, "Naruto Tome 1");
});
