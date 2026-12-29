import { socialError } from '@/lib/social-access';

export function followFeedback(error: unknown, language: string, premiumHref: string) {
  const restriction = socialError(error, language);
  if (!restriction) return;
  return {
    title: restriction.text,
    description: restriction.showPremium
      ? <a href={premiumHref} className="font-semibold text-[#FF75B5] underline">Premium</a>
      : undefined,
  };
}
