/* Lancer : npm run test:unit (sans réseau). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { countRefusals, dailyJitter, diversify, interleave, isVagueTheme, refusalFactor, rotate, sameAuthorAfter, shiftDay, tiredKeys, tiredLast } from "./recoSignals";

test("refus : comptés par auteur (« Dierstein, Benjamin » = « Benjamin Dierstein ») et par thème, les thèmes vagues ignorés", () => {
  const c = countRefusals([
    { author: "Benjamin Dierstein", categories: ["Fiction", "Polar"], source: "auteur", seed: "Benjamin Dierstein" },
    { author: "Dierstein, Benjamin", categories: ["Polar"], source: "similarite" },
    { author: "Anne Fulda", categories: ["Social Science"], source: "theme", seed: "Politique et gouvernement" },
    {}, // ancien refus : la clé seule, rien à compter
  ]);
  assert.equal(c.authors.get("dierstein"), 2);
  assert.equal(c.themes.get("polar"), 2);
  assert.equal(c.themes.get("politique et gouvernement"), 1);
  assert.equal(c.themes.has("fiction"), false);
  assert.equal(c.themes.has("social science"), false); // refus par thème : seule sa graine compte
  assert.ok(isVagueTheme("Political Science") && isVagueTheme("Biography & Autobiography") && !isVagueTheme("Services de renseignements"));
});

test("refus : ×0,5 par refus, plus du tout à partir de 3", () => {
  assert.deepEqual([0, 1, 2, 3, 5].map((n) => refusalFactor(n)), [1, 0.5, 0.25, 0, 0]);
  assert.equal(refusalFactor(undefined), 1);
});

test("rotation : les premiers restent, les suivants changent d'un jour à l'autre, toujours les mêmes un jour donné", () => {
  const seeds = Array.from({ length: 12 }, (_, i) => `graine ${i}`);
  const a = rotate(seeds, 3, 3, "2026-12-28", (s) => s);
  assert.deepEqual(a.slice(0, 3), ["graine 0", "graine 1", "graine 2"]);
  assert.equal(a.length, 6);
  assert.deepEqual(rotate(seeds, 3, 3, "2026-12-28", (s) => s), a);
  const week = new Set(Array.from({ length: 7 }, (_, d) => rotate(seeds, 3, 3, shiftDay("2026-12-28", d), (s) => s).slice(3).join()));
  assert.ok(week.size >= 5, `une semaine ne doit pas répéter la même sélection (${week.size} différentes)`);
  assert.deepEqual(rotate(["a", "b"], 3, 3, "2026-12-28", (s) => s), ["a", "b"]);
});

test("lassitude : montré 3 jours différents sans réaction ; une ouverture, un ajout ou un refus l'en sortent", () => {
  const today = "2026-12-28";
  const shown = (k: string, days: number[]) => days.map((d) => ({ rec_key: k, event: "affichee", day: shiftDay(today, -d) }));
  const events = [
    ...shown("lasse", [0, 1, 3]),
    ...shown("lasse", [0]), // deux fois le même jour : un seul jour
    ...shown("deux-jours", [0, 1]),
    ...shown("ouvert", [0, 1, 2]),
    { rec_key: "ouvert", event: "ouverte", day: today },
    ...shown("regarde", [0, 1, 2]),
    { rec_key: "regarde", event: "duree", day: today }, // le temps passé seul n'est pas une réaction
    ...shown("ancien", [25, 26, 27]),
  ];
  assert.deepEqual(tiredKeys(events, today).sort(), ["lasse", "regarde"]);
});

test("flux : les deux listes mêlées tour à tour sans doublon, les livres lassants à la fin", () => {
  const k = (key: string) => ({ key });
  const mixed = interleave([k("s1"), k("s2"), k("x")], [k("a1"), k("x"), k("a2"), k("a3")]);
  assert.deepEqual(mixed.map((x) => x.key), ["s1", "a1", "s2", "x", "a2", "a3"]);
  assert.deepEqual(tiredLast(mixed, new Set(["s1", "a2"])).map((x) => x.key), ["a1", "s2", "x", "a3", "s1", "a2"]);
});

test("« Pas pour moi » : les cartes suivantes du même auteur partent aussi, pas celles déjà vues", () => {
  const feed = [
    { key: "1", author: "Jack Beaumont" },
    { key: "2", author: "Karine Tuil" },
    { key: "3", author: "Jack Beaumont" },
    { key: "4", author: "Beaumont, Jack" },
    { key: "5", author: "Jack Beaumont, Autre" },
  ];
  assert.deepEqual(sameAuthorAfter(feed, feed[1]), []);
  assert.deepEqual(sameAuthorAfter(feed, feed[2]), ["4", "5"]);
  assert.deepEqual(sameAuthorAfter([{ key: "a", author: "" }, { key: "b", author: "" }], { key: "a", author: "" }), []);
});

test("ordre du jour : la variation reste entre ×0,75 et ×1,25, stable dans la journée ; sans jour, aucune", () => {
  const f = Array.from({ length: 200 }, (_, i) => dailyJitter(`k${i}`, "2026-12-28"));
  assert.ok(f.every((x) => x >= 0.75 && x <= 1.25));
  assert.ok(Math.max(...f) - Math.min(...f) > 0.3);
  assert.equal(dailyJitter("k1", "2026-12-28"), dailyJitter("k1", "2026-12-28"));
  assert.notEqual(dailyJitter("k1", "2026-12-28"), dailyJitter("k1", "2026-12-29"));
  assert.equal(dailyJitter("k1", ""), 1);
});

test("diversité : un même auteur ou une même raison ne s'enchaînent pas en tête", () => {
  const r = (key: string, author: string, reason: string, score: number) => ({ key, author, reason, score });
  const xs = [r("a1", "A", "x", 1), r("a2", "A", "x", 0.95), r("a3", "A", "x", 0.9), r("b1", "B", "y", 0.7), r("c1", "C", "x", 0.65)];
  assert.deepEqual(diversify(xs, (x) => x.author, (x) => x.reason).map((x) => x.key), ["a1", "b1", "c1", "a2", "a3"]);
  assert.equal(diversify(xs, (x) => x.author, (x) => x.reason, 2).length, 2);
});
