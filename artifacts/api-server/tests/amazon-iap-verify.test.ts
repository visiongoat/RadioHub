import test from "node:test";
import assert from "node:assert/strict";
import { amazonReceiptIdentity, interpretAmazonReceipt, parseAmazonProof } from "../src/services/amazon-iap-verify";

const proof = { amazonUserId: "test-user=", receiptId: "test-receipt=:3:11" };
const now = new Date("2026-11-25T12:00:00Z");
const renewal = new Date("2027-02-25T12:00:00Z");
const subscription = {
  receiptId: proof.receiptId,
  productId: "megaradio_premium",
  termSku: "megaradio_premium_quarterly",
  testTransaction: false,
  productType: "SUBSCRIPTION",
  purchaseDate: now.getTime() - 60_000,
  renewalDate: renewal.getTime(),
  cancelDate: null,
};

test("Amazon confirms the actual paid child term rather than a client plan", () => {
  const verified = interpretAmazonReceipt(subscription, proof, now);
  assert.equal(verified.kind, "active");
  if (verified.kind !== "active") return;
  assert.equal(verified.plan, "premium_quarterly");
  assert.equal(verified.expiresAt.toISOString(), renewal.toISOString());
  assert.equal(interpretAmazonReceipt({ ...subscription, productId: "megaradio_remove_ads" }, proof, now).kind, "invalid");
  assert.equal(interpretAmazonReceipt({ ...subscription, termSku: "megaradio_premium_lifetime" }, proof, now).kind, "invalid");
});

test("Amazon sandbox receipts, substitutions and completed cancellations grant nothing", () => {
  assert.equal(interpretAmazonReceipt({ ...subscription, testTransaction: true }, proof, now).kind, "invalid");
  assert.equal(interpretAmazonReceipt({ ...subscription, receiptId: "other-receipt" }, proof, now).kind, "invalid");
  assert.equal(interpretAmazonReceipt({ ...subscription, cancelDate: now.getTime() }, proof, now).kind, "expired");
  assert.equal(parseAmazonProof({ ...proof, receiptId: "broken?query" }), null);
  assert.deepEqual(parseAmazonProof(proof), proof);
  assert.match(amazonReceiptIdentity(proof.receiptId), /^amazon:[a-f0-9]{64}$/);
});

test("Amazon cancellation date caps an active subscription without a next payment", () => {
  const expiresAt = new Date(now.getTime() + 60_000);
  const verified = interpretAmazonReceipt({ ...subscription, renewalDate: null, cancelDate: expiresAt.getTime() }, proof, now);
  assert.equal(verified.kind, "active");
  if (verified.kind === "active") assert.equal(verified.expiresAt.getTime(), expiresAt.getTime());
});
