import { pgApplyAmazonSubscription, pgGetAmazonReceiptProof, pgGetSubscription } from "../data/postgres-billing-store";
import { amazonReceiptIdentity, amazonReceiptVerificationAvailable, parseAmazonProof, verifyAmazonReceipt } from "./amazon-iap-verify";

const refreshes = new Map<string, Promise<Record<string, any> | null>>();
const REFRESH_INTERVAL = 30 * 60 * 1000;

export async function refreshAmazonSubscription(userId: string, subscription: Record<string, any> | null) {
  if (subscription?.platform !== "amazon" || !amazonReceiptVerificationAvailable()) return subscription;
  const receiptIdentity = subscription.originalTransactionId;
  if (typeof receiptIdentity !== "string" || Date.now() - new Date(subscription.lastVerifiedAt || 0).getTime() < REFRESH_INTERVAL) return subscription;
  const pending = refreshes.get(userId);
  if (pending) return pending;
  const job = (async () => {
    const proof = parseAmazonProof(await pgGetAmazonReceiptProof(userId, receiptIdentity));
    if (!proof || amazonReceiptIdentity(proof.receiptId) !== receiptIdentity) return subscription;
    const verified = await verifyAmazonReceipt(proof, userId);
    if (verified.kind === "active" || verified.kind === "expired") {
      await pgApplyAmazonSubscription(userId, receiptIdentity, proof, verified);
      return pgGetSubscription(userId);
    }
    return subscription;
  })().catch(() => subscription).finally(() => refreshes.delete(userId));
  refreshes.set(userId, job);
  return job;
}
