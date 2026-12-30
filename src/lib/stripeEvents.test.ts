import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { subscriptionRef, subscriptionState, verifyStripeSignature } from "./stripeEvents";

const SECRET = "whsec_test_factice";
const sign = (payload: string, t: number, secret = SECRET) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;

test("webhook simulé : signature valide acceptée, falsifiée, périmée ou absente refusée", () => {
  const body = JSON.stringify({ type: "customer.subscription.updated", data: { object: { id: "sub_1" } } });
  const now = 1_800_000_000;
  assert.equal(verifyStripeSignature(body, sign(body, now), SECRET, now), true);
  assert.equal(verifyStripeSignature(body, `${sign(body, now)},v1=deadbeef`, SECRET, now), true); // plusieurs v1 (rotation de secret)
  assert.equal(verifyStripeSignature(body + " ", sign(body, now), SECRET, now), false); // corps modifié
  assert.equal(verifyStripeSignature(body, sign(body, now, "whsec_autre"), SECRET, now), false); // autre secret
  assert.equal(verifyStripeSignature(body, sign(body, now - 301), SECRET, now), false); // rejeu après 5 minutes
  assert.equal(verifyStripeSignature(body, null, SECRET, now), false);
  assert.equal(verifyStripeSignature(body, "t=abc,v1=", SECRET, now), false);
  assert.equal(verifyStripeSignature(body, sign(body, now), "", now), false);
});

test("webhook simulé : actif → Premium, échec de paiement ou fin → gratuit", () => {
  const base = { id: "sub_1", customer: "cus_1", metadata: { user_id: "u-1" } };
  const active = subscriptionState({ ...base, status: "active", items: { data: [{ current_period_end: 1_800_000_000 }] } });
  assert.deepEqual(active, { customer: "cus_1", subscription: "sub_1", userId: "u-1", premium: true, status: "active", periodEnd: new Date(1_800_000_000_000).toISOString() });
  assert.equal(subscriptionState({ ...base, status: "trialing", current_period_end: 1 }).premium, true);
  for (const status of ["past_due", "unpaid", "canceled", "incomplete", "incomplete_expired", "paused"])
    assert.equal(subscriptionState({ ...base, status }).premium, false, status);
  assert.equal(subscriptionState({ ...base, status: "nouveau_statut" }).status, "incomplete");
  assert.equal(subscriptionState({ ...base, customer: { id: "cus_2" }, status: "active", metadata: {} }).customer, "cus_2");
  assert.equal(subscriptionState({ ...base, status: "active", metadata: {} }).userId, null);
});

test("webhook simulé : abonnement et lecteur retrouvés dans chaque type d'événement", () => {
  assert.deepEqual(subscriptionRef({ type: "checkout.session.completed", data: { object: { subscription: "sub_1", client_reference_id: "u-1" } } }), { subscription: "sub_1", userId: "u-1" });
  assert.deepEqual(subscriptionRef({ type: "customer.subscription.deleted", data: { object: { id: "sub_2" } } }), { subscription: "sub_2", userId: null });
  assert.deepEqual(subscriptionRef({ type: "invoice.payment_failed", data: { object: { subscription: { id: "sub_3" } } } }), { subscription: "sub_3", userId: null });
  assert.deepEqual(subscriptionRef({ type: "invoice.payment_failed", data: { object: { parent: { subscription_details: { subscription: "sub_4" } } } } }), { subscription: "sub_4", userId: null });
  assert.deepEqual(subscriptionRef({ type: "charge.refunded", data: { object: {} } }), { subscription: null, userId: null });
});
