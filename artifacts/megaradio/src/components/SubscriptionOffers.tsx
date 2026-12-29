import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Redirect, useLocation, useSearch } from 'wouter';
import { getExplicitLanguageFromPath } from '@workspace/seo-shared/language-preference';
import { isOffer, offerUrl, type Offer } from '@/lib/subscription-offers';
import { OpenOffer } from './OfferLink';

const Dialog = lazy(() => import('./SubscriptionDialog'));

// Bookmarks, cached clients and old payment return links still work. Never
// forward unrelated checkout parameters to the home page.
export function LegacyOfferRedirect({ language }: { language: string }) {
  const plan = new URLSearchParams(useSearch()).get('plan');
  return <Redirect replace to={offerUrl(language, isOffer(plan) ? plan : 'premium_yearly')} />;
}

export function SubscriptionOffers({ children }: { children: ReactNode }) {
  const [path, navigate] = useLocation();
  const search = useSearch();
  const [offer, open] = useState<Offer | null>(null);
  useEffect(() => { open(null); }, [path]);
  useEffect(() => {
    const params = new URLSearchParams(search);
    const requested = params.get('offer');
    if (isOffer(requested) && getExplicitLanguageFromPath(path) && /^\/[a-z]{2}\/?$/.test(path)) {
      // Consume the link once. Reloading or coming back must not reopen it.
      params.delete('offer');
      open(requested);
      navigate(path + (params.size ? '?' + params : '') + window.location.hash, { replace: true });
    }
  }, [path, search, navigate]);

  return <OpenOffer.Provider value={open}>
    {children}
    {offer && <Suspense fallback={null}><Dialog offer={offer} close={() => open(null)} /></Suspense>}
  </OpenOffer.Provider>;
}
