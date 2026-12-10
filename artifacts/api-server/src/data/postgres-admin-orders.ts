import { getPostgresPool } from "../postgres-runtime";

export const ORDER_REPORT_TIME_ZONE = "Europe/Vienna";

export async function pgAdminOrders(filters: {
  provider: string; environment: string; status: string; device?: string; search: string; page: number; limit: number;
  period?: number; countries?: string[]; plan?: string; kind?: string;
  groupTrialConversions?: boolean;
}) {
  const values = [filters.provider, filters.environment, filters.status, filters.search,
    filters.limit, (filters.page - 1) * filters.limit, ORDER_REPORT_TIME_ZONE, filters.device || "all",
    filters.period || 0, filters.countries || [], filters.plan || "all", filters.kind || "all",
    filters.groupTrialConversions ?? false];
  const { rows } = await getPostgresPool().query(`
    WITH report_window AS (
      SELECT CASE WHEN $9::int=0 THEN '-infinity'::timestamptz ELSE
        (((now() AT TIME ZONE $7)::date-($9::int-1))::timestamp AT TIME ZONE $7) END as starts_at
    ),
    orders AS MATERIALIZED (SELECT * FROM admin_order_reporting WHERE plan IS NOT NULL),
    scope AS MATERIALIZED (
      SELECT o.* FROM orders o
      WHERE ($1='all' OR o.provider=$1) AND ($11='all' OR o.plan=$11)
        AND (cardinality($10::text[])=0 OR o.report_country=ANY($10::text[]))
    ),
    trial_conversions AS MATERIALIZED (
      SELECT DISTINCT ON (paid.provider,paid.transaction_id)
        paid.provider,paid.transaction_id conversion_id,trial.transaction_id trial_id,
        trial.purchased_at started_at,trial.currency,trial.amount,trial.minor_units
      FROM scope paid JOIN orders trial ON trial.provider=paid.provider
        AND trial.original_transaction_id=paid.original_transaction_id
        AND trial.environment=paid.environment
        AND trial.resolved_user_id IS NOT DISTINCT FROM paid.resolved_user_id
        AND trial.purchased_at<paid.purchased_at
      WHERE $13::boolean AND paid.order_kind='trial_conversion' AND trial.status='trial'
      ORDER BY paid.provider,paid.transaction_id,trial.purchased_at DESC,trial.transaction_id
    ),
    filtered AS MATERIALIZED (
      SELECT o.provider,o.transaction_id,o.plan,o.purchased_at,o.adjusted_at,o.status,
        o.environment,COALESCE(o.storefront,proof.payload->>'storefront') storefront,o.billing_country,
        o.order_kind,
        context.purchase_device,account.account_device,
        device.payload->>'purchaseDeviceModel' purchase_device_model,
        o.checkout_origin,CASE WHEN o.status<>'trial' THEN COALESCE(wallet.merchant_method,o.payment_method) END payment_method,
        CASE WHEN wallet.merchant_method IS NOT NULL THEN 'merchant_confirmed' END payment_method_source,
        acq.source acquisition_source,
        o.currency,o.amount,o.minor_units,u.username,u.email,u.full_name,
        COALESCE(proof.payload->>'subscriptionStartedAt',s.started_at::text) subscription_started_at,
        CASE WHEN s.is_active AND s.renews_at>now() THEN s.renews_at END next_renewal_at,
        CASE WHEN o.status='trial' THEN COALESCE(proof.payload->>'periodEndsAt',s.expires_at::text)
          ELSE s.expires_at::text END period_ends_at,
        CASE WHEN conversion.trial_id IS NOT NULL THEN json_build_object(
          'transaction_id',conversion.trial_id,'purchased_at',conversion.started_at,
          'currency',conversion.currency,'amount',conversion.amount,'minor_units',conversion.minor_units
        ) END trial_history
      FROM scope o LEFT JOIN users u ON u.id=o.resolved_user_id
      LEFT JOIN trial_conversions conversion ON conversion.provider=o.provider AND conversion.conversion_id=o.transaction_id
      LEFT JOIN account_acquisition acq ON acq.user_id=o.resolved_user_id
      LEFT JOIN LATERAL (
        SELECT e.payload FROM payment_events e WHERE e.provider=o.provider AND e.event_type='admin_order_purchase'
          AND e.provider_event_id IN ('order:'||o.transaction_id||':priced','order:'||o.transaction_id||':trial','order:'||o.transaction_id||':receipt')
        ORDER BY (e.payload ? 'subscriptionStartedAt') DESC,(e.status='paid') DESC,e.occurred_at DESC LIMIT 1
      ) proof ON o.plan IN ('premium_monthly','premium_quarterly','premium_yearly')
      LEFT JOIN payment_events device ON device.provider=o.provider AND device.user_id=o.resolved_user_id
        AND device.provider_event_id='order:'||o.transaction_id||':merchant-context'
        AND device.event_type='admin_order_purchase_context' AND device.status='confirmed'
      CROSS JOIN LATERAL (
        SELECT CASE WHEN o.provider='apple' AND o.environment='production' AND o.amount>0
          AND o.status IN ('paid','refunded','partially_refunded')
          AND (o.payment_method IS NULL OR o.payment_method='app-store-billing')
          AND device.payload->>'paymentMethodSource'='merchant_confirmation'
          AND device.payload->>'paymentMethod'='apple_pay'
          THEN 'apple_pay' END merchant_method
      ) wallet
      LEFT JOIN subscriptions s ON s.user_id=o.resolved_user_id
        AND o.plan IN ('premium_monthly','premium_quarterly','premium_yearly')
        AND (o.provider='apple' AND s.platform IN ('ios','macos','tvos') AND s.original_transaction_id=o.original_transaction_id
          OR o.provider='paddle' AND s.platform='paddle' AND s.paddle_subscription_id=o.provider_subscription_id
          OR o.provider=CASE WHEN s.platform='android' THEN 'google' ELSE s.platform END
            AND (s.transaction_id=o.transaction_id OR s.original_transaction_id=o.original_transaction_id))
      CROSS JOIN LATERAL (
        SELECT COALESCE(o.purchase_device,proof.payload->>'purchaseDevice',device.payload->>'purchaseDevice') purchase_device
      ) context
      LEFT JOIN LATERAL (
        SELECT CASE WHEN count(*)=1 THEN min(d.device) ELSE s.platform END account_device
        FROM user_login_devices d
        WHERE d.user_id=s.user_id AND d.device=ANY(CASE s.platform
          WHEN 'ios' THEN ARRAY['ios','iphone','ipad']
          WHEN 'macos' THEN ARRAY['macos']
          WHEN 'tvos' THEN ARRAY['tvos']
          WHEN 'android' THEN ARRAY['android','android-tablet','androidtv']
          WHEN 'amazon' THEN ARRAY['firetv']
          ELSE ARRAY[]::text[] END)
        HAVING count(*)>0
      ) account ON context.purchase_device IS NULL AND o.checkout_origin IS NULL
      WHERE ($2='all' OR COALESCE(o.environment,'unknown')=$2)
        AND ($3='all' OR o.status=$3)
        AND ($12='all' OR o.order_kind=$12)
        AND ($9::int=0 OR GREATEST(o.purchased_at,o.adjusted_at)>=(SELECT starts_at FROM report_window))
        AND ($8='all' OR COALESCE(context.purchase_device,account.account_device)=$8 OR o.checkout_origin=$8)
        AND ($4='' OR strpos(lower(concat_ws(' ',u.email,u.username,u.full_name,o.transaction_id,o.storefront,proof.payload->>'storefront',o.billing_country,context.purchase_device,account.account_device,device.payload->>'purchaseDeviceModel',o.checkout_origin)),lower(ltrim($4,'@')))>0)
    ),
    transactions AS MATERIALIZED (
      SELECT o.* FROM filtered o
      WHERE o.status<>'trial' OR $3='trial' OR $12='trial' OR o.transaction_id=$4 OR NOT EXISTS (
        SELECT 1 FROM filtered paid JOIN trial_conversions conversion
          ON conversion.provider=paid.provider AND conversion.conversion_id=paid.transaction_id
        WHERE conversion.provider=o.provider AND conversion.trial_id=o.transaction_id
      )
    ),
    page AS (
      SELECT * FROM transactions ORDER BY GREATEST(purchased_at,adjusted_at) DESC,provider,transaction_id LIMIT $5 OFFSET $6
    ),
    live_movements AS (
      SELECT o.*,(o.purchased_at>=(SELECT starts_at FROM report_window) AND o.purchased_at IS NOT NULL
          AND o.status IN ('paid','partially_refunded','refunded')
          AND (o.customer_amount>0 OR o.status='paid' AND o.customer_amount IS NULL)) charged,
        (o.adjusted_at>=(SELECT starts_at FROM report_window) AND o.adjusted_at IS NOT NULL
          AND o.status IN ('refunded','partially_refunded')) refund
      FROM scope o WHERE o.environment='production'
        AND GREATEST(o.purchased_at,o.adjusted_at)>=(SELECT starts_at FROM report_window)
    ),
    money AS (
      SELECT provider,currency,sum(customer_amount) FILTER (WHERE charged) gross,
        sum(full_refund_amount) FILTER (WHERE refund) refunds
      FROM live_movements WHERE currency IS NOT NULL AND (charged OR refund)
      GROUP BY provider,currency
    ),
    proceeds AS (
      SELECT provider,proceeds_currency currency,sum(net_proceeds) proceeds,count(*)::int reported_orders
      FROM live_movements WHERE charged AND net_proceeds IS NOT NULL GROUP BY provider,proceeds_currency
    ),
    current_subscriptions AS (
      SELECT DISTINCT ON (s.user_id) s.user_id,o.provider,o.plan,o.currency,o.customer_amount,
        o.report_country,s.renews_at,s.expires_at,
        CASE WHEN s.status='past_due' THEN 'billing_retry'
          WHEN s.is_trial OR o.status='trial' THEN 'trial'
          WHEN s.provider_data->>'cancelAtPeriodEnd'='true' THEN 'ends_after_period'
          WHEN s.renews_at>now() AND s.renews_at<=now()+interval '7 days' THEN 'renews_soon'
          ELSE 'active' END state,
        o.status IN ('paid','partially_refunded') AS paid
      FROM subscriptions s JOIN orders o ON o.resolved_user_id=s.user_id
          AND (o.plan=s.plan OR s.status='past_due')
          AND o.provider=CASE WHEN s.platform IN ('ios','tvos','macos') THEN 'apple' WHEN s.platform='android' THEN 'google' ELSE s.platform END
          AND o.environment='production' AND o.status IN ('trial','paid','partially_refunded','unpriced')
          AND o.order_kind<>'one_time'
          AND (s.transaction_id=o.transaction_id
            OR o.provider IN ('apple','amazon','huawei') AND s.original_transaction_id=o.original_transaction_id
            OR o.provider='paddle' AND s.paddle_subscription_id=o.provider_subscription_id)
      WHERE (s.is_active AND s.expires_at>now() OR s.status='past_due')
        AND o.plan IN ('premium_monthly','premium_quarterly','premium_yearly','remove_ads')
      ORDER BY s.user_id,o.purchased_at DESC NULLS LAST,o.transaction_id
    ),
    subscription_states AS (
      SELECT o.* FROM current_subscriptions o
      WHERE ($1='all' OR o.provider=$1) AND ($11='all' OR o.plan=$11)
        AND (cardinality($10::text[])=0 OR o.report_country=ANY($10::text[]))
    ),
    active AS (
      SELECT * FROM subscription_states WHERE state NOT IN ('trial','billing_retry') AND paid
    ),
    mrr AS (
      SELECT provider,currency,
        round(sum(customer_amount / CASE plan WHEN 'premium_quarterly' THEN 3 WHEN 'premium_yearly' THEN 12 ELSE 1 END),3) amount,
        count(*)::int subscriptions
      FROM active WHERE plan IN ('premium_monthly','premium_quarterly','premium_yearly') AND customer_amount>0
      GROUP BY provider,currency
    ),
    attention AS (
      SELECT b.user_id,b.provider,b.plan,b.state,b.renews_at,b.expires_at,u.username,u.full_name
      FROM subscription_states b LEFT JOIN users u ON u.id=b.user_id
      WHERE state<>'active'
      ORDER BY (state='billing_retry') DESC,COALESCE(b.renews_at,b.expires_at) ASC NULLS LAST,b.user_id
      LIMIT 12
    )
    SELECT
      (SELECT count(*)::int FROM transactions) total,
      COALESCE((SELECT json_agg(page ORDER BY GREATEST(purchased_at,adjusted_at) DESC,provider,transaction_id) FROM page),'[]') orders,
      (SELECT json_build_object('total',count(*)::int,
        'monthly',count(*) FILTER (WHERE plan='premium_monthly'),
        'quarterly',count(*) FILTER (WHERE plan='premium_quarterly'),
        'yearly',count(*) FILTER (WHERE plan='premium_yearly')) FROM active) active,
      (SELECT json_build_object(
        'charged',count(*) FILTER (WHERE charged)::int,
        'initial',count(*) FILTER (WHERE charged AND order_kind IN ('initial','trial_conversion'))::int,
        'renewals',count(*) FILTER (WHERE charged AND order_kind='renewal')::int,
        'trialConversions',count(*) FILTER (WHERE charged AND order_kind='trial_conversion')::int,
        'otherCharges',count(*) FILTER (WHERE charged AND order_kind NOT IN ('initial','renewal','trial_conversion'))::int,
        'unpriced',count(*) FILTER (WHERE (charged OR status='unpriced') AND customer_amount IS NULL AND purchased_at>=(SELECT starts_at FROM report_window))::int,
        'refunds',count(*) FILTER (WHERE refund)::int,
        'refundAmountUnknown',count(*) FILTER (WHERE refund AND full_refund_amount IS NULL)::int
      ) FROM live_movements) sales,
      (SELECT json_build_object(
        'trials',count(*) FILTER (WHERE state='trial')::int,
        'renewsSoon',count(*) FILTER (WHERE state='renews_soon')::int,
        'endsAfterPeriod',count(*) FILTER (WHERE state='ends_after_period')::int,
        'billingRetry',count(*) FILTER (WHERE state='billing_retry')::int
      ) FROM subscription_states) lifecycle,
      COALESCE((SELECT json_agg(money ORDER BY provider,currency) FROM money),'[]') money,
      COALESCE((SELECT json_agg(entry ORDER BY provider,currency) FROM proceeds entry),'[]') proceeds,
      COALESCE((SELECT json_agg(mrr ORDER BY provider,currency) FROM mrr),'[]') mrr,
      COALESCE((SELECT json_agg(attention) FROM attention),'[]') attention,
      COALESCE((SELECT json_agg(country ORDER BY country) FROM
        (SELECT DISTINCT report_country country FROM orders WHERE report_country ~ '^[A-Z]{2,3}$') countries),'[]') countries,
      (SELECT count(*)::int FROM orders WHERE environment='production' AND status IN ('paid','partially_refunded')
        AND plan IN ('premium_monthly','premium_quarterly','premium_yearly','remove_ads')
        AND (purchased_at AT TIME ZONE $7)::date=(now() AT TIME ZONE $7)::date) sales_today,
      (SELECT count(*)::int FROM orders WHERE environment='production' AND status IN ('refunded','partially_refunded')
        AND (adjusted_at AT TIME ZONE $7)::date=(now() AT TIME ZONE $7)::date) refunds_today
  `, values);
  const row = rows[0];
  return { orders: row.orders, total: row.total, active: row.active, salesToday: row.sales_today,
    sales: row.sales, lifecycle: row.lifecycle, money: row.money, proceeds: row.proceeds,
    mrr: row.mrr, attention: row.attention, countries: row.countries,
    refundsToday: row.refunds_today, timeZone: ORDER_REPORT_TIME_ZONE, page: filters.page, limit: filters.limit };
}
