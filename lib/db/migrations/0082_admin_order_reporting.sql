-- Report evidence stays separate from customer charges and access rights.
CREATE TABLE admin_order_finance_records (
  provider text NOT NULL CHECK (provider IN ('apple','google','amazon','huawei','paddle','stripe')),
  kind text NOT NULL CHECK (kind IN ('proceeds','payout')),
  reference text NOT NULL CHECK (length(reference) BETWEEN 1 AND 120),
  period_start date NOT NULL,
  period_end date NOT NULL CHECK (period_end >= period_start),
  recorded_date date NOT NULL,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount numeric(18,3) NOT NULL CHECK (kind = 'proceeds' OR amount > 0),
  recorded_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider,kind,reference,currency)
);
CREATE INDEX admin_order_finance_period_idx ON admin_order_finance_records (period_end DESC,provider);

CREATE INDEX admin_order_paddle_transaction_idx ON payment_events ((payload#>>'{data,id}'))
  WHERE provider='paddle' AND event_type='transaction.completed';
CREATE INDEX admin_order_apple_purchase_chain_idx ON payment_events ((payload->>'originalTransactionId'),status,occurred_at)
  WHERE provider='apple' AND event_type='admin_order_purchase';
CREATE VIEW admin_order_reporting AS
SELECT o.*,
  paddle.payload#>>'{data,subscription_id}' provider_subscription_id,
  COALESCE(o.billing_country,o.storefront,proof.payload->>'storefront') report_country,
  CASE
    WHEN o.provider='admin' THEN 'grant'
    WHEN o.status='trial' THEN 'trial'
    WHEN o.plan='premium_lifetime' THEN 'one_time'
    WHEN o.provider='apple' AND o.amount>0 AND proof.payload->>'transactionReason'='RENEWAL'
      AND EXISTS (
        SELECT 1 FROM payment_events trial WHERE trial.provider='apple' AND trial.event_type='admin_order_purchase'
          AND trial.status='trial' AND trial.payload->>'originalTransactionId'=o.original_transaction_id
          AND trial.occurred_at<o.purchased_at
      ) AND NOT EXISTS (
        SELECT 1 FROM payment_events prior WHERE prior.provider='apple' AND prior.event_type='admin_order_purchase'
          AND prior.status='paid' AND prior.payload->>'originalTransactionId'=o.original_transaction_id
          AND prior.occurred_at<o.purchased_at
      ) THEN 'trial_conversion'
    WHEN proof.payload->>'transactionReason'='RENEWAL' THEN 'renewal'
    WHEN proof.payload->>'transactionReason'='PURCHASE' AND o.transaction_id<>o.original_transaction_id THEN 'plan_change'
    WHEN o.provider='apple' AND o.purchased_at IS NOT NULL AND o.transaction_id=o.original_transaction_id THEN 'initial'
    WHEN proof.payload->>'orderKind' IN ('initial','renewal','plan_change','one_time') THEN proof.payload->>'orderKind'
    WHEN o.provider='amazon' AND o.transaction_id LIKE o.original_transaction_id||':%' THEN 'renewal'
    WHEN o.provider='amazon' AND o.transaction_id=o.original_transaction_id THEN 'initial'
    WHEN paddle.payload#>>'{data,origin}'='subscription_recurring' THEN 'renewal'
    WHEN paddle.payload#>>'{data,origin}'='subscription_charge' THEN 'plan_change'
    WHEN paddle.payload#>>'{data,origin}'='web' AND paddle.payload#>>'{data,subscription_id}' IS NOT NULL THEN 'initial'
    WHEN paddle.payload#>>'{data,items,0,price,billing_cycle}' IS NULL AND paddle.payload#>'{data,items,0,price}' ? 'billing_cycle'
      AND paddle.payload#>>'{data,subscription_id}' IS NULL THEN 'one_time'
    ELSE 'unknown'
  END order_kind,
  CASE WHEN o.currency ~ '^[A-Z]{3}$' AND o.amount>=0 THEN
    CASE WHEN o.minor_units THEN o.amount / scale.divisor ELSE o.amount END
  END customer_amount,
  CASE WHEN o.status='refunded' AND o.currency ~ '^[A-Z]{3}$' AND o.amount>0 THEN
    CASE WHEN o.minor_units THEN o.amount / scale.divisor ELSE o.amount END
  END full_refund_amount,
  CASE WHEN o.status='paid' AND jsonb_typeof(proof.payload->'netProceeds')='number' AND proof.payload->>'proceedsCurrency' ~ '^[A-Z]{3}$'
      THEN (proof.payload->>'netProceeds')::numeric
    WHEN paddle.payload#>>'{data,details,adjusted_totals,earnings}' ~ '^-?[0-9]+$' AND o.currency ~ '^[A-Z]{3}$'
      THEN (paddle.payload#>>'{data,details,adjusted_totals,earnings}')::numeric / scale.divisor
    WHEN o.status='paid' AND paddle.payload#>>'{data,details,totals,earnings}' ~ '^-?[0-9]+$' AND o.currency ~ '^[A-Z]{3}$'
      THEN (paddle.payload#>>'{data,details,totals,earnings}')::numeric / scale.divisor
  END net_proceeds,
  COALESCE(proof.payload->>'proceedsCurrency', CASE WHEN paddle.payload IS NOT NULL THEN o.currency END) proceeds_currency
FROM admin_order_context o
CROSS JOIN LATERAL (
  SELECT CASE WHEN o.currency IN ('BIF','CLP','DJF','GNF','ISK','JPY','KMF','KRW','PYG','RWF','UGX','VND','VUV','XAF','XOF','XPF') THEN 1
              WHEN o.currency IN ('BHD','IQD','JOD','KWD','LYD','OMR','TND') THEN 1000 ELSE 100 END::numeric divisor
) scale
LEFT JOIN LATERAL (
  SELECT e.payload FROM payment_events e
  WHERE e.provider=o.provider AND e.event_type='admin_order_purchase'
    AND e.provider_event_id IN ('order:'||o.transaction_id||':priced','order:'||o.transaction_id||':trial','order:'||o.transaction_id||':receipt')
  ORDER BY (e.status='paid') DESC,e.occurred_at DESC LIMIT 1
) proof ON true
LEFT JOIN LATERAL (
  SELECT e.payload FROM payment_events e
  WHERE e.provider='paddle' AND e.event_type='transaction.completed' AND e.payload#>>'{data,id}'=o.transaction_id
  ORDER BY e.occurred_at DESC LIMIT 1
) paddle ON o.provider='paddle';
