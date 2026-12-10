import { getPostgresPool } from "../postgres-runtime";

export const ORDER_REPORT_TIME_ZONE = "Europe/Vienna";

export async function pgAdminOrders(filters: {
  provider: string; environment: string; status: string; device?: string; search: string; page: number; limit: number;
}) {
  const values = [filters.provider, filters.environment, filters.status, filters.search,
    filters.limit, (filters.page - 1) * filters.limit, ORDER_REPORT_TIME_ZONE, filters.device || "all"];
  const { rows } = await getPostgresPool().query(`
    WITH orders AS MATERIALIZED (SELECT * FROM admin_order_context WHERE plan IS NOT NULL),
    filtered AS MATERIALIZED (
      SELECT o.provider,o.transaction_id,o.plan,o.purchased_at,o.adjusted_at,o.status,
        o.environment,COALESCE(o.storefront,proof.payload->>'storefront') storefront,o.billing_country,
        context.purchase_device,account.account_device,
        device.payload->>'purchaseDeviceModel' purchase_device_model,
        o.checkout_origin,CASE WHEN o.status<>'trial' THEN o.payment_method END payment_method,acq.source acquisition_source,
        o.currency,o.amount,o.minor_units,u.username,u.email,u.full_name,
        COALESCE(proof.payload->>'subscriptionStartedAt',s.started_at::text) subscription_started_at,
        CASE WHEN s.is_active AND s.renews_at>now() THEN s.renews_at END next_renewal_at,
        CASE WHEN o.status='trial' THEN COALESCE(proof.payload->>'periodEndsAt',s.expires_at::text)
          ELSE s.expires_at::text END period_ends_at
      FROM orders o LEFT JOIN users u ON u.id=o.resolved_user_id
      LEFT JOIN account_acquisition acq ON acq.user_id=o.resolved_user_id
      LEFT JOIN LATERAL (
        SELECT e.payload FROM payment_events e WHERE e.provider=o.provider AND e.event_type='admin_order_purchase'
          AND e.provider_event_id IN ('order:'||o.transaction_id||':priced','order:'||o.transaction_id||':trial','order:'||o.transaction_id||':receipt')
        ORDER BY (e.payload ? 'subscriptionStartedAt') DESC,(e.status='paid') DESC,e.occurred_at DESC LIMIT 1
      ) proof ON o.plan IN ('premium_monthly','premium_quarterly','premium_yearly')
      LEFT JOIN payment_events device ON device.provider=o.provider AND device.user_id=o.resolved_user_id
        AND device.provider_event_id='order:'||o.transaction_id||':merchant-context'
        AND device.event_type='admin_order_purchase_context' AND device.status='confirmed'
      LEFT JOIN LATERAL (
        SELECT e.payload#>>'{data,subscription_id}' subscription_id FROM payment_events e
        WHERE e.provider='paddle' AND e.event_type='transaction.completed' AND e.payload#>>'{data,id}'=o.transaction_id
        ORDER BY e.occurred_at DESC LIMIT 1
      ) paddle ON o.provider='paddle'
      LEFT JOIN subscriptions s ON s.user_id=o.resolved_user_id
        AND o.plan IN ('premium_monthly','premium_quarterly','premium_yearly')
        AND (o.provider='apple' AND s.platform IN ('ios','macos','tvos') AND s.original_transaction_id=o.original_transaction_id
          OR o.provider='paddle' AND s.platform='paddle' AND s.paddle_subscription_id=paddle.subscription_id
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
      WHERE ($1='all' OR o.provider=$1) AND ($2='all' OR COALESCE(o.environment,'unknown')=$2)
        AND ($3='all' OR o.status=$3)
        AND ($8='all' OR COALESCE(context.purchase_device,account.account_device)=$8 OR o.checkout_origin=$8)
        AND ($4='' OR strpos(lower(concat_ws(' ',u.email,u.username,u.full_name,o.transaction_id,o.storefront,proof.payload->>'storefront',o.billing_country,context.purchase_device,account.account_device,device.payload->>'purchaseDeviceModel',o.checkout_origin)),lower(ltrim($4,'@')))>0)
    ),
    page AS (
      SELECT * FROM filtered ORDER BY GREATEST(purchased_at,adjusted_at) DESC,provider,transaction_id LIMIT $5 OFFSET $6
    ),
    active AS (
      SELECT s.plan FROM subscriptions s
      WHERE s.is_active AND NOT s.is_trial
        AND s.plan IN ('premium_monthly','premium_quarterly','premium_yearly','remove_ads')
        AND (s.expires_at > now() OR s.expires_at IS NULL AND s.platform='stripe' AND s.status='active')
        AND EXISTS (
          SELECT 1 FROM orders o WHERE o.resolved_user_id=s.user_id AND o.plan=s.plan
            AND o.provider=CASE WHEN s.platform IN ('ios','tvos','macos') THEN 'apple' WHEN s.platform='android' THEN 'google' ELSE s.platform END
            AND o.status IN ('paid','unpriced','partially_refunded') AND o.environment='production'
            AND (o.provider NOT IN ('apple','google','amazon') OR s.transaction_id=o.transaction_id
              OR o.provider='apple' AND s.original_transaction_id=o.original_transaction_id AND o.purchased_at>=s.started_at)
        )
    )
    SELECT
      (SELECT count(*)::int FROM filtered) total,
      COALESCE((SELECT json_agg(page ORDER BY GREATEST(purchased_at,adjusted_at) DESC,provider,transaction_id) FROM page),'[]') orders,
      (SELECT json_build_object('total',count(*)::int,
        'monthly',count(*) FILTER (WHERE plan='premium_monthly'),
        'quarterly',count(*) FILTER (WHERE plan='premium_quarterly'),
        'yearly',count(*) FILTER (WHERE plan='premium_yearly')) FROM active) active,
      (SELECT count(*)::int FROM orders WHERE environment='production' AND status IN ('paid','partially_refunded')
        AND plan IN ('premium_monthly','premium_quarterly','premium_yearly','remove_ads')
        AND (purchased_at AT TIME ZONE $7)::date=(now() AT TIME ZONE $7)::date) sales_today,
      (SELECT count(*)::int FROM orders WHERE environment='production' AND status IN ('refunded','partially_refunded')
        AND (adjusted_at AT TIME ZONE $7)::date=(now() AT TIME ZONE $7)::date) refunds_today
  `, values);
  const row = rows[0];
  return { orders: row.orders, total: row.total, active: row.active, salesToday: row.sales_today,
    refundsToday: row.refunds_today, timeZone: ORDER_REPORT_TIME_ZONE, page: filters.page, limit: filters.limit };
}
