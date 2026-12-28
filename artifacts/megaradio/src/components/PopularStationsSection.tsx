import { useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import StationCard from '@/components/ui/station-card';
import { InView } from '@/components/ui/in-view';
import { useTranslation } from '@/hooks/useTranslation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HOME_STATION_PAGE_SIZE, homeStationPageOptions, selectPopularHomeStations } from '@/lib/home-station-query';
import { homeStationGenreFor } from '@/lib/station-card-subtitle';

interface PopularStationsSectionProps {
  stations: any[];
  isPending: boolean;
  country: string;
  pageCount: number;
  onPlay: (station: any, playlistName?: string) => void | Promise<void>;
}

export default function PopularStationsSection({ stations, isPending, country, pageCount, onPlay }: PopularStationsSectionProps) {
  const { t, language } = useTranslation();
  const queryClient = useQueryClient();
  const refreshIcon = useRef<SVGSVGElement>(null);
  const rotationKey = `home-popular-page:${country}`;
  const [requestedPage, setRequestedPage] = useState(() => {
    try { return Number(sessionStorage.getItem(rotationKey)) || 1; } catch { return 1; }
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const page = Math.max(1, Math.min(requestedPage, pageCount));
  const { data: rotatedStations } = useQuery({
    ...homeStationPageOptions(country, page),
    enabled: page > 1,
    select: selectPopularHomeStations,
  });
  const visibleStations = rotatedStations?.length ? rotatedStations : stations;
  const subtitleGenre = homeStationGenreFor(country, language);

  function rememberPage(nextPage: number) {
    setRequestedPage(nextPage);
    try { sessionStorage.setItem(rotationKey, String(nextPage)); } catch { /* Storage can be unavailable. */ }
  }

  async function rotateStations() {
    if (isRefreshing) return;
    const icon = refreshIcon.current;
    if (icon?.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      icon.getAnimations().forEach(animation => animation.cancel());
      icon.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: 420, easing: 'ease-out' });
    }
    if (page >= pageCount) {
      rememberPage(1);
      return;
    }
    setIsRefreshing(true);
    try {
      const next = selectPopularHomeStations(await queryClient.fetchQuery(homeStationPageOptions(country, page + 1)));
      rememberPage(next.length > 0 ? page + 1 : 1);
    } catch {
      // Keep the current stations available if the next page cannot be loaded.
    } finally {
      setIsRefreshing(false);
    }
  }

  if (!isPending && visibleStations.length === 0) return null;
  return (
    <InView rootMargin="150px">
      {(inView) => (
        <div className="container">
            <div className="flex items-center justify-between gap-4 pb-4 md:pb-[23px]">
            <h2 className="section-header">
              {t('homepage_popular_stations', 'Popular Stations')}
            </h2>
            <button type="button" disabled={isPending || pageCount <= 1} aria-disabled={isRefreshing}
              aria-label={language === 'tr' ? 'İstasyonları değiştir' : language === 'de' ? 'Sender wechseln' : 'Change stations'}
              onClick={() => void rotateStations()}
              className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-[#292929] bg-[#1c1c1c] text-white before:absolute before:-inset-1.5 disabled:opacity-40 aria-disabled:text-[#FF4199] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ff2f92] hover:bg-[#292929]">
              <RefreshCw ref={refreshIcon} size={20} strokeWidth={1.5} className="origin-center" aria-hidden="true" />
            </button>
            </div>
            <div className="relative">
              <div className="home-station-grid" data-testid="home-popular-stations" aria-busy={isRefreshing || isPending}>
                {!isPending && inView ? visibleStations.map((station, i) => (
                  <StationCard key={`popular-${station._id || i}`} station={station} onPlay={onPlay} showVotes={true} headingLevel={3}
                    subtitleGenre={subtitleGenre(station, i)} />
                )) : Array.from({ length: isPending ? HOME_STATION_PAGE_SIZE : visibleStations.length }, (_, index) => (
                  <div key={index} aria-hidden="true" className="h-[102px] motion-safe:animate-pulse rounded-[10px] bg-[#2f2f2f] lg:h-[130px]" />
                ))}
              </div>
            </div>
        </div>
      )}
    </InView>
  );
}
