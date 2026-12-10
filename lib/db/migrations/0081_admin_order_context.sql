CREATE TABLE account_acquisition (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  source text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

-- Only explicitly admin-owned entitlements are evidence of an earlier grant.
INSERT INTO payment_events (id,provider,provider_event_id,user_id,event_type,status,plan,occurred_at,payload)
SELECT 'historical-grant:'||user_id,'admin','historical-grant:'||user_id,user_id,'admin_entitlement_grant','grant',plan,
  COALESCE(last_verified_at,started_at,updated_at),jsonb_build_object('expiresAt',expires_at,'historical',true)
FROM subscriptions
WHERE platform='admin' AND is_active AND plan IN ('premium_monthly','premium_quarterly','premium_yearly','premium_lifetime','remove_ads')
ON CONFLICT DO NOTHING;

CREATE VIEW admin_order_context AS
SELECT
  CASE WHEN provenance.legacy THEN 'legacy' ELSE o.provider END AS provider,
  o.transaction_id,o.user_id,o.plan,o.purchased_at,o.original_transaction_id,o.product_id,
  o.environment,o.currency,
  CASE WHEN provenance.legacy THEN NULL ELSE o.amount END AS amount,
  o.minor_units,
  CASE WHEN provenance.legacy THEN 'unverified' ELSE o.status END AS status,
  o.adjusted_at,o.resolved_user_id,o.storefront,
  COALESCE(receipt.payload->>'billingCountry',legacy.payload->>'billingCountry',
    web.payload#>>'{data,object,customer_details,address,country}',web.payload#>>'{data,address,country_code}',
    web.payload#>>'{data,details,tax_rates_used,0,address,country_code}') AS billing_country,
  COALESCE(receipt.payload->>'purchaseDevice',legacy.payload->>'purchaseDevice',
    CASE WHEN web.payload IS NOT NULL THEN 'web' END) AS purchase_device,
  code.platform AS checkout_origin,
  COALESCE(receipt.payload->>'paymentMethod',
    NULLIF(paddle_method.method,'unknown'),
    CASE WHEN NOT provenance.legacy THEN
      CASE o.provider
        WHEN 'apple' THEN 'app-store-billing'
        WHEN 'google' THEN 'google-play-billing'
        WHEN 'amazon' THEN 'amazon-appstore-billing'
        WHEN 'huawei' THEN 'huawei-iap'
        WHEN 'stripe' THEN 'stripe-checkout'
        WHEN 'paddle' THEN 'paddle-checkout'
      END
    END) AS payment_method
FROM admin_orders o
LEFT JOIN payment_events receipt ON receipt.provider=o.provider
  AND receipt.provider_event_id='order:'||o.transaction_id||':priced'
LEFT JOIN payment_events legacy ON legacy.provider=o.provider
  AND legacy.provider_event_id='order:'||o.transaction_id||':receipt'
LEFT JOIN LATERAL (
  SELECT e.payload FROM payment_events e
  WHERE e.provider=o.provider AND (
    (e.provider='stripe' AND e.event_type IN ('checkout.session.completed','checkout.session.async_payment_succeeded')
      AND (e.payload#>>'{data,object,id}'=o.transaction_id OR e.payload#>>'{data,object,invoice}'=o.transaction_id))
    OR (e.provider='paddle' AND e.event_type='transaction.completed' AND e.payload#>>'{data,id}'=o.transaction_id)
  )
  ORDER BY (e.user_id IS NOT NULL) DESC,e.occurred_at DESC LIMIT 1
) web ON o.provider IN ('stripe','paddle')
CROSS JOIN LATERAL (
  SELECT o.provider='stripe' AND o.environment IS NULL AND web.payload IS NULL AS legacy
) provenance
LEFT JOIN tv_device_codes code ON code.kind='subscription' AND o.resolved_user_id=code.user_id
  AND code.id=COALESCE(web.payload#>>'{data,object,metadata,tvCodeId}',web.payload#>>'{data,custom_data,tvCodeId}')
LEFT JOIN LATERAL (
  SELECT entry#>>'{method_details,type}' AS method
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(web.payload#>'{data,payments}')='array'
    THEN web.payload#>'{data,payments}' ELSE '[]'::jsonb END) entry
  WHERE entry->>'status'='captured' LIMIT 1
) paddle_method ON o.provider='paddle'
UNION ALL
SELECT provider,provider_event_id,user_id,plan,occurred_at,NULL,NULL,NULL,NULL,NULL,false,status,NULL,user_id,
  NULL,NULL,NULL,NULL,NULL
FROM payment_events WHERE provider='admin' AND event_type='admin_entitlement_grant' AND status='grant';
