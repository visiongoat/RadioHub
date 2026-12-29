import { CODE_TO_COUNTRY, getCountryCodeFromName } from '@workspace/seo-shared/seo-config';
import { normalizeVisitorCountry } from "../middleware/visitor-client-context";

/** These optional self-declared details are exposed only by the authenticated admin response. */
export function adminProfileDiscovery(user: { preferences?: Record<string, unknown> }) {
  const preferences = user.preferences || {};
  const gender = preferences.profileGender;
  const country = preferences.profileCountryCode;
  return {
    profileGender: typeof gender === 'string' && ['female','male','other','undisclosed'].includes(gender) ? gender : null,
    profileCountryCode: typeof country === 'string' && /^[A-Z]{2}$/.test(country) ? country : null,
  };
}

// Web settings store a country name in location. Only accept an exact
// match or an ISO code. The radio catalogue selection is independent.
function webProfileCountry(location: unknown) {
  if (typeof location !== 'string') return null;
  const value = location.trim();
  return normalizeVisitorCountry(value) ?? normalizeVisitorCountry(
    getCountryCodeFromName(value) ?? Object.entries(CODE_TO_COUNTRY).find(([, name]) => name === value)?.[0]
  );
}

// Explicit projection shared by list and details. Never serialize source,
// raw provider receipts, purchase tokens or the entire preferences object.
export function adminMemberSummary(user: any) {
  const [firstName, ...rest] = (user.fullName || 'User').split(' ');
  const profile = adminProfileDiscovery(user);
  const loginCountry = ['device', 'network', 'history'].includes(user.loginCountrySource)
    ? normalizeVisitorCountry(user.loginCountryCode) : null;
  const sub = user.subscription;
  return {
    _id: user._id, email: user.email, fullName: user.fullName || '',
    firstName, lastName: rest.join(' '),
    avatar: user.avatar || '', profilePicture: user.profilePicture || '',
    ...profile,
    profileCountryCode: normalizeVisitorCountry(profile.profileCountryCode) ?? webProfileCountry(user.location),
    registrationCountryCode: normalizeVisitorCountry(user.registrationCountryCode),
    networkCountryCode: normalizeVisitorCountry(user.networkCountryCode),
    networkCountryAt: user.networkCountryAt ?? null,
    deviceCountryCode: normalizeVisitorCountry(user.deviceCountryCode),
    loginCountryCode: loginCountry,
    loginCountrySource: loginCountry ? user.loginCountrySource : null,
    signInChannel: user.signInChannel ?? null,
    authProvider: user.authProvider || 'email', username: user.username || null,
    devices: user.devices || [], googleId: user.googleId || '',
    followers: user.followersCount || 0, favorites: user.favoriteCount || 0,
    subscription: sub ? {
      plan: sub.plan, platform: sub.platform, isActive: sub.isActive, isTrial: sub.isTrial,
      productId: sub.productId, transactionId: sub.transactionId,
      originalTransactionId: sub.originalTransactionId,
      startedAt: sub.startedAt, expiresAt: sub.expiresAt, cancelledAt: sub.cancelledAt,
      lastVerifiedAt: sub.lastVerifiedAt, renewsAt: sub.renewsAt,
      paddleBillingKind: sub.paddleBillingKind, paddleSubscriptionId: sub.paddleSubscriptionId,
    } : null,
    createdAt: user.createdAt, updatedAt: user.updatedAt,
    isActive: user.isActive !== false,
    banned: user.status === 'suspended' && user.adminBanned === true,
  };
}
