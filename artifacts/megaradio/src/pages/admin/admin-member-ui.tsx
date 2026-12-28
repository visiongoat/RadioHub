import { useState } from 'react';
import { subscriptionAccess } from '@workspace/db-shared/subscription-access';
import { Crown, ShieldCheck } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';

export interface UserSubscription {
  plan: 'none' | 'remove_ads' | 'premium_monthly' | 'premium_quarterly' | 'premium_yearly' | 'premium_lifetime';
  platform: 'ios' | 'android' | 'tvos' | 'macos' | 'web' | 'stripe' | 'paddle' | 'admin';
  productId?: string;
  transactionId?: string;
  originalTransactionId?: string;
  expiresAt?: string | null;
  startedAt?: string;
  renewsAt?: string | null;
  lastVerifiedAt?: string;
  isTrial?: boolean;
  isActive: boolean;
  cancelledAt?: string;
}

export interface UserProfile {
  profileGender?: 'female' | 'male' | 'other' | 'undisclosed' | null;
  deviceCountryCode?: string | null;
  banned?: boolean;
  profileCountryCode?: string | null;
  _id: string;
  email: string;
  fullName?: string;
  username?: string | null;
  devices?: string[];
  firstName?: string;
  lastName?: string;
  avatar?: string;
  profilePicture?: string;
  authProvider?: string;
  googleId?: string;
  followers?: number;
  favorites?: number;
  subscription?: UserSubscription | null;
  createdAt?: string;
  updatedAt?: string;
  isActive?: boolean;
}

export const DEVICE_LABELS: Record<string, string> = {
  web: "Web", iphone: "iPhone", ipad: "iPad", ios: "iOS", android: "Android",
  "android-tablet": "Android tablet", macos: "Mac", windows: "Windows", desktop: "Desktop",
  tvos: "Apple TV", androidtv: "Android TV", firetv: "Fire TV", tizen: "Samsung TV",
  webos: "LG TV", tv: "TV", mobile: "Mobile",
};

export const planNames: Record<string, string> = {
  none: 'Free', remove_ads: 'No Ads', premium_monthly: 'Premium · Monthly',
  premium_quarterly: 'Premium · Quarterly', premium_yearly: 'Premium · Yearly',
  premium_lifetime: 'Premium · Lifetime',
};

export function MemberAvatar({ user, large }: { user: Partial<UserProfile>; large?: boolean }) {
  const name = user.fullName || user.username || user.email || 'User';
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return <Avatar className={large ? 'size-20 text-2xl' : 'size-8 text-xs'}>
    <AvatarImage src={user.avatar || user.profilePicture || undefined} alt="" referrerPolicy="no-referrer" />
    <AvatarFallback className="bg-[#ea348c] font-semibold text-white">{initials}</AvatarFallback>
  </Avatar>;
}

export function MemberCountry({ user, full }: { user: UserProfile; full?: boolean }) {
  const [unavailable, setUnavailable] = useState<string>();
  const code = user.profileCountryCode || user.deviceCountryCode;
  if (!code || !/^[A-Z]{2}$/.test(code)) return <span aria-label="Country unknown">—</span>;
  const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  const source = user.profileCountryCode ? 'Profile' : 'Mobile device';
  return <span title={name + ' · ' + source} className="inline-flex items-center gap-2 align-middle font-medium">
    {unavailable === code
      ? <span aria-hidden="true">{String.fromCodePoint(...[...code].map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65))}</span>
      : <img alt="" width="20" height="15" className="h-[15px] w-5 object-cover" src={`/flags/${code.toLowerCase()}-40.webp`}
          onError={() => setUnavailable(code)} />}
    {full ? <span>{name} <span className="text-xs font-normal text-slate-500">· {source}</span></span> : code}
  </span>;
}

export function getSubscriptionBadge(sub?: UserSubscription | null) {
  const access = subscriptionAccess(sub);
  if (access.status === 'expired') return <span className="member-plan bg-slate-100 text-slate-600">Expired</span>;
  if (access.status === 'invalid_expiry') return <span title="Missing or invalid expiry" className="member-plan bg-amber-50 text-amber-800">Check expiry</span>;
  if (!sub || !access.active) return null;
  const noAds = sub.plan === 'remove_ads';
  const Icon = noAds ? ShieldCheck : Crown;
  const label = planNames[sub.plan] + (sub.isTrial ? ' · Trial' : '');
  return <span title={label} aria-label={label} className={'member-plan ' + (noAds
    ? 'bg-sky-50 text-sky-800 ring-sky-200' : 'bg-violet-50 text-violet-800 ring-violet-200')}>
    <Icon className="size-3.5" strokeWidth={2} />{noAds ? 'No Ads' : 'Premium'}
  </span>;
}
