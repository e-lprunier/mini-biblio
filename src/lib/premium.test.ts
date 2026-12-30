import { test } from "node:test";
import assert from "node:assert/strict";
import { monthName, paymentsEnabledFrom, quotaLine, quotaReachedMessage, withPhotoQuota, type PhotoQuota } from "./premium";
import { photoCost, photoModelFrom, photoRequestOptions } from "./photoModels";

/** Un compteur en mémoire qui imite photo_quota_take / photo_quota_give_back (une réservation à la fois). */
function fakeQuota(plan: "free" | "premium", quota: number) {
  const s = { used: 0, bucket: plan === "free" ? "gratuit" : "2027-01" };
  return {
    s,
    take: async () => {
      await new Promise((r) => setTimeout(r, Math.random() * 5));
      if (s.used >= quota) return { allowed: false, plan, bucket: s.bucket, used: s.used, quota };
      s.used += 1;
      return { allowed: true, plan, bucket: s.bucket, used: s.used, quota };
    },
    giveBack: async () => {
      s.used = Math.max(0, s.used - 1);
    },
  };
}

test("quota : une photo réussie est décomptée", async () => {
  const q = fakeQuota("free", 3);
  const r = await withPhotoQuota(q.take, q.giveBack, async () => ({ ok: true as const, value: "lu" }));
  assert.ok("quota" in r && r.counted && r.quota.used === 1);
  assert.equal(q.s.used, 1);
});

test("quota : une lecture ratée ou une erreur de l'API n'est pas décomptée", async () => {
  const q = fakeQuota("free", 3);
  const failed = await withPhotoQuota(q.take, q.giveBack, async () => ({ ok: false as const, value: "refus" }));
  assert.ok("quota" in failed && !failed.counted && failed.quota.used === 0);
  await assert.rejects(withPhotoQuota(q.take, q.giveBack, async () => { throw new Error("500"); }));
  assert.equal(q.s.used, 0);
});

test("quota : gratuit, 3 photos puis refus, et le travail n'est jamais lancé une fois le quota atteint", async () => {
  const q = fakeQuota("free", 3);
  let calls = 0;
  const work = async () => { calls += 1; return { ok: true as const, value: 1 }; };
  for (let i = 0; i < 3; i++) assert.ok("quota" in (await withPhotoQuota(q.take, q.giveBack, work)));
  const r = await withPhotoQuota(q.take, q.giveBack, work);
  assert.ok("refused" in r && r.refused.used === 3);
  assert.equal(calls, 3);
});

test("quota : 20 appels simultanés, 100 par mois, jamais plus de 100 appels à Claude", async () => {
  const q = fakeQuota("premium", 100);
  q.s.used = 90;
  let calls = 0;
  const work = async () => { calls += 1; await new Promise((r) => setTimeout(r, 3)); return { ok: true as const, value: 1 }; };
  const all = await Promise.all(Array.from({ length: 20 }, () => withPhotoQuota(q.take, q.giveBack, work)));
  assert.equal(all.filter((r) => "quota" in r).length, 10);
  assert.equal(calls, 10);
  assert.equal(q.s.used, 100);
});

test("messages : compteur « 37/100 ce mois-ci », photos offertes, quota atteint", () => {
  const p: PhotoQuota = { plan: "premium", bucket: "2027-01", used: 37, quota: 100 };
  assert.equal(quotaLine(p), "37/100 ce mois-ci");
  assert.equal(quotaLine({ plan: "free", bucket: "gratuit", used: 1, quota: 3 }), "2 photos offertes sur 3");
  assert.equal(quotaLine({ plan: "free", bucket: "gratuit", used: 2, quota: 3 }), "1 photo offerte sur 3");
  assert.equal(quotaLine({ plan: "free", bucket: "gratuit", used: 3, quota: 3 }), "Photos offertes utilisées");
  assert.match(quotaReachedMessage({ ...p, used: 100 }), /100 photos de janvier\. Elles reviennent le 1er février\. Le scan et la recherche restent disponibles/);
  assert.equal(monthName("2027-12", 1), "janvier");
  assert.match(quotaReachedMessage({ plan: "free", bucket: "gratuit", used: 3, quota: 3 }), /3 photos offertes.*Premium/);
  // sans Premium (quota nul) : pas de compteur, un message « réservé aux membres Premium »
  assert.equal(quotaLine({ plan: "free", bucket: "gratuit", used: 0, quota: 0 }), "");
  assert.match(quotaReachedMessage({ plan: "free", bucket: "gratuit", used: 0, quota: 0 }), /réservé aux membres Premium \(100 photos par mois\)/);
});

test("paiement éteint par défaut : seul « true » l'allume", () => {
  for (const v of [undefined, "", "false", "TRUE", "1", "yes"]) assert.equal(paymentsEnabledFrom(v), false, String(v));
  assert.equal(paymentsEnabledFrom("true"), true);
});

test("modèles : Haiku par défaut, réglages propres à chacun, coût d'après les tokens", () => {
  assert.equal(photoModelFrom(undefined), "claude-haiku-5-5");
  assert.equal(photoModelFrom("gpt"), "claude-haiku-5-5");
  assert.equal(photoModelFrom("claude-opus-5-5"), "claude-opus-5-5");
  assert.deepEqual(photoRequestOptions("claude-haiku-5-5"), { thinking: { type: "disabled" } });
  assert.equal(photoRequestOptions("claude-sonnet-5-5").thinking?.type, "between_tools");
  assert.ok(!("thinking" in photoRequestOptions("claude-opus-5-5")));
  assert.equal(photoCost("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 0 }), 4);
  assert.equal(photoCost("claude-haiku-5-5", { input_tokens: 0, output_tokens: 1_000_000 }), 0.5);
});
