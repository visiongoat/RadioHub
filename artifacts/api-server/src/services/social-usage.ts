import { subscriptionAccess } from '@workspace/db-shared/subscription-access';
import { getPostgresPool } from '../postgres-runtime';

type DB = { query: Function };
type Subscription = { plan?: string; is_active?: boolean; expires_at?: string | Date | null };

export function hasSocialPremium(subscription?: Subscription | null) {
  return subscriptionAccess({
    plan: subscription?.plan,
    isActive: subscription?.is_active,
    expiresAt: subscription?.expires_at,
  }).active && subscription?.plan !== 'remove_ads';
}

export async function isSocialPremium(actor: string, db: DB = getPostgresPool()) {
  const { rows } = await db.query('SELECT plan,is_active,expires_at FROM subscriptions WHERE user_id=$1', [actor]);
  return hasSocialPremium(rows[0]);
}
