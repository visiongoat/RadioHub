import { useCallback, useState, type ReactElement } from 'react';
import AdSenseUnit from '@/components/ads/DeferredAdSenseUnit';
import { AD_SLOTS } from '@/lib/advertising-placements';

const PREVIEW_COUNT = 4;
export const STATION_GRID = 'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-6 xl:auto-rows-[minmax(118.5px,auto)]';
// Match two normal desktop cards plus the shared gap. The label sits above the grid.
const AD_HEIGHT = 2 * 118.5 + 24;

export function StationSimilarGrid({ withAd, moreLabel, children }: {
  withAd: boolean;
  moreLabel: string;
  children: ReactElement[];
}) {
  const [unavailable, setUnavailable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const releaseSpace = useCallback(() => setUnavailable(true), []);
  const showAd = withAd && !unavailable && children.length >= PREVIEW_COUNT;
  const collapsed = showAd && !expanded && children.length > PREVIEW_COUNT;

  return (
    <>
      <div className={STATION_GRID}>
        {showAd && (
          <div className="hidden xl:block row-span-2 min-w-0" data-ad-section="station-similar">
            <AdSenseUnit adSlot={AD_SLOTS.stationContent} creativeHeight={AD_HEIGHT} fullWidthResponsive={false}
              onUnavailable={releaseSpace} className="[&>div:first-child]:mb-1" />
          </div>
        )}
        {collapsed ? children.slice(0, PREVIEW_COUNT) : children}
      </div>
      {collapsed && (
        <div className="flex justify-center pt-10">
          <button type="button" className="min-w-[110px] rounded-full bg-white/20 px-6 py-3 text-[15px] font-bold leading-[21px] transition-colors hover:bg-white/30"
            onClick={() => setExpanded(true)}>
            {moreLabel}
          </button>
        </div>
      )}
    </>
  );
}
