import { test } from "node:test";
import assert from "node:assert/strict";
import { dayLabel, feedVerb, groupFeed, localDay } from "./feed";
import type { FeedItem } from "./friends";

let n = 100;
const ev = (username: string, kind: FeedItem["kind"], at: Date, title = `Livre ${n}`): FeedItem => ({
  id: n--, kind, bookId: `b${n}`, title, author: "A", coverUrl: null, rating: null,
  createdAt: at.toISOString(), username, displayName: username, avatarUrl: null,
});
const now = new Date(2026, 11, 28, 18, 0);
const at = (day: number, h: number) => new Date(2026, 11, day, h, 0);

test("fil : un jour, un ami, un type → une seule carte, à la place de son événement le plus récent", () => {
  const items = [
    ev("julie", "ajoute", at(28, 17), "Naruto - Tome 3"),
    ev("marc", "termine", at(28, 16)),
    ev("julie", "ajoute", at(28, 15), "Naruto - Tome 2"),
    ev("julie", "commence", at(28, 14)),
    ev("julie", "ajoute", at(27, 20), "Dune"),
  ];
  const days = groupFeed(items, now);
  assert.deepEqual(days.map((d) => d.label), ["Aujourd'hui", "Hier"]);
  assert.deepEqual(days[0].groups.map((g) => [g.username, g.kind, g.items.length]), [
    ["julie", "ajoute", 2],
    ["marc", "termine", 1],
    ["julie", "commence", 1],
  ]);
  assert.deepEqual(days[0].groups[0].items.map((i) => i.title), ["Naruto - Tome 3", "Naruto - Tome 2"]);
  assert.equal(days[1].groups[0].items[0].title, "Dune");
});

test("fil : libellés des jours et verbes accordés", () => {
  assert.equal(localDay(at(3, 9).toISOString()), "2026-12-03");
  assert.equal(dayLabel("2026-12-22", now), "mardi 22 décembre");
  assert.equal(dayLabel("2025-12-22", now), "lundi 22 décembre 2025");
  assert.equal(feedVerb("ajoute", 1), "a ajouté un livre");
  assert.equal(feedVerb("ajoute", 3), "a ajouté 3 livres");
  assert.equal(feedVerb("premium", 1), "est maintenant Premium");
  assert.equal(feedVerb("wishlist", 2), "a ajouté 2 livres à sa wishlist");
  assert.equal(feedVerb("termine", 1), "a terminé");
});
