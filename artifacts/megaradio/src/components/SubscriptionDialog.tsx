import { useAuth } from '@/hooks/useAuth';
import { isAdFreeSubscription } from '@/lib/premium';
import type { Offer } from '@/lib/subscription-offers';
import { PaywallModal } from './PaywallModal';
import { RemoveAdsOffer } from './modals/RemoveAdsOffer';

export default function SubscriptionDialog({ offer, close }: { offer: Offer; close: () => void }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return null;
  if (offer === 'remove_ads' && !isAdFreeSubscription(user?.subscription)) {
    return <RemoveAdsOffer key={user?._id} open onClose={close} />;
  }
  return <PaywallModal key={user?._id} open onClose={close}
    initialPlan={offer === 'remove_ads' ? undefined : offer} />;
}
