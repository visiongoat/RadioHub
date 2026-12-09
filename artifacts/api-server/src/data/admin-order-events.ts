import { pgRecordBillingEvent, type BillingEvent } from "./postgres-billing-store";

export type StorePurchase = {
  transactionId: string;
  purchasedAt: string;
  environment: "production" | "sandbox";
  amount?: number;
  currency?: string;
  storefront?: string;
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
  if (trial || !transactionId || !Number.isFinite(Date.parse(purchasedAt)) ||
      (amount === 0 && environment === "production")) return null;

  // Separate snapshots for an order without a billed amount and its later
  // enrichment. The read model picks the richest verified record.
  return {
    provider: input.provider, userId: input.userId, plan: input.plan,
    providerEventId: `order:${transactionId}:${amount == null ? "receipt" : "priced"}`,
    eventType: "admin_order_purchase", status: input.purchase.status || (amount == null ? "unpriced" : "paid"),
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
    environment?: string;
    price?: number;
    currency?: string;
    storefront?: string;
    offerDiscountType?: string;
    inAppOwnershipType?: string;
  },
): StorePurchase | undefined {
  const { transactionId, purchaseDate, environment, price, currency } = transaction;
  if (!transactionId || !purchaseDate || !Number.isFinite(new Date(purchaseDate).getTime()) ||
      !["Production", "Sandbox"].includes(environment || "") ||
      transaction.inAppOwnershipType === "FAMILY_SHARED") return undefined;
  const amount = Number.isSafeInteger(price) && price! >= 0 && /^[A-Z]{3}$/.test(currency || "") ? price! / 1000 : undefined;
  return {
    transactionId, purchasedAt: new Date(purchaseDate).toISOString(),
    environment: environment === "Sandbox" ? "sandbox" : "production",
    amount, currency: amount == null ? undefined : currency,
    storefront: /^[A-Z]{3}$/.test(transaction.storefront || "") ? transaction.storefront : undefined,
    trial: transaction.offerDiscountType === "FREE_TRIAL",
  };
}
