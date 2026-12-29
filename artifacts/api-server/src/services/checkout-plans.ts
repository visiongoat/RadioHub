// New sales only. Receipt verification, historical orders and account access
// must still recognize previously issued entitlements.
export const premiumCheckoutPlans = ["premium_monthly", "premium_quarterly", "premium_yearly"] as const;
export const checkoutPlans = new Set<string>([...premiumCheckoutPlans, "remove_ads"]);
