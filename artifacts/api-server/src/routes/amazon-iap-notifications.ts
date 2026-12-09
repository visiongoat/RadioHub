import express, { type Express } from "express";
import { rateLimit } from "express-rate-limit";
import { requireAdmin } from "../middleware/auth";
import { getPostgresPool } from "../postgres-runtime";
import { pgApplyAmazonSubscription, pgFindAmazonReceiptOwner, pgRecordBillingEvent } from "../data/postgres-billing-store";
import { pgRecordStorePurchase } from "../data/admin-order-events";
import { amazonReceiptIdentity, parseAmazonProof, verifyAmazonReceipt } from "../services/amazon-iap-verify";
import { verifyAmazonSns } from "../services/amazon-sns-verification";

const callback = "/api/webhooks/amazon-appstore";
const stateKey = "amazon_iap_rtn_setup";
const purchases = new Set(["SUBSCRIPTION_PURCHASED", "SUBSCRIPTION_RENEWED", "SUBSCRIPTION_CONVERTED_FREE_TRIAL_TO_PAID", "SUBSCRIPTION_MODIFIED_IMMEDIATE"]);

export function registerAmazonIapNotifications(app: Express) {
  const limit = rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: "draft-7", legacyHeaders: false });
  app.post(callback, limit, express.text({ type: "text/plain", limit: "64kb" }), async (req, res) => {
    try {
      let envelope = req.body;
      if (typeof envelope === "string") {
        try { envelope = JSON.parse(envelope); } catch { return void res.sendStatus(400); }
      }
      if (!envelope || typeof envelope !== "object") return void res.sendStatus(400);
      const topic = process.env.AMAZON_IAP_RTN_TOPIC_ARN;
      if ((envelope.Type === "Notification" && !topic) || (topic && envelope.TopicArn !== topic)) return void res.sendStatus(403);
      if (!await verifyAmazonSns(envelope)) return void res.sendStatus(401);
      if (envelope.Type === "SubscriptionConfirmation") {
        if (typeof envelope.Token !== "string" || !/^[a-zA-Z0-9+/=_-]{30,2048}$/.test(envelope.Token)) return void res.sendStatus(400);
        await getPostgresPool().query(`INSERT INTO runtime_app_state(key,value) VALUES($1,$2)
          ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value`, [stateKey, JSON.stringify({
          topic: envelope.TopicArn, token: envelope.Token, expires: Date.parse(envelope.Timestamp) + 48 * 3600_000,
        })]);
        return void res.sendStatus(200);
      }
      let notice;
      try { notice = JSON.parse(envelope.Message); } catch { return void res.sendStatus(400); }
      if (notice?.appPackageName !== (process.env.AMAZON_IAP_PACKAGE || "com.megaradio") ||
        typeof notice.notificationType !== "string" || !notice.notificationType.startsWith("SUBSCRIPTION_")) return void res.sendStatus(200);
      const proof = parseAmazonProof({ amazonUserId: notice.appUserId, receiptId: notice.receiptId });
      const time = new Date(notice.timestamp);
      if (!proof || !Number.isSafeInteger(notice.timestamp) || !Number.isFinite(time.getTime())) return void res.sendStatus(400);
      const receiptId = amazonReceiptIdentity(proof.receiptId);
      const owner = await pgFindAmazonReceiptOwner(receiptId);
      const verified = await verifyAmazonReceipt(proof, owner || "", notice.betaProductTransaction === true);
      if (verified.kind === "unavailable") return void res.sendStatus(503);
      if (verified.kind === "invalid") return void res.sendStatus(200);
      if (owner) await pgApplyAmazonSubscription(owner, receiptId, proof, verified);
      if (verified.kind === "active" && purchases.has(notice.notificationType)) {
        const original = notice.notificationType === "SUBSCRIPTION_PURCHASED" || notice.notificationType === "SUBSCRIPTION_MODIFIED_IMMEDIATE";
        if (!original || !verified.freeTrialEndDate || verified.freeTrialEndDate <= verified.purchaseDate) {
          await pgRecordStorePurchase({
            provider: "amazon", userId: owner, plan: verified.plan, productId: verified.sku, originalTransactionId: receiptId,
            purchase: { transactionId: original ? receiptId : `${receiptId}:${time.getTime()}`,
              purchasedAt: (original ? verified.purchaseDate : time).toISOString(),
              environment: verified.isTest ? "sandbox" : "production", status: "paid" },
          });
        }
      }
      const previous = parseAmazonProof({ amazonUserId: notice.appUserId, receiptId: notice.relatedReceipts?.cancelledReceiptId });
      if (notice.notificationType === "SUBSCRIPTION_MODIFIED_IMMEDIATE" && previous) {
        const transactionId = amazonReceiptIdentity(previous.receiptId);
        await pgRecordBillingEvent({
          provider: "amazon", providerEventId: `rtn-refund:${envelope.MessageId}`,
          userId: await pgFindAmazonReceiptOwner(transactionId), eventType: "admin_order_adjustment",
          status: "partially_refunded", occurredAt: time, payload: { transactionId },
        });
      }
      res.sendStatus(200);
    } catch {
      res.sendStatus(503);
    }
  });
  app.get("/api/admin/orders/amazon-setup", requireAdmin, async (_req, res) => {
    try {
      const row = (await getPostgresPool().query("SELECT value FROM runtime_app_state WHERE key=$1", [stateKey])).rows[0];
      const pending = row?.value;
      res.json({ configured: Boolean(process.env.AMAZON_IAP_RTN_TOPIC_ARN),
        pending: pending?.expires > Date.now() && !process.env.AMAZON_IAP_RTN_TOPIC_ARN ? pending : null });
    } catch { res.sendStatus(503); }
  });
}
