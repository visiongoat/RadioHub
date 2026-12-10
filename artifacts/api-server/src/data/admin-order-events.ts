import { loginDevice } from "../auth/admin-device-history";
import { pgRecordBillingEvent, type BillingEvent } from "./postgres-billing-store";

export type StorePurchase = {
  transactionId: string;
  purchasedAt: string;
  environment: "production" | "sandbox";
  amount?: number;
  currency?: string;
  storefront?: string;
  billingCountry?: string;
  purchaseDevice?: string;
  paymentMethod?: string;
  subscriptionStartedAt?: string;
  periodEndsAt?: string;
  transactionReason?: "PURCHASE" | "RENEWAL";
  orderKind?: "initial" | "renewal" | "plan_change" | "one_time";
  netProceeds?: number;
  proceedsCurrency?: string;
  familyShared?: boolean;
  trial?: boolean;
  status?: "paid" | "unpriced";
};

export function orderPurchaseEvent(input: {
  provider: BillingEvent["provider"];
  userId?: string | null;
  plan: string;
  productId: string;
  originalTransactionId?: string;
  purchase: StorePurchase;
}): BillingEvent | null {
  const { transactionId, purchasedAt, environment, trial, amount } = input.purchase;
  if (!transactionId || !Number.isFinite(Date.parse(purchasedAt)) || input.purchase.familyShared ||
      (trial && input.provider !== "apple") || (amount === 0 && !trial && environment === "production")) return null;

  // Separate snapshots for an order without a billed amount and its later
  // enrichment. The read model picks the richest verified record.
  return {
    provider: input.provider, userId: input.userId, plan: input.plan,
    providerEventId: `order:${transactionId}:${trial ? "trial" : amount == null ? "receipt" : "priced"}`,
    eventType: "admin_order_purchase", status: trial ? "trial" : input.purchase.status || (amount == null ? "unpriced" : "paid"),
    occurredAt: new Date(purchasedAt),
    currency: input.purchase.currency,
    payload: { ...input.purchase, originalTransactionId: input.originalTransactionId, productId: input.productId },
  };
}

export async function pgRecordStorePurchase(input: Parameters<typeof orderPurchaseEvent>[0]) {
  const event = orderPurchaseEvent(input);
  if (event) await pgRecordBillingEvent(event);
}

export function appleStorePurchase(
  transaction: {
    transactionId?: string;
    purchaseDate?: number;
    originalPurchaseDate?: number;
    expiresDate?: number;
    environment?: string;
    price?: number;
    currency?: string;
    storefront?: string;
    offerDiscountType?: string;
    inAppOwnershipType?: string;
    transactionReason?: string;
  },
): StorePurchase | undefined {
  const { transactionId, purchaseDate, environment, price, currency } = transaction;
  if (!transactionId || !purchaseDate || !Number.isFinite(new Date(purchaseDate).getTime()) ||
      !["Production", "Sandbox"].includes(environment || "") ||
      transaction.inAppOwnershipType === "FAMILY_SHARED") return undefined;
  const amount = Number.isSafeInteger(price) && price! >= 0 && /^[A-Z]{3}$/.test(currency || "") ? price! / 1000 : undefined;
  const date = (value?: number) => value && Number.isFinite(new Date(value).getTime()) ? new Date(value).toISOString() : undefined;
  return {
    transactionId, purchasedAt: new Date(purchaseDate).toISOString(),
    environment: environment === "Sandbox" ? "sandbox" : "production",
    amount, currency: amount == null ? undefined : currency,
    subscriptionStartedAt: date(transaction.originalPurchaseDate),
    periodEndsAt: date(transaction.expiresDate),
    transactionReason: transaction.transactionReason === "PURCHASE" || transaction.transactionReason === "RENEWAL"
      ? transaction.transactionReason : undefined,
    storefront: /^[A-Z]{3}$/.test(transaction.storefront || "") ? transaction.storefront : undefined,
    trial: transaction.offerDiscountType === "FREE_TRIAL",
  };
}

export function withReportedPurchaseDevice(
  purchase: StorePurchase, headers: Record<string, unknown>, platform: string,
): StorePurchase {
  const age = Date.now() - Date.parse(purchase.purchasedAt);
  if (age < -60_000 || age > 5 * 60_000) return purchase;
  const device = loginDevice(headers, platform === "tvos" ? "tv" : undefined, platform);
  const supported = platform === "android"
    ? ["android", "android-tablet", "androidtv"]
    : ["ios", "ipad", "iphone", "macos", "tvos"];
  return device && supported.includes(device) ? { ...purchase, purchaseDevice: device } : purchase;
}
