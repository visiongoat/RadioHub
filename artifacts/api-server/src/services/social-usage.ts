import type { Response } from 'express';
import { subscriptionAccess } from '@workspace/db-shared/subscription-access';
import { getPostgresPool } from '../postgres-runtime';

type DB = { query: Function };
type Subscription = { plan?: string; is_active?: boolean; expires_at?: string | Date | null };
export const socialLimits = {
  free: { follow: 10, following: 150 },
  premium: { follow: 50, following: 2000 },
} as const;
type Feature = keyof typeof socialLimits.free;
export type SocialUsage = {
  premium: boolean;
  resetsAt: string;
  remaining: Record<Feature, number>;
};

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

export class SocialError extends Error {
  constructor(
    public code: 'SOCIAL_LIMIT' | 'REQUEST_PENDING' | 'REQUEST_DECLINED' | 'REQUEST_UNAVAILABLE' | 'CONTACT_UNAVAILABLE' | 'ALREADY_FOLLOWING',
    public feature?: Feature, public usage?: SocialUsage,
  ) { super(code); }
}

export function respondSocialError(res: Response, error: unknown) {
  if (!(error instanceof SocialError)) return false;
  const { code, feature, usage } = error;
  res.set('Cache-Control', 'private, no-store');
  res.status(code === 'ALREADY_FOLLOWING' ? 400 : 403).json({ code, error: code, feature, usage });
  return true;
}

/** Serializes writes by account across API workers, platforms and feature entry points.
 * Acquire a conversation/group lock first when needed. Use a separate SELECT for
 * the snapshot, so a waiter sees the preceding transaction's committed changes. */
export async function lockSocialAccount(db: DB, actor: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('social:' || $1::text,0))", [actor]);
}

async function snapshot(db: DB, actor: string) {
  const { rows } = await db.query(`
    SELECT s.plan,s.is_active,s.expires_at,clock.day::text AS today,
      (clock.day+1)::timestamp AT TIME ZONE 'UTC' AS resets,
      d.follows,
      (SELECT count(*)::int FROM user_follows WHERE follower_id=$1) AS following_count
    FROM (SELECT (statement_timestamp() AT TIME ZONE 'UTC')::date AS day) clock
    LEFT JOIN subscriptions s ON s.user_id=$1
    LEFT JOIN social_daily_usage d ON d.user_id=$1 AND d.day=clock.day`, [actor]);
  const row = rows[0];
  const premium = hasSocialPremium(row);
  const limits = premium ? socialLimits.premium : socialLimits.free;
  const follows = Number(row.follows ?? 0);
  const usage: SocialUsage = {
    premium, resetsAt: new Date(row.resets).toISOString(),
    remaining: {
      follow: Math.max(0, limits.follow - follows),
      following: Math.max(0, limits.following - row.following_count),
    },
  };
  return { usage, today: row.today, follows };
}

export async function getSocialUsage(actor: string, db: DB = getPostgresPool()) {
  return (await snapshot(db, actor)).usage;
}

// Follow-backs still count towards the total. Count a daily follow only if
// the edge is inserted successfully in the same transaction.
export async function consumeFollow(db: DB, actor: string, followsBack: boolean): Promise<SocialUsage> {
  await lockSocialAccount(db, actor);
  const { usage, today, follows } = await snapshot(db, actor);
  if (!usage.remaining.following) throw new SocialError('SOCIAL_LIMIT', 'following', usage);
  if (!followsBack) {
    if (!usage.remaining.follow) throw new SocialError('SOCIAL_LIMIT', 'follow', usage);
    await db.query(`
      INSERT INTO social_daily_usage(user_id,day,follows) VALUES($1,$2,$3)
      ON CONFLICT(user_id) DO UPDATE SET day=EXCLUDED.day, follows=EXCLUDED.follows`,
      [actor, today, follows + 1]);
    usage.remaining.follow--;
  }
  usage.remaining.following--;
  return usage;
}

export async function withSocialTransaction<T>(work: (db: DB) => Promise<T>): Promise<T> {
  const db = await getPostgresPool().connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { db.release(); }
}
