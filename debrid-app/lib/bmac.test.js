import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { applyBmacEvent, planForBmac, verifyBmacSignature } from "./bmac.js";
import { isValidPaidKey } from "./paid-keys.js";

const NOW = Date.parse("2026-11-29T00:00:00.000Z");
const PERIOD_END = Math.floor(Date.parse("2026-12-29T00:00:00.000Z") / 1000);

function db() {
  return new DatabaseSync(":memory:");
}

function sign(body, secret) {
  return createHmac("sha256", secret).update(body).digest("hex");
}

test("signature matches the raw body and rejects a different body", () => {
  const raw = '{"event_id":1,"type":"membership.started"}';
  const secret = "test-secret";
  assert.equal(verifyBmacSignature(raw, secret, sign(raw, secret)), true);
  assert.equal(verifyBmacSignature(raw + " ", secret, sign(raw, secret)), false);
  assert.equal(verifyBmacSignature(raw, secret, ""), false);
});

test("membership start issues one monthly key and a retry reuses it", () => {
  const database = db();
  const event = {
    type: "membership.started",
    data: {
      id: 10,
      psp_id: "sub_monthly",
      status: "active",
      duration_type: "month",
      amount: 1.99,
      supporter_email: "member@example.com",
      current_period_end: PERIOD_END,
    },
  };
  const first = applyBmacEvent(database, event, NOW);
  const second = applyBmacEvent(database, event, NOW);
  assert.equal(first.action, "issued");
  assert.equal(first.plan, "monthly");
  assert.equal(second.action, "extended");
  assert.equal(second.key, first.key);
  assert.equal(isValidPaidKey(first.key, database), true);
  assert.equal(database.prepare("SELECT COUNT(*) c FROM paid_keys").get().c, 1);
});

test("a renewal extends the same key and cancellation keeps access until the period ends", () => {
  const database = db();
  const started = {
    type: "membership.started",
    data: { psp_id: "sub_renew", status: "active", duration_type: "month", current_period_end: PERIOD_END },
  };
  const issued = applyBmacEvent(database, started, NOW);
  const laterEnd = Math.floor(Date.parse("2027-01-29T00:00:00.000Z") / 1000);
  const renewed = applyBmacEvent(
    database,
    { type: "membership.updated", data: { psp_id: "sub_renew", status: "active", current_period_end: laterEnd } },
    NOW,
  );
  assert.equal(renewed.key, issued.key);
  const until = database.prepare("SELECT expires_at FROM paid_keys WHERE key = ?").get(issued.key).expires_at;
  assert.equal(until, "2027-01-29T00:00:00.000Z");

  applyBmacEvent(
    database,
    {
      type: "membership.cancelled",
      data: { psp_id: "sub_renew", status: "canceled", current_period_end: laterEnd },
    },
    NOW,
  );
  assert.equal(
    database.prepare("SELECT expires_at FROM paid_keys WHERE key = ?").get(issued.key).expires_at,
    "2027-01-29T00:00:00.000Z",
  );
  assert.equal(isValidPaidKey(issued.key, database), true);

  const ended = applyBmacEvent(
    database,
    {
      type: "membership.cancelled",
      data: { psp_id: "sub_old", status: "canceled", current_period_end: Math.floor(Date.parse("2020-01-01T00:00:00.000Z") / 1000) },
    },
    NOW,
  );
  assert.equal(ended.action, "ignored");
  const stale = applyBmacEvent(
    database,
    { type: "membership.started", data: { psp_id: "sub_old", status: "active", current_period_end: PERIOD_END } },
    NOW,
  );
  applyBmacEvent(
    database,
    {
      type: "membership.cancelled",
      data: { psp_id: "sub_old", status: "canceled", current_period_end: Math.floor(Date.parse("2020-01-01T00:00:00.000Z") / 1000) },
    },
    NOW,
  );
  assert.equal(isValidPaidKey(stale.key, database), false);
});

test("pausing stops the key and a later active update restores it", () => {
  const database = db();
  const issued = applyBmacEvent(
    database,
    { type: "membership.started", data: { psp_id: "sub_pause", status: "active", current_period_end: PERIOD_END } },
    NOW,
  );
  applyBmacEvent(database, { type: "membership.paused", data: { psp_id: "sub_pause", status: "paused" } }, NOW);
  assert.equal(isValidPaidKey(issued.key, database), false);
  applyBmacEvent(
    database,
    { type: "membership.updated", data: { psp_id: "sub_pause", status: "active", current_period_end: PERIOD_END } },
    NOW,
  );
  assert.equal(isValidPaidKey(issued.key, database), true);
});

test("a lifetime extra is issued once and a refund expires it", () => {
  const database = db();
  const event = {
    type: "extra_purchase.created",
    data: {
      transaction_id: "pi_life",
      status: "succeeded",
      amount: 49,
      extras: [{ title: "Lifetime", amount: 49, quantity: 1 }],
      supporter_email: "life@example.com",
    },
  };
  const issued = applyBmacEvent(database, event, NOW);
  assert.equal(issued.plan, "lifetime");
  assert.equal(database.prepare("SELECT expires_at FROM paid_keys WHERE key = ?").get(issued.key).expires_at, null);
  assert.equal(isValidPaidKey(issued.key, database), true);
  applyBmacEvent(database, { type: "extra_purchase.refunded", data: { transaction_id: "pi_life", status: "refunded" } }, NOW);
  assert.equal(isValidPaidKey(issued.key, database), false);
});

test("a plain coffee does not mint a key", () => {
  const database = db();
  const result = applyBmacEvent(
    database,
    { type: "donation.created", data: { transaction_id: "pi_tip", status: "succeeded", amount: 5, message: "thanks" } },
    NOW,
  );
  assert.equal(result.action, "ignored");
  assert.equal(planForBmac("donation.created", { amount: 5, message: "thanks" }), "");
  assert.equal(planForBmac("extra_purchase.created", { amount: 1.99, extras: [{ title: "Monthly" }] }), "monthly");
});
