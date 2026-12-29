import { useQuery } from '@tanstack/react-query';
import { isOffer } from '@/lib/subscription-offers';
import { type PlanInfo } from '@/lib/premium';

export function useSubscriptionPlans(enabled = true) {
  const query = useQuery<{ plans: PlanInfo[]; providerAvailable?: boolean }>({
    queryKey: ['/api/subscription/plans'], staleTime: 60_000, enabled,
  });
  const plans = Array.isArray(query.data?.plans) ? query.data.plans
    .filter(plan => isOffer(plan.planId))
    .map(plan => {
      // A stale catalog may still refer to the former one-time price. Keep the
      // selection disabled instead of silently switching a listener to Premium.
      if (plan.planId !== 'remove_ads' || (plan.checkoutAvailable === true &&
          plan.billingInterval === 'year' && plan.billingFrequency === 1 &&
          plan.amount === 599 && plan.currency?.toUpperCase() === 'EUR')) return plan;
      return { ...plan, amount: 0, billingInterval: null, billingFrequency: null, checkoutAvailable: false };
    }) : [];
  const canCheckout = (id: string) => !query.isError && !query.isPending && query.data?.providerAvailable !== false &&
    plans.some(plan => plan.planId === id && plan.checkoutAvailable !== false);
  return { ...query, plans, canCheckout };
}
