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
        o.environment,o.storefront,o.billing_country,o.purchase_device,o.checkout_origin,o.payment_method,acq.source acquisition_source,
        o.currency,o.amount,o.minor_units,u.username,u.email,u.full_name
      FROM orders o LEFT JOIN users u ON u.id=o.resolved_user_id
      LEFT JOIN account_acquisition acq ON acq.user_id=o.resolved_user_id
      WHERE ($1='all' OR o.provider=$1) AND ($2='all' OR COALESCE(o.environment,'unknown')=$2)
        AND ($3='all' OR o.status=$3)
        AND ($8='all' OR o.purchase_device=$8 OR o.checkout_origin=$8)
        AND ($4='' OR strpos(lower(concat_ws(' ',u.email,u.username,u.full_name,o.transaction_id,o.storefront,o.billing_country,o.purchase_device,o.checkout_origin,acq.source)),lower(ltrim($4,'@')))>0)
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
