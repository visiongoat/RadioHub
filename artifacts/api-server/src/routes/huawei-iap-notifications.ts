import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { pgRecordStorePurchase } from "../data/admin-order-events";
import { pgApplyHuaweiSubscription, pgRecordBillingEvent, pgGetSubscription } from "../data/postgres-billing-store";
import { getPostgresPool } from "../postgres-runtime";
import { verifiedHuaweiSubscriptionUpdate } from "../services/huawei-iap-verify";

export function registerHuaweiIapNotifications(app: Express) {
  const limit = rateLimit({ windowMs: 60_000, limit: 90, standardHeaders: "draft-7", legacyHeaders: false });
  app.post("/api/webhooks/huawei-iap", limit, async (req, res) => {
    try {
      const update = verifiedHuaweiSubscriptionUpdate(req.body);
      if (!update) return void res.sendStatus(401);
      if (update.kind === "ignored") return void res.sendStatus(200);
      const owner: string | null = (await getPostgresPool().query(`SELECT user_id FROM payment_events
        WHERE provider='huawei' AND provider_event_id=$1 AND event_type='huawei_receipt_claim'`, [update.identity])).rows[0]?.user_id ?? null;
      if (update.kind === "purchase") {
        const { subscription } = update;
        if (owner && !subscription.sandbox) {
          const current = await pgGetSubscription(owner);
          if (current?.platform === "huawei" && current.originalTransactionId === update.identity &&
              new Date(current.expiresAt || 0) <= subscription.expiresAt && subscription.active) {
            await pgApplyHuaweiSubscription(owner, subscription);
          }
        }
        await pgRecordStorePurchase({ provider: "huawei", userId: owner, plan: update.plan,
          productId: update.productId, originalTransactionId: update.identity,
          purchase: subscription.order! });
      } else {
        await pgRecordBillingEvent({
          provider: "huawei", providerEventId: `order-adjustment:${update.orderId}:${update.occurredAt.getTime()}`,
          userId: owner, eventType: "admin_order_adjustment", status: update.refunded ? "refunded" : "revoked",
          plan: update.plan, occurredAt: update.occurredAt,
          payload: { transactionId: update.orderId, originalTransactionId: update.identity,
            productId: update.productId, environment: update.environment },
        });
      }
      res.sendStatus(200);
    } catch { res.sendStatus(503); }
  });
}
