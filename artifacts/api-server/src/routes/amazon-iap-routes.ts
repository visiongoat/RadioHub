import { loginDevice } from "../auth/admin-device-history";
import { pgRecordStorePurchase } from "../data/admin-order-events";
import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { findActiveAuthToken } from "../data/auth-token-store";
import { pgApplyAmazonSubscription, pgFindAmazonReceiptOwner } from "../data/postgres-billing-store";
import { amazonReceiptIdentity, amazonReceiptVerificationAvailable, parseAmazonProof, verifyAmazonReceipt } from "../services/amazon-iap-verify";
import { logger } from "../utils/logger";

export function registerAmazonIapRoutes(app: Express) {
  const receiptLimit = rateLimit({ windowMs: 60_000, limit: 45, standardHeaders: "draft-7", legacyHeaders: false });
  app.get("/api/iap/amazon/status", receiptLimit, (req, res) => {
    res.set("Cache-Control", "no-store");
    res.status(amazonReceiptVerificationAvailable() ? 204 : 503).end();
  });
  app.post("/api/iap/amazon/validate", receiptLimit, async (req, res) => {
    try {
      const auth = req.get("Authorization");
      const token = auth?.startsWith("Bearer ") ? await findActiveAuthToken(auth.slice(7)) : null;
      if (!token) return void res.status(401).json({ error: "Sign in to verify an Amazon purchase" });
      const proof = parseAmazonProof(req.body);
      if (!proof || typeof req.body.claim !== "boolean") return void res.status(400).json({ error: "Invalid Amazon receipt request" });
      const receiptIdentity = amazonReceiptIdentity(proof.receiptId);
      const owner = await pgFindAmazonReceiptOwner(receiptIdentity);
      if (owner && owner !== token.userId) return void res.status(409).json({ error: "Purchase belongs to another MegaRadio account" });
      if (req.body.claim === false && !owner) return void res.status(404).json({ error: "Purchase has not been linked" });

      const verified = await verifyAmazonReceipt(proof, token.userId);
      if (verified.kind === "unavailable") return void res.status(503).json({ error: "Amazon verification unavailable" });
      if (verified.kind === "invalid") return void res.status(422).json({ error: "Invalid Amazon purchase" });
      if (verified.kind === "expired" && !owner) return void res.status(422).json({ error: "Expired Amazon purchase" });

      const result = await pgApplyAmazonSubscription(token.userId, receiptIdentity, proof, verified);
      if (result === "conflict") return void res.status(409).json({ error: "Purchase belongs to another MegaRadio account" });
      if (verified.kind !== "active" || result === "inactive") return void res.status(422).json({ error: "Expired Amazon purchase" });
      const device = loginDevice(req.headers, token.deviceType);
      const age = Date.now() - verified.purchaseDate.getTime();
      if (req.body.claim && age >= 0 && age <= 5 * 60_000 && (device === "firetv" || device === "androidtv")) {
        await pgRecordStorePurchase({
          provider: "amazon", userId: token.userId, plan: verified.plan, productId: verified.sku,
          originalTransactionId: receiptIdentity,
          purchase: { transactionId: receiptIdentity, purchasedAt: verified.purchaseDate.toISOString(),
            environment: verified.isTest ? "sandbox" : "production", purchaseDevice: "firetv",
            trial: !!verified.freeTrialEndDate && verified.freeTrialEndDate > verified.purchaseDate },
        });
      }
      res.json({ ok: true, plan: verified.plan, validUntil: verified.expiresAt.toISOString() });
    } catch {
      logger.error("[IAP] Amazon receipt processing failed");
      res.status(503).json({ error: "Could not save verified Amazon purchase" });
    }
  });
}
