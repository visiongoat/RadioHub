import { useCallback, useState } from 'react';
import AdSenseUnit from '@/components/ads/DeferredAdSenseUnit';
import { AD_SLOTS } from '@/lib/advertising-placements';

/** Reserve the label and slot together. Return both on confirmed no-fill. */
export function StationAdBanner({ adSlot = AD_SLOTS.stationContent }: { adSlot?: string }) {
  const [unavailable, setUnavailable] = useState(false);
  const releaseSpace = useCallback(() => setUnavailable(true), []);
  if (unavailable) return null;

  return (
    <AdSenseUnit adSlot={adSlot} creativeHeight={100} fullWidthResponsive={false}
      onUnavailable={releaseSpace} />
  );
}
