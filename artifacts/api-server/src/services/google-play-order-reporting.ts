import { pgRecordStorePurchase, withReportedPurchaseDevice, type StorePurchase } from "../data/admin-order-events";
import { pgRecordBillingEvent } from "../data/postgres-billing-store";
import { fetchGooglePlayOrder, type ValidationSuccess } from "./iap-verify";

export async function recordVerifiedGoogleOrder(
  order: NonNullable<ValidationSuccess["googleOrder"]>, userId: string | null, plan: string, productId: string, fallbackDate?: Date, headers?: Record<string, unknown>,
  orderKind?: StorePurchase["orderKind"],
) {
  const details = await fetchGooglePlayOrder(order.id);
  if (details && !["PROCESSED", "REFUNDED", "PARTIALLY_REFUNDED", "PENDING_REFUND"].includes(details.state)) return;
  const purchasedAt = details?.orderHistory?.processedEvent?.eventTime || details?.createTime ||
    order.purchasedAt || fallbackDate?.toISOString();
  if (!purchasedAt) return;
  const total = details?.total;
  const currency = typeof total?.currencyCode === "string" && /^[A-Z]{3}$/.test(total.currencyCode) ? total.currencyCode : undefined;
  const value = Number(total?.units ?? 0) + Number(total?.nanos ?? 0) / 1e9;
  const amount = currency && Number.isFinite(value) && value >= 0 ? value : undefined;
  const country = details?.buyerAddress?.buyerCountry;
  const revenue = details?.developerRevenueInBuyerCurrency;
  const proceedsCurrency = typeof revenue?.currencyCode === "string" && /^[A-Z]{3}$/.test(revenue.currencyCode) ? revenue.currencyCode : undefined;
  const proceeds = Number(revenue?.units ?? 0) + Number(revenue?.nanos ?? 0) / 1e9;
  const purchase: StorePurchase = { transactionId: order.id, environment: order.environment, purchasedAt, amount, currency,
    orderKind: orderKind ?? order.orderKind, proceedsCurrency, netProceeds: proceedsCurrency && Number.isFinite(proceeds) ? proceeds : undefined,
    billingCountry: typeof country === "string" && /^[A-Z]{2}$/.test(country) ? country : undefined };
  await pgRecordStorePurchase({
    provider: "google", userId, plan, productId,
    purchase: headers ? withReportedPurchaseDevice(purchase, headers, "android") : purchase,
  });
  const partial = details?.orderHistory?.partialRefundEvents?.filter((event: any) => event.state === "PROCESSED_SUCCESSFULLY").at(-1);
  const refund = details?.orderHistory?.refundEvent;
  const refundAt = new Date(refund?.eventTime || partial?.processTime || 0);
  if (refundAt.getTime() > 0) {
    await pgRecordBillingEvent({
      provider: "google", providerEventId: `order-refund:${order.id}:${refundAt.toISOString()}`,
      userId, plan, eventType: "admin_order_adjustment", status: refund ? "refunded" : "partially_refunded",
      occurredAt: refundAt, payload: { transactionId: order.id },
    });
  }
}
