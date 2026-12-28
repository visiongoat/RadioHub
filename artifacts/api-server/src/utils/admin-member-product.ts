import { adminSubscriptionPatch } from './admin-subscription-patch';

const months = new Map([
  ['remove_ads', 12], ['premium_monthly', 1], ['premium_quarterly', 3], ['premium_yearly', 12],
]);

/** Admin gifts run for calendar months and never renew. Clamp the last day in UTC. */
export function adminMemberProduct(plan: unknown, now = new Date()) {
  const count = typeof plan === 'string' && months.get(plan);
  if (!count) return null;
  const end = new Date(now);
  end.setUTCMonth(end.getUTCMonth() + count + 1, 0);
  end.setUTCDate(Math.min(end.getUTCDate(), now.getUTCDate()));
  const { patch } = adminSubscriptionPatch({ plan, isActive: true, expiresAt: end.toISOString() }, null, now);
  return patch && { ...patch, renewsAt: null, isTrial: false };
}
