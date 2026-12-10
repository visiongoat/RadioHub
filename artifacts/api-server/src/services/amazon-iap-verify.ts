import { createHash } from "node:crypto";
import type { PremiumPlan } from "./iap-verify";

const AMAZON_PREMIUM_PARENT = "megaradio_premium";
const AMAZON_REMOVE_ADS_PARENT = "megaradio_remove_ads";
const TERMS = new Map<string, { parent: string; plan: PremiumPlan }>([
  ["megaradio_premium_monthly1", { parent: AMAZON_PREMIUM_PARENT, plan: "premium_monthly" }],
  ["megaradio_premium_quarterly", { parent: AMAZON_PREMIUM_PARENT, plan: "premium_quarterly" }],
  ["megaradio_premium_yearly", { parent: AMAZON_PREMIUM_PARENT, plan: "premium_yearly" }],
  ["megaradio_remove_ads_yearly1", { parent: AMAZON_REMOVE_ADS_PARENT, plan: "remove_ads" }],
]);

export interface AmazonProof {
  amazonUserId: string;
  receiptId: string;
}

export type AmazonVerification =
  | { kind: "active"; plan: PremiumPlan; sku: string; expiresAt: Date; purchaseDate: Date; freeTrialEndDate?: Date; checkedAt: Date; isTest: boolean }
  | { kind: "expired"; checkedAt: Date; testOnly?: boolean }
  | { kind: "invalid"; checkedAt: Date }
  | { kind: "unavailable"; checkedAt: Date };

function isProviderId(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9=_:+/-]{1,2048}$/.test(value);
}

export function parseAmazonProof(value: unknown): AmazonProof | null {
  if (!value || typeof value !== "object") return null;
  const { amazonUserId, receiptId } = value as Partial<AmazonProof>;
  return isProviderId(amazonUserId) && isProviderId(receiptId) ? { amazonUserId, receiptId } : null;
}

export function amazonReceiptIdentity(receiptId: string): string {
  return "amazon:" + createHash("sha256").update(receiptId).digest("hex");
}

/** A short lease covers active non-renewing receipts with no next billing date. */
const ACTIVE_LEASE_MS = 6 * 60 * 60 * 1000;
function dateMillis(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < 8.64e15 ? value : 0;
}

// LAT uses production RVS. Only named MegaRadio beta accounts may attach
// receipts marked by Amazon as tests. Request data never selects this mode.
export function isAmazonBillingTestAccount(userId: string): boolean {
  return (process.env.AMAZON_IAP_LAT_USER_IDS || "")
    .split(",").some(id => id.trim() !== "" && id.trim() === userId);
}

export function amazonReceiptVerificationAvailable(): boolean {
  return Boolean(process.env.AMAZON_IAP_SHARED_SECRET?.trim() ||
    (process.env.AMAZON_IAP_LAT_SHARED_SECRET?.trim() &&
      (process.env.AMAZON_IAP_LAT_USER_IDS || "").split(",").some(id => id.trim())));
}

export function interpretAmazonReceipt(
  value: Record<string, unknown>, proof: AmazonProof, checkedAt: Date, allowTestReceipt = false, testOnly = false,
): AmazonVerification {
  const now = checkedAt.getTime();
  const sku = typeof value.termSku === "string" ? value.termSku : "";
  const term = TERMS.get(sku);
  const purchaseDate = dateMillis(value.purchaseDate);
  const isTest = value.testTransaction === true || value.betaProduct === true;
  if (value.receiptId !== proof.receiptId || value.productType !== "SUBSCRIPTION" ||
      typeof value.testTransaction !== "boolean" || (isTest && !allowTestReceipt) || (testOnly && !isTest) ||
      !term || value.productId !== term.parent ||
      !purchaseDate || purchaseDate > now) return { kind: "invalid", checkedAt };

  const cancelAt = dateMillis(value.cancelDate);
  if (cancelAt && cancelAt <= now) return { kind: "expired", checkedAt, ...(testOnly && { testOnly }) };
  if (value.cancelDate !== null && !cancelAt) return { kind: "invalid", checkedAt };
  const paidThrough = Math.max(dateMillis(value.renewalDate), dateMillis(value.gracePeriodEndDate));
  const expiresAt = Math.min(cancelAt || Infinity, paidThrough > now ? paidThrough : now + ACTIVE_LEASE_MS);
  const trialEnd = dateMillis(value.freeTrialEndDate);
  return { kind: "active", plan: term.plan, sku, checkedAt, expiresAt: new Date(expiresAt),
    purchaseDate: new Date(purchaseDate), ...(trialEnd && { freeTrialEndDate: new Date(trialEnd) }), isTest };
}

export async function verifyAmazonReceipt(proof: AmazonProof, userId: string, signedTestNotification = false): Promise<AmazonVerification> {
  const checkedAt = new Date();
  const allowTestReceipt = signedTestNotification || isAmazonBillingTestAccount(userId);
  const productionSecret = process.env.AMAZON_IAP_SHARED_SECRET?.trim();
  const testOnly = signedTestNotification || !productionSecret;
  const latSecret = allowTestReceipt ? process.env.AMAZON_IAP_LAT_SHARED_SECRET?.trim() : undefined;
  const secret = signedTestNotification ? latSecret || productionSecret : productionSecret || latSecret;
  if (!secret) return { kind: "unavailable", checkedAt };
  const url = `https://appstore-sdk.amazon.com/version/1.0/verifyReceiptId/developer/${encodeURIComponent(secret)}` +
    `/user/${encodeURIComponent(proof.amazonUserId)}/receiptId/${encodeURIComponent(proof.receiptId)}`;
  try {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (response.status === 410) return { kind: "expired", checkedAt, ...(testOnly && { testOnly }) };
    if ([400, 497].includes(response.status)) return { kind: "invalid", checkedAt };
    if (!response.ok) return { kind: "unavailable", checkedAt };
    const body: unknown = await response.json();
    if (!body || typeof body !== "object") return { kind: "unavailable", checkedAt };
    return interpretAmazonReceipt(body as Record<string, unknown>, proof, checkedAt, allowTestReceipt, testOnly);
  } catch {
    // The URL contains credentials. Never log the fetch error or URL.
    return { kind: "unavailable", checkedAt };
  }
}
