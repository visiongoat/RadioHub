export const premiumPlans = ['premium_yearly', 'premium_quarterly', 'premium_monthly'] as const;
export type PremiumPlan = typeof premiumPlans[number];
export type Offer = PremiumPlan | 'remove_ads';

export function isOffer(value: unknown): value is Offer {
  return value === 'remove_ads' || premiumPlans.some(id => value === id);
}

export function offerUrl(language: string, offer: Offer = 'premium_yearly') {
  return `/${language}?offer=${offer}`;
}
