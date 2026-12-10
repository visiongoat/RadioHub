import { pgRecordBillingEvent } from "../data/postgres-billing-store";
import { pgRecordStorePurchase } from "../data/admin-order-events";
import type { Express, Request } from "express";
import { rateLimit } from "express-rate-limit";
import { subscriptionAccess } from "@workspace/db-shared/subscription-access";
import { findActiveAuthToken } from "../data/auth-token-store";
import { pgApplyHuaweiSubscription, pgGetSubscription } from "../data/postgres-billing-store";
import { huaweiCheckoutPayload, huaweiIapProduct, verifyHuaweiSubscription } from "../services/huawei-iap-verify";
import { PLAN_FEATURES, type PremiumPlan } from "../services/iap-verify";
import { logger } from "../utils/logger";

async function authenticatedUser(req: Request) {
  const authorization = req.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  return (await findActiveAuthToken(authorization.slice(7)))?.userId ?? null;
}

export function registerHuaweiIapRoutes(app: Express) {
  const limit = rateLimit({ windowMs: 60000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
  app.use("/api/iap/huawei", limit, (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  app.post("/api/iap/huawei/prepare", async (req, res) => {
    try {
      const user = await authenticatedUser(req);
      if (!user) return void res.status(401).json({ error: "Sign in to purchase Premium" });
      const productId = req.body?.productId;
      if (!huaweiIapProduct(productId)) return void res.status(400).json({ error: "Unsupported Huawei product" });
      res.json({ payload: huaweiCheckoutPayload(user, productId) });
    } catch {
      res.status(503).json({ error: "Huawei purchase verification is unavailable" });
    }
  });
  app.post("/api/iap/huawei/validate", async (req, res) => {
    try {
      const user = await authenticatedUser(req);
      if (!user) return void res.status(401).json({ error: "Sign in to verify a Huawei purchase" });
      const receipt = await verifyHuaweiSubscription(user, req.body?.data, req.body?.signature);
      if (!receipt) return void res.status(422).json({ error: "Invalid Huawei subscription" });
      const result = await pgApplyHuaweiSubscription(user, receipt);
      if (result === "conflict") return void res.status(409).json({ error: "Purchase belongs to another account" });
      if (receipt.order) await pgRecordStorePurchase({ provider: "huawei", userId: user, plan: receipt.plan,
        productId: receipt.productId, purchase: receipt.order });
      if (receipt.refunded && receipt.order) await pgRecordBillingEvent({
        provider: "huawei", providerEventId: `order-refund:${receipt.order.transactionId}`, userId: user,
        eventType: "admin_order_adjustment", status: "refunded", plan: receipt.plan,
        payload: { transactionId: receipt.order.transactionId, observedAt: receipt.checkedAt },
      });
      if (result !== "active") return void res.status(422).json({ error: "Huawei subscription is inactive" });
      const entitlement = await pgGetSubscription(user);
      const access = subscriptionAccess(entitlement);
      if (!access.active || !entitlement)
        return void res.status(503).json({ error: "Subscription status is being updated" });
      const plan = entitlement.plan as PremiumPlan;
      res.json({ success: true, isActive: true, plan, expiryDate: entitlement.expiresAt,
        features: PLAN_FEATURES[plan] ?? [] });
    } catch {
      logger.error("[IAP] Huawei receipt processing failed");
      res.status(503).json({ error: "Huawei purchase verification is unavailable" });
    }
  });
}
