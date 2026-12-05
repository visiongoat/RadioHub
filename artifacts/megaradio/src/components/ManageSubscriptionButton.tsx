import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/queryClient';
import { useAuth, type User } from '@/hooks/useAuth';
import { useTranslation } from '@/hooks/useTranslation';
import { subscriptionCopy } from '@/lib/subscription-copy';
import { profileAccountCopy } from '@/lib/profile-account-copy';

const apple = { name: 'App Store', url: 'https://apps.apple.com/account/subscriptions' };
const google = { name: 'Google Play', url: 'https://play.google.com/store/account/subscriptions' };
const stores: Readonly<Record<string, { name: string; url: string; icon?: string }>> = {
  ios: apple, macos: apple, apple, android: google, google,
  amazon: {
    name: 'Amazon Appstore',
    url: 'https://www.amazon.com/yourmembershipsandsubscriptions',
    icon: '/images/about-applications/amazon.svg',
  },
};

export function ManageSubscriptionButton({ subscription }: { subscription?: User['subscription'] } = {}) {
  const { user } = useAuth();
  const { language } = useTranslation();
  const copy = subscriptionCopy(language);
  const accountCopy = profileAccountCopy(language);
  const billing = subscription ?? user?.subscription;
  const platform = billing?.platform?.toLowerCase();
  const store = platform && Object.hasOwn(stores, platform) ? stores[platform] : undefined;
  const busy = useRef(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<'unlinked' | 'unavailable'>();
  async function manage() {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    setError(undefined);
    try {
      const result = await apiFetch('/api/subscription/portal', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ locale: language }),
      });
      if (result.status === 404) { setError('unlinked'); return; }
      if (!result.ok) throw new Error('Billing portal unavailable');
      const data = await result.json();
      const url = new URL(data.portalUrl);
      if (url.protocol !== 'https:' || !['customer-portal.paddle.com', 'sandbox-customer-portal.paddle.com', 'billing.stripe.com'].includes(url.hostname)) throw new Error('Invalid portal');
      window.location.assign(url.href);
    } catch { setError('unavailable'); }
    finally { busy.current = false; setLoading(false); }
  }
  if (store) return <div className="space-y-2">
    <p className="text-sm text-[#a3a3a3]">{store.name}</p>
    <Button asChild variant="outline" className="min-h-11 border-white/20 bg-transparent">
      <a href={store.url} target="_blank" rel="noopener noreferrer">
        {store.icon && <img src={store.icon} alt="" width={16} height={16} className="size-4 shrink-0 invert" />}
        {copy.manage}
      </a>
    </Button>
  </div>;

  return <div className="space-y-2">
    {billing?.paddleBillingKind === 'one_time' && <p className="text-sm text-[#a3a3a3]">{accountCopy.oneTime}</p>}
    <Button type="button" variant="outline" onClick={manage} disabled={loading} className="min-h-11 border-white/20 bg-transparent">
      {loading ? copy.checking : copy.manage}
    </Button>
    {error && <p role="alert" className="text-sm text-amber-400">{error === 'unlinked' ? accountCopy.billingUnlinked : accountCopy.billingUnavailable}</p>}
  </div>;
}
