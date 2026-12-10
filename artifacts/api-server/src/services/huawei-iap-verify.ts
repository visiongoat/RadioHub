import { constants, createHash, createHmac, createPublicKey, timingSafeEqual, verify, type KeyObject } from "node:crypto";
import { PRODUCT_TO_PLAN } from "./iap-verify";

const TOKEN_URL = "https://oauth-login.cloud.huawei.com/oauth2/v3/token";
const SUBSCRIPTION_URL = "https://subscr-at-dre.iap.dbankcloud.com/sub/applications/v2/purchases/get";
const PACKAGE_NAME = "com.megaradio";
const TEST_USERS = () => new Set((process.env.HUAWEI_IAP_TEST_USERS || "").split(",").map(value => value.trim()));
let cachedToken: { value: string; validUntil: number } | undefined;
let tokenRequest: Promise<string> | undefined;

export function huaweiIapProduct(value: unknown): value is string {
  return typeof value === "string" && Object.hasOwn(PRODUCT_TO_PLAN, value) &&
    value !== "megaradio_premium_lifetime";
}

function config() {
  const { HUAWEI_IAP_CLIENT_ID: clientId, HUAWEI_IAP_CLIENT_SECRET: secret,
    HUAWEI_IAP_PUBLIC_KEY: publicKey, HUAWEI_IAP_APP_ID: appId } = process.env;
  if (!clientId || !secret || !publicKey || !appId) throw new Error("Huawei IAP is not configured");
  return { clientId, secret, publicKey: createPublicKey({
    key: Buffer.from(publicKey, "base64"), type: "spki", format: "der",
  }), appId };
}

export function huaweiCheckoutPayload(userId: string, productId: string): string {
  return createHmac("sha256", config().secret).update(`megaradio:huawei:${userId}:${productId}`).digest("hex");
}

function signedHuaweiJson(data: unknown, signature: unknown, key: KeyObject) {
  if (typeof data !== "string" || data.length > 65536 || typeof signature !== "string" ||
      signature.length > 2048 || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature)) return null;
  const bytes = Buffer.from(signature, "base64");
  const signed = verify("sha256", Buffer.from(data), key, bytes) ||
    verify("sha256", Buffer.from(data), {
      key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_AUTO,
    }, bytes);
  if (!signed) return null;
  try { return JSON.parse(data); } catch { return null; }
}

function verifiedDetails(data: unknown, signature: unknown, key: KeyObject) {
  const receipt = signedHuaweiJson(data, signature, key);
  if (!receipt || typeof receipt !== "object" || !huaweiIapProduct(receipt.productId) ||
      typeof receipt.subscriptionId !== "string" || !receipt.subscriptionId || receipt.subscriptionId.length > 256 ||
      typeof receipt.purchaseToken !== "string" || !receipt.purchaseToken || receipt.purchaseToken.length > 2048 ||
      receipt.packageName !== PACKAGE_NAME) return null;
  return receipt;
}

async function accessToken(settings: ReturnType<typeof config>): Promise<string> {
  if (cachedToken && cachedToken.validUntil > Date.now()) return cachedToken.value;
  if (!tokenRequest) {
    tokenRequest = (async () => {
      const response = await fetch(TOKEN_URL, {
        method: "POST",
        body: new URLSearchParams({ grant_type: "client_credentials",
          client_id: settings.clientId, client_secret: settings.secret }),
        signal: AbortSignal.timeout(7000), redirect: "error",
      });
      if (!response.ok) throw new Error("Huawei app access token unavailable");
      const token = await response.json() as { access_token?: string; expires_in?: number };
      if (!token.access_token || !Number.isFinite(token.expires_in)) throw new Error("Invalid Huawei token response");
      cachedToken = { value: token.access_token, validUntil: Date.now() + Math.max(0, token.expires_in! - 60) * 1000 };
      return token.access_token;
    })().finally(() => { tokenRequest = undefined; });
  }
  return tokenRequest;
}

