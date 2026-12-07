import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { createAuthToken } from "../src/data/auth-token-store";
import { pgGetSubscription } from "../src/data/postgres-billing-store";
import { registerAmazonIapRoutes } from "../src/routes/amazon-iap-routes";
import { refreshAmazonSubscription } from "../src/services/amazon-subscription";
import { createNativePostgresFixture } from "./helpers/native-postgres-fixture";

const testUrl = process.env.PG_TEST_DATABASE_URL;
if (testUrl && !["127.0.0.1", "localhost", "[::1]"].includes(new URL(testUrl).hostname)) {
  throw new Error("Amazon IAP integration tests require loopback PostgreSQL");
}

test("Amazon IAP requires authenticated, provider-verified receipts and preserves account ownership", { skip: !testUrl }, async t => {
  const fixture = await createNativePostgresFixture("amazon_iap");
  t.after(() => fixture.close());
  await fixture.insert("users", { id: "buyer-a", username: "buyer-a", email: "a@example.invalid", full_name: "Buyer A" });
  await fixture.insert("users", { id: "buyer-b", username: "buyer-b", email: "b@example.invalid", full_name: "Buyer B" });
  const tokenA = await createAuthToken("buyer-a", "tv");
  const tokenB = await createAuthToken("buyer-b", "tv");
  const previousSecret = process.env.AMAZON_IAP_SHARED_SECRET;
  const previousLatSecret = process.env.AMAZON_IAP_LAT_SHARED_SECRET;
  const previousTestUsers = process.env.AMAZON_IAP_LAT_USER_IDS;
  process.env.AMAZON_IAP_SHARED_SECRET = "isolated-test-secret";
  process.env.AMAZON_IAP_LAT_USER_IDS = "buyer-b";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.AMAZON_IAP_SHARED_SECRET;
    else process.env.AMAZON_IAP_SHARED_SECRET = previousSecret;
    if (previousLatSecret === undefined) delete process.env.AMAZON_IAP_LAT_SHARED_SECRET;
    else process.env.AMAZON_IAP_LAT_SHARED_SECRET = previousLatSecret;
    if (previousTestUsers === undefined) delete process.env.AMAZON_IAP_LAT_USER_IDS;
    else process.env.AMAZON_IAP_LAT_USER_IDS = previousTestUsers;
  });

  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const annualEnd = now + 365 * day;
  const renewalEnd = annualEnd + 365 * day;
  const rvs = new Map<string, Response>();
  const receipt = (receiptId: string, overrides: Record<string, unknown> = {}) => {
    rvs.set(receiptId, Response.json({
      receiptId, testTransaction: false, betaProduct: false, productType: "SUBSCRIPTION",
      productId: "megaradio_premium", termSku: "megaradio_premium_yearly",
      cancelDate: null, purchaseDate: now - day, renewalDate: annualEnd, ...overrides,
    }));
  };

  const localFetch = globalThis.fetch;
  let rvsRequests = 0;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (["127.0.0.1", "localhost"].includes(url.hostname)) return localFetch(input, init);
    rvsRequests++;
    assert.equal(url.origin, "https://appstore-sdk.amazon.com");
    assert.match(url.pathname, /^\/version\/1\.0\/verifyReceiptId\/developer\/isolated-test-secret\/user\/amazon-fixture-user\/receiptId\//);
    const id = decodeURIComponent(url.pathname.split("/").at(-1)!);
    return rvs.get(id)?.clone() ?? new Response(null, { status: 400 });
  });

  const app = express();
  app.use(express.json());
  registerAmazonIapRoutes(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const statusUrl = `http://127.0.0.1:${address.port}/api/iap/amazon/status`;
  const ready = await localFetch(statusUrl);
  assert.equal(ready.status, 204);
  assert.equal(ready.headers.get("cache-control"), "no-store");
  delete process.env.AMAZON_IAP_SHARED_SECRET;
  assert.equal((await localFetch(statusUrl)).status, 503);
  process.env.AMAZON_IAP_SHARED_SECRET = "isolated-test-secret";

  const call = (receiptId: string, token?: string, claim = true) => localFetch(
    `http://127.0.0.1:${address.port}/api/iap/amazon/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify({ receiptId, amazonUserId: "amazon-fixture-user", claim }),
    },
  );

  assert.equal((await call("unlinked")).status, 401);
  assert.equal((await call("bad?receipt", tokenA)).status, 400);
  assert.equal((await call("unlinked", tokenA, false)).status, 404);
  assert.equal((await call("not-verified", tokenA)).status, 422);
  rvs.set("provider-unavailable", new Response(null, { status: 500 }));
  assert.equal((await call("provider-unavailable", tokenA)).status, 503);
  assert.equal(await pgGetSubscription("buyer-a"), null);

  receipt("annual");
  assert.equal((await call("annual", tokenA)).status, 200);
  assert.equal((await pgGetSubscription("buyer-a"))?.plan, "premium_yearly");
  assert.equal((await call("annual", tokenA)).status, 200);
  assert.equal((await call("annual", tokenB)).status, 409);
  assert.equal((await call("annual", tokenA, false)).status, 200);

  receipt("monthly", { termSku: "megaradio_premium_monthly1", renewalDate: now + 30 * day });
  assert.equal((await call("monthly", tokenA)).status, 200);
  const bestPlan = await pgGetSubscription("buyer-a");
  assert.equal(bestPlan?.plan, "premium_yearly");
  assert.equal(new Date(bestPlan?.expiresAt).getTime(), annualEnd);

  receipt("lat-only", { testTransaction: false, betaProduct: true });
  assert.equal((await call("lat-only", tokenA)).status, 422);
  assert.equal((await call("lat-only", tokenB)).status, 200);
  assert.equal((await pgGetSubscription("buyer-b"))?.amazonTestPurchase, true);
  receipt("paid-after-beta", { termSku: "megaradio_premium_monthly1", renewalDate: now + 30 * day });
  assert.equal((await call("paid-after-beta", tokenB)).status, 200);
  assert.equal((await pgGetSubscription("buyer-b"))?.amazonTestPurchase, false);
  assert.equal((await call("lat-only", tokenB)).status, 200);
  assert.equal((await pgGetSubscription("buyer-b"))?.plan, "premium_monthly");

  receipt("concurrent");
  const claims = await Promise.all([call("concurrent", tokenA), call("concurrent", tokenB)]);
  assert.deepEqual(claims.map(x => x.status).sort(), [200, 409]);

  receipt("renewal", { renewalDate: annualEnd + day });
  assert.equal((await call("renewal", tokenA)).status, 200);
  receipt("renewal", { renewalDate: renewalEnd });
  await fixture.pool.query("UPDATE subscriptions SET last_verified_at=now() - interval '1 hour' WHERE user_id='buyer-a'");
  const refreshed = await refreshAmazonSubscription("buyer-a", await pgGetSubscription("buyer-a"));
  assert.equal(new Date(refreshed?.expiresAt).getTime(), renewalEnd);

  receipt("ad-free", { productId: "megaradio_remove_ads", termSku: "megaradio_remove_ads_yearly1" });
  assert.equal((await call("ad-free", tokenA)).status, 200);
  assert.equal((await pgGetSubscription("buyer-a"))?.plan, "premium_yearly");
  const cancellation = { cancelDate: now - 1000 };
  receipt("annual", cancellation);
  receipt("monthly", { ...cancellation, termSku: "megaradio_premium_monthly1" });
  receipt("concurrent", cancellation);
  for (const id of ["annual", "monthly", "concurrent"]) await call(id, tokenA, false);
  receipt("renewal", cancellation);
  assert.equal((await call("renewal", tokenA, false)).status, 422);
  assert.equal((await pgGetSubscription("buyer-a"))?.plan, "remove_ads");

  receipt("ad-free", { ...cancellation, productId: "megaradio_remove_ads", termSku: "megaradio_remove_ads_yearly1" });
  assert.equal((await call("ad-free", tokenA, false)).status, 422);
  assert.equal((await pgGetSubscription("buyer-a"))?.isActive, false);

  const events = await fixture.pool.query("SELECT count(*)::int AS count FROM payment_events WHERE provider='amazon'");
  assert.equal(events.rows[0].count, 7);

  delete process.env.AMAZON_IAP_SHARED_SECRET;
  process.env.AMAZON_IAP_LAT_SHARED_SECRET = "isolated-test-secret";
  delete process.env.AMAZON_IAP_LAT_USER_IDS;
  assert.equal((await localFetch(statusUrl)).status, 503);

  process.env.AMAZON_IAP_LAT_USER_IDS = "buyer-a";
  assert.equal((await localFetch(statusUrl)).status, 204);
  receipt("scoped-paid");
  receipt("scoped-beta", { betaProduct: true, testTransaction: true });
  const beforeUnauthorizedRequest = rvsRequests;
  assert.equal((await call("scoped-beta", tokenB)).status, 503);
  assert.equal(rvsRequests, beforeUnauthorizedRequest);
  assert.equal((await call("scoped-paid", tokenA)).status, 422);
  assert.equal((await call("scoped-beta", tokenA)).status, 200);
  assert.equal((await call("scoped-beta", tokenA)).status, 200);
  assert.equal((await pgGetSubscription("buyer-a"))?.amazonTestPurchase, true);

  process.env.AMAZON_IAP_LAT_USER_IDS = "buyer-a,buyer-b";
  rvs.set("paid-after-beta", new Response(null, { status: 410 }));
  assert.equal((await call("paid-after-beta", tokenB)).status, 422);
  assert.equal((await pgGetSubscription("buyer-b"))?.isActive, true);
  rvs.set("scoped-beta", new Response(null, { status: 410 }));
  assert.equal((await call("scoped-beta", tokenA)).status, 422);
  assert.equal((await pgGetSubscription("buyer-a"))?.isActive, false);
});
