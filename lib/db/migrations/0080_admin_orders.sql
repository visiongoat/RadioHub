-- Read model over verified provider deliveries. No entitlement or payment is changed.
CREATE VIEW admin_orders AS
WITH sales AS (
  SELECT provider,payload->>'transactionId' transaction_id,user_id,plan,occurred_at,
    payload->>'originalTransactionId' original_transaction_id,payload->>'productId' product_id,
    payload->>'environment' environment,upper(currency) currency,
    CASE WHEN jsonb_typeof(payload->'amount')='number' THEN (payload->>'amount')::numeric END amount,
    false minor_units,status,NULL::text payment_intent
  FROM payment_events WHERE event_type='admin_order_purchase'
  UNION ALL
  SELECT provider,payload->>'transactionId',user_id,plan,
    CASE WHEN pg_input_is_valid(payload#>>'{purchase,purchasedAt}','timestamptz')
      THEN (payload#>>'{purchase,purchasedAt}')::timestamptz ELSE occurred_at END,
    payload->>'originalTransactionId',payload->>'productId',lower(payload->>'environment'),
    NULL,NULL,false,'unpriced',NULL
  FROM payment_events WHERE provider='apple' AND status IN ('success','stale')
    AND (split_part(event_type,':',1) IN ('SUBSCRIBED','DID_RENEW','ONE_TIME_CHARGE')
         OR provider_event_id LIKE 'unlinked:%' AND payload->>'providerCode' IN ('SUBSCRIBED:no_user','DID_RENEW:no_user','ONE_TIME_CHARGE:no_user'))
    AND COALESCE(payload#>>'{purchase,trial}','false')<>'true'
    AND (COALESCE(payload#>>'{purchase,amount}','')<>'0' OR payload->>'environment'='Sandbox')
    AND COALESCE(payload->>'ownership','')<>'FAMILY_SHARED'
  UNION ALL
  (SELECT DISTINCT ON (e.payload->>'originalTransactionId')
    e.provider,e.payload->>'originalTransactionId',e.user_id,
    CASE e.payload->>'productId'
      WHEN 'megaradio_premium_monthly1' THEN 'premium_monthly'
      WHEN 'megaradio_premium_quarterly' THEN 'premium_quarterly'
      WHEN 'megaradio_premium_yearly' THEN 'premium_yearly'
      WHEN 'megaradio_remove_ads_yearly1' THEN 'remove_ads'
    END,e.occurred_at,e.payload->>'originalTransactionId',e.payload->>'productId',
    lower(e.payload->>'environment'),NULL,NULL,false,'unpriced',NULL
  FROM payment_events e
  WHERE e.provider='apple' AND e.event_type='iap_audit' AND e.status='success'
    AND e.payload->>'providerCode'='SUBSCRIBED:no_user'
    AND e.provider_event_id NOT LIKE 'unlinked:%' AND NULLIF(e.payload->>'transactionId','') IS NULL
    AND NULLIF(e.payload->>'originalTransactionId','') IS NOT NULL
  ORDER BY e.payload->>'originalTransactionId',e.occurred_at ASC,e.id ASC)
  UNION ALL
  SELECT provider,provider_event_id,user_id,plan,(payload->>'purchaseDate')::timestamptz,
    provider_event_id,payload->>'sku',CASE payload->>'isTest' WHEN 'true' THEN 'sandbox' WHEN 'false' THEN 'production' END,
    NULL,NULL,false,'unpriced',NULL
  FROM payment_events WHERE provider='amazon' AND event_type='amazon_receipt_claim'
    AND pg_input_is_valid(payload->>'purchaseDate','timestamptz') AND payload->>'freeTrialEndDate' IS NULL
  UNION ALL
  SELECT provider,payload#>>'{data,id}',user_id,plan,occurred_at,NULL,NULL,payload->>'billingEnvironment',
    upper(currency),amount_minor,true,'paid',NULL
  FROM payment_events WHERE provider='paddle' AND event_type='transaction.completed'
    AND status IN ('processed','stale') AND amount_minor>0
  UNION ALL
  SELECT provider,COALESCE(NULLIF(payload#>>'{data,object,invoice}',''),payload#>>'{data,object,id}',payload->>'stripeSessionId'),
    user_id,plan,occurred_at,NULL,NULL,
    CASE payload->>'livemode' WHEN 'true' THEN 'production' WHEN 'false' THEN 'sandbox' END,
    upper(currency),amount_minor,true,'paid',payload#>>'{data,object,payment_intent}'
  FROM payment_events WHERE provider='stripe' AND status IN ('processed','stale','success','paid','completed','recorded') AND amount_minor>0
    AND ((event_type IN ('checkout.session.completed','checkout.session.async_payment_succeeded') AND payload#>>'{data,object,payment_status}'='paid')
      OR origin='mongo_migration' AND NULLIF(payload->>'stripeSessionId','') IS NOT NULL)
  UNION ALL
  SELECT e.provider,i.object->>'id',COALESCE(e.user_id,s.user_id),s.plan,e.occurred_at,NULL,NULL,
    CASE e.payload->>'livemode' WHEN 'true' THEN 'production' WHEN 'false' THEN 'sandbox' END,
    upper(i.object->>'currency'), (i.object->>'amount_paid')::numeric,true,'paid',i.object->>'payment_intent'
  FROM payment_events e
  CROSS JOIN LATERAL (SELECT e.payload#>'{data,object}' object) i
  LEFT JOIN subscriptions s ON s.stripe_subscription_id=COALESCE(i.object->>'subscription',i.object#>>'{parent,subscription_details,subscription}')
  WHERE e.provider='stripe' AND e.event_type IN ('invoice.paid','invoice.payment_succeeded') AND e.status='processed'
    AND COALESCE(i.object->>'paid_out_of_band','false')<>'true'
    AND CASE WHEN jsonb_typeof(i.object->'amount_paid')='number' THEN (i.object->>'amount_paid')::numeric>0 ELSE false END
),
purchases AS (
  SELECT DISTINCT ON (provider,transaction_id) *
  FROM sales
  WHERE NULLIF(transaction_id,'') IS NOT NULL
    AND plan IN ('premium_monthly','premium_quarterly','premium_yearly','premium_lifetime','remove_ads')
  ORDER BY provider,transaction_id,(amount IS NOT NULL) DESC,(status='paid') DESC,(user_id IS NOT NULL) DESC,occurred_at ASC
),
adjustments AS (
  SELECT provider,payload->>'transactionId' transaction_id,occurred_at,status,
    user_id,plan,payload->>'originalTransactionId' original_transaction_id,payload->>'productId' product_id,payload->>'environment' environment,NULL::text payment_intent
  FROM payment_events WHERE event_type='admin_order_adjustment'
  UNION ALL
  SELECT provider,payload->>'transactionId',
    CASE WHEN jsonb_typeof(payload->'revocationDate')='number' AND payload->>'notificationType' IS DISTINCT FROM 'REFUND_REVERSED'
      THEN to_timestamp((payload->>'revocationDate')::numeric / 1000) ELSE occurred_at END,
    CASE COALESCE(payload->>'notificationType',split_part(COALESCE(payload->>'providerCode',event_type),':',1))
      WHEN 'REFUND_REVERSED' THEN 'restored'
      WHEN 'REVOKE' THEN 'revoked'
      ELSE CASE WHEN jsonb_typeof(payload->'revocationPercentage')='number'
        AND (payload->>'revocationPercentage')::numeric < 100000 THEN 'partially_refunded' ELSE 'refunded' END
    END,user_id,plan,payload->>'originalTransactionId',payload->>'productId',lower(payload->>'environment'),NULL
  FROM payment_events WHERE provider='apple' AND status IN ('success','stale')
    AND (split_part(event_type,':',1) IN ('REFUND','REVOKE','REFUND_REVERSED')
      OR provider_event_id LIKE 'unlinked:%' AND payload->>'providerCode' IN ('REFUND:no_user','REVOKE:no_user','REFUND_REVERSED:no_user'))
  UNION ALL
  SELECT provider,payload#>>'{data,transaction_id}',occurred_at,
    CASE payload#>>'{data,type}' WHEN 'full' THEN 'refunded' ELSE 'partially_refunded' END,
    user_id,plan,NULL,NULL,NULL,NULL
  FROM payment_events WHERE provider='paddle' AND event_type IN ('adjustment.created','adjustment.updated')
    AND payload#>>'{data,status}'='approved' AND payload#>>'{data,action}' IN ('refund','chargeback')
  UNION ALL
  SELECT provider,payload#>>'{data,object,invoice}',occurred_at,
    CASE payload#>>'{data,object,refunded}' WHEN 'true' THEN 'refunded' ELSE 'partially_refunded' END,
    NULL,NULL,NULL,NULL,NULL,payload#>>'{data,object,payment_intent}'
  FROM payment_events WHERE provider='stripe' AND event_type='charge.refunded' AND status='processed'
),
resolved AS (
  SELECT p.provider,p.transaction_id,COALESCE(p.user_id,a.user_id) user_id,p.plan,p.occurred_at purchased_at,
    p.original_transaction_id,p.product_id,p.environment,p.currency,p.amount,p.minor_units,
    CASE WHEN a.status IS NULL OR a.status='restored' THEN p.status ELSE a.status END status,
    CASE WHEN a.status<>'restored' THEN a.occurred_at END adjusted_at
  FROM purchases p
  LEFT JOIN LATERAL (
    SELECT a.* FROM adjustments a WHERE a.provider=p.provider
      AND (a.transaction_id=p.transaction_id OR p.provider='stripe' AND a.payment_intent=p.payment_intent)
    ORDER BY CASE WHEN a.provider='apple' THEN 0 WHEN a.status='refunded' THEN 0 ELSE 1 END,
             a.occurred_at DESC,(a.status='refunded') DESC LIMIT 1
  ) a ON true
  UNION ALL
  (SELECT DISTINCT ON (a.provider,a.transaction_id) a.provider,a.transaction_id,a.user_id,
    CASE a.product_id
      WHEN 'megaradio_premium_monthly1' THEN 'premium_monthly'
      WHEN 'megaradio_premium_quarterly' THEN 'premium_quarterly'
      WHEN 'megaradio_premium_yearly' THEN 'premium_yearly'
      WHEN 'megaradio_premium_lifetime' THEN 'premium_lifetime'
      WHEN 'megaradio_remove_ads_yearly1' THEN 'remove_ads'
    END,NULL,a.original_transaction_id,a.product_id,a.environment,NULL,NULL,false,a.status,a.occurred_at
  FROM adjustments a
  WHERE (a.provider='apple' OR a.provider='huawei') AND NULLIF(a.transaction_id,'') IS NOT NULL
    AND a.product_id IN ('megaradio_premium_monthly1','megaradio_premium_quarterly','megaradio_premium_yearly','megaradio_premium_lifetime','megaradio_remove_ads_yearly1')
    AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.provider=a.provider AND p.transaction_id=a.transaction_id)
  ORDER BY a.provider,a.transaction_id,a.occurred_at DESC)
)
SELECT r.*,COALESCE(r.user_id,s.user_id,c.user_id) resolved_user_id, apple.payload->>'storefront' storefront
FROM resolved r
LEFT JOIN subscriptions s ON r.user_id IS NULL AND r.provider='apple'
  AND s.platform IN ('ios','macos','tvos') AND s.original_transaction_id=r.original_transaction_id
LEFT JOIN payment_events c ON r.user_id IS NULL AND (r.provider,r.original_transaction_id)=(c.provider,c.provider_event_id)
  AND c.event_type IN ('amazon_receipt_claim','huawei_receipt_claim')
LEFT JOIN payment_events apple ON r.provider='apple' AND apple.provider='apple'
  AND apple.provider_event_id='order:' || r.transaction_id || ':priced'
WHERE r.status<>'restored';