export async function verifyHuaweiSubscription(userId: string, data: unknown, signature: unknown) {
  const settings = config();
  const receipt = verifiedDetails(data, signature, settings.publicKey);
  if (!receipt || String(receipt.applicationId) !== settings.appId ||
      receipt.kind !== 2 || receipt.purchaseState !== 0 ||
      typeof receipt.developerPayload !== "string" || !/^[a-f0-9]{64}$/.test(receipt.developerPayload)) return null;
  const expected = huaweiCheckoutPayload(userId, receipt.productId);
  if (!timingSafeEqual(Buffer.from(receipt.developerPayload), Buffer.from(expected))) return null;
  const token = await accessToken(settings);
  const response = await fetch(SUBSCRIPTION_URL, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
    headers: {
      Authorization: `Basic ${Buffer.from(`APPAT:${token}`).toString("base64")}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({ subscriptionId: receipt.subscriptionId, purchaseToken: receipt.purchaseToken }),
  });
  if (!response.ok) throw new Error("Huawei subscription endpoint unavailable");
  const result = await response.json() as { responseCode?: string; inappPurchaseData?: string; dataSignature?: string };
  if (String(result.responseCode) !== "0") throw new Error("Huawei subscription verification unavailable");
  const current = verifiedDetails(result.inappPurchaseData, result.dataSignature, settings.publicKey);
  if (!current || String(current.applicationId) !== settings.appId ||
      current.subscriptionId !== receipt.subscriptionId || current.purchaseToken !== receipt.purchaseToken ||
      current.productId !== receipt.productId || current.purchaseType !== receipt.purchaseType ||
      current.kind !== 2 || typeof current.subIsvalid !== "boolean" ||
      !Number.isSafeInteger(current.expirationDate) || !Number.isSafeInteger(current.oriPurchaseTime)) return null;
  // Compare signed price and currency when the store is reporting the same order.
  if (receipt.orderId === current.orderId && (receipt.price !== current.price || receipt.currency !== current.currency)) return null;
  const sandbox = current.purchaseType === 0;
  if (sandbox && !TEST_USERS().has(userId)) return null;
  return normalizeHuaweiSubscription(current);
}

function normalizeHuaweiSubscription(current: any) {
  const sandbox = current.purchaseType === 0;
  const expiresAt = new Date(current.expirationDate);
  const startedAt = new Date(current.oriPurchaseTime);
  if (!Number.isFinite(expiresAt.getTime()) || !Number.isFinite(startedAt.getTime())) return null;
  const purchaseTime = new Date(Number(current.purchaseTime));
  const orderCurrency = typeof current.currency === "string" && /^[A-Z]{3}$/.test(current.currency) ? current.currency : undefined;
  const order = [0, 2].includes(current.purchaseState) && typeof current.orderId === "string" && current.orderId &&
    purchaseTime.getTime() > 0 
    ? { transactionId: current.orderId, purchasedAt: purchaseTime.toISOString(),
        environment: sandbox ? "sandbox" as const : "production" as const, amount: orderCurrency && Number.isSafeInteger(current.price) && current.price >= 0 ? current.price / 100 : undefined, currency: orderCurrency,
        billingCountry: typeof current.country === "string" && /^[A-Z]{2}$/.test(current.country) ? current.country : undefined }
    : undefined;
  return {
    order,
    refunded: current.purchaseState === 2,
    identity: createHash("sha256").update(current.subscriptionId).digest("hex"),
    plan: PRODUCT_TO_PLAN[current.productId], productId: current.productId, sandbox, expiresAt, startedAt,
    checkedAt: new Date(), active: current.subIsvalid && current.purchaseState === 0 && expiresAt.getTime() > Date.now(),
    autoRenewing: current.autoRenewing === true,
  };
}

export type HuaweiSubscription = NonNullable<Awaited<ReturnType<typeof verifyHuaweiSubscription>>>;


export function verifiedHuaweiSubscriptionUpdate(body: any) {
  const settings = config();
  const sub = body?.subNotification;
  if (body?.version !== "v2" || body.eventType !== "SUBSCRIPTION" ||
      String(body.applicationId) !== settings.appId || sub?.version !== "v2") return null;
  const notice = signedHuaweiJson(sub.statusUpdateNotification, sub.notificationSignature, settings.publicKey);
  if (!notice || !huaweiIapProduct(notice.productId) ||
      (notice.applicationId != null && String(notice.applicationId) !== settings.appId) ||
      !["PROD", "Sandbox"].includes(notice.environment) ||
      typeof notice.subscriptionId !== "string" || !notice.subscriptionId || notice.subscriptionId.length > 256 ||
      typeof notice.purchaseToken !== "string" || !notice.purchaseToken || notice.purchaseToken.length > 2048 ||
      !Number.isInteger(notice.notificationType)) return null;
  const identity = createHash("sha256").update(notice.subscriptionId).digest("hex");
  const environment = notice.environment === "Sandbox" ? "sandbox" : "production";
  const plan = PRODUCT_TO_PLAN[notice.productId];
  const orderId = typeof notice.orderId === "string" && notice.orderId.length <= 256 ? notice.orderId : null;
  if (notice.notificationType === 1 && orderId && Number.isSafeInteger(notice.cancellationDate)) {
    const occurredAt = new Date(notice.cancellationDate);
    if (!Number.isFinite(occurredAt.getTime())) return null;
    return { kind: "adjustment" as const, identity, plan, productId: notice.productId,
      environment, orderId, occurredAt, refunded: typeof notice.refundPayOrderId === "string" && notice.refundPayOrderId.length > 0 };
  }
  if (![0, 2, 3, 7].includes(notice.notificationType) || !notice.latestReceiptInfo) return { kind: "ignored" as const };
  const receipt = verifiedDetails(notice.latestReceiptInfo, notice.latestReceiptInfoSignature, settings.publicKey);
  if (!receipt || String(receipt.applicationId) !== settings.appId || receipt.kind !== 2 ||
      receipt.purchaseState !== 0 || receipt.productId !== notice.productId || receipt.subscriptionId !== notice.subscriptionId ||
      receipt.purchaseToken !== notice.purchaseToken || receipt.orderId !== orderId ||
      (receipt.purchaseType === 0) !== (environment === "sandbox")) return null;
  const subscription = normalizeHuaweiSubscription(receipt);
  return subscription?.order ? { kind: "purchase" as const, identity, subscription, plan, productId: notice.productId } : null;
}
