import { useLayoutEffect, useRef, type MouseEvent } from 'react';
import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useParams, useRoute } from 'wouter';
import { SeoHead } from '@/components/SeoHead';
import StationCard from '@/components/ui/station-card';
import { GenrePageTitle } from '@/components/layout/genre-page-title';
import { CODE_TO_COUNTRY, SEO_LANGUAGES, GENRE_STATIONS_PAGE_SIZE, MAX_GENRE_DIRECTORY_PAGE } from '@workspace/seo-shared/seo-config';
import { useTranslation } from '@/hooks/useTranslation';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useGenreDirectoryPagination } from '@/hooks/useGenrePageState';
import { getGenrePageLabels } from '@/utils/genre-page-labels';
import { stationQueryFreshness } from '@/lib/station-query-policy';
import type { StationWithCountry } from '@workspace/db-shared/schema';
import { availableStations } from '@/utils/station-availability';

interface GenreLandingProps {
  selectedCountry?: string;
}

interface GenreStationPage {
  stations: StationWithCountry[];
  total: number;
  page: number;
  pages?: number;
}

export default function GenreLanding({ selectedCountry }: GenreLandingProps) {
  const { t, language, localeTranslations } = useTranslation();
  const { playStation } = useGlobalPlayer();
  const labels = getGenrePageLabels(language, localeTranslations);
  const { getLocalizedUrl } = useSeoRouting();
  const { slug: paramsSlug } = useParams<{ slug: string }>();
  const stationsPerPage = GENRE_STATIONS_PAGE_SIZE;
  
  // Extract country from URL route parameters
  const [, paramsLang] = useRoute("/:lang/:section/:slug");  // Includes localized genre segments.
  const [, paramsDefault] = useRoute("/genres/:slug");      // For /genres/classical
  
  // Get slug from multiple sources (priority: useParams > route params)
  const slug = paramsSlug || paramsLang?.slug || paramsDefault?.slug;
  
  const urlCode = paramsLang?.lang;
  const isLanguageCode = urlCode ? SEO_LANGUAGES.some(l => l.code === urlCode && l.enabled) : false;
  const urlCountryCode = (urlCode && !isLanguageCode) ? urlCode : null;
  const urlCountryName = urlCountryCode ? (CODE_TO_COUNTRY[urlCountryCode] || 'all') : null;
  
  const requestedCountry = (selectedCountry && selectedCountry !== 'all' && selectedCountry !== urlCountryName)
    ? selectedCountry 
    : (urlCountryName || selectedCountry || 'all');
  const currentCountry = requestedCountry === 'global' ? 'all' : requestedCountry;
  const {
    currentPage, currentCountry: stationCountry, isPublic, validPage, pageHref,
  } = useGenreDirectoryPagination(currentCountry, urlCountryName || 'all');
  
  const { data: genre, isLoading: genreLoading, isError: genreError, refetch: retryGenre, isFetching: genreFetching } = useQuery<{name: string, slug: string}>({
    queryKey: [`/api/genres/slug/${slug}`],
    enabled: !!slug
  });


  const stationQuery = useInfiniteQuery({
    queryKey: [`/api/genres/${slug}/stations`, currentPage, stationsPerPage, stationCountry, urlCountryCode],
    initialPageParam: currentPage,
    ...stationQueryFreshness,
    queryFn: async ({ pageParam, signal }): Promise<GenreStationPage> => {
      const params = new URLSearchParams({ page: String(pageParam), limit: String(stationsPerPage) });
      if (stationCountry !== 'all') params.set('country', stationCountry);
      const response = await fetch(`/api/genres/${slug}/stations?${params}`, { signal });
      if (!response.ok) throw new Error('Failed to fetch stations');
      const result: GenreStationPage = await response.json();
      if (result.page !== pageParam) throw new Error('Unexpected genre station page');
      return result;
    },
    getNextPageParam: lastPage => {
      const pageCount = lastPage.pages ?? Math.ceil(lastPage.total / stationsPerPage);
      return lastPage.stations.length > 0 && lastPage.page < Math.min(pageCount, MAX_GENRE_DIRECTORY_PAGE)
        ? lastPage.page + 1 : undefined;
    },
    enabled: !!slug && validPage,
  });

  const stations = [...new Map(stationQuery.data?.pages.flatMap(page =>
    page.stations.map(station => [station._id, station] as const))).values()];
  const visibleStations = availableStations(stations);
  const nextPage = (stationQuery.data?.pages.at(-1)?.page ?? currentPage) + 1;
  const stationGrid = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<{ scope: string; index: number } | null>(null);
  const scope = JSON.stringify([slug, stationCountry, currentPage]);

  useLayoutEffect(() => {
    const request = nextFocus.current;
    if (!request) return;
    if (request.scope !== scope || stationQuery.isFetchNextPageError) nextFocus.current = null;
    else if (visibleStations.length > request.index) {
      nextFocus.current = null;
      stationGrid.current?.children[request.index]?.querySelector<HTMLElement>('a,button')?.focus();
    }
  }, [scope, stationQuery.isFetchNextPageError, visibleStations.length]);

  function loadMore(event: MouseEvent<HTMLAnchorElement | HTMLButtonElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (stationQuery.isFetching || !stationQuery.hasNextPage) return;
    if (event.detail === 0) nextFocus.current = { scope, index: visibleStations.length };
    void stationQuery.fetchNextPage({ cancelRefetch: false });
  }

  // NOTE (2026-07-01, Ahrefs "H1 tag missing or empty"): we intentionally do NOT
  // gate the whole page behind `genreLoading` any more. The heading below is the
  // page's single <h1>; a full-page loading spinner meant a crawler that snapshot
  // the rendered DOM before the genre query resolved saw ZERO <h1>. `genreName`
  // already has a synchronous slug-derived fallback, so the header/H1 render
  // immediately; only the station grid shows its own skeleton while it loads.
  void genreLoading;
  const genreName = genreDisplayName({ slug, name: genre?.name }, language);
  const gridClass = 'grid grid-cols-1 gap-x-[21px] gap-y-4 md:grid-cols-2 lg:grid-cols-3 lg:gap-y-5';

  return (
    <>
      <SeoHead pageType="genres" genreName={genreName} />
      
      <div className="min-h-screen bg-[#0e0e0e]">
        <GenrePageTitle title={genreName || labels.genres}
          parent={{ label: labels.genres, href: getLocalizedUrl('/genres') }} />

        <div className="container pb-12 pt-5 max-sm:!px-5 md:pb-20">

            {genreError || stationQuery.isLoadingError || !slug || !validPage ? (
              <p role="alert" className="py-5 text-white/70">{labels.error} <button disabled={genreFetching || stationQuery.isFetching || !slug || !validPage} onClick={() => { void retryGenre(); void stationQuery.refetch(); }} className="underline">{labels.retry}</button></p>
            ) : stationQuery.isLoading ? (
              <div role="status" aria-label={labels.loading} className={gridClass}>
                {Array.from({ length: 9 }).map((_, i) => (
                  <div key={i} className="h-[102px] animate-pulse rounded-[10px] bg-[#2f2f2f] lg:h-[130px]" />
                ))}
              </div>
            ) : (
              <>
                {visibleStations.length === 0 && <p role="status" className="py-5 text-white/70">{labels.emptyStations}</p>}
                <div className={gridClass} ref={stationGrid} aria-busy={stationQuery.isFetchingNextPage}>
                  {visibleStations.map(station => (
                    <StationCard
                      key={station._id}
                      station={station}
                      onPlay={selected => playStation(selected, visibleStations)}
                      variant="genre"
                      countryScoped={stationCountry !== 'all'}
                      headingLevel={2}
                    />
                  ))}
                </div>
                
                {stationQuery.hasNextPage && (
                  <div className="pt-[30px] text-center [overflow-anchor:none] md:pt-10">
                    {stationQuery.isFetchNextPageError && <p role="alert" className="mb-3 text-sm text-white/70">{labels.error}</p>}
                    {(() => {
                      const label = stationQuery.isFetchingNextPage ? labels.loading : stationQuery.isFetchNextPageError
                        ? labels.retry : t('see_more', language === 'tr' ? 'Daha Fazla' : 'See More');
                      const className = 'inline-flex min-h-11 items-center justify-center rounded-full bg-white/20 px-[21px] text-sm font-bold text-white transition-colors hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF4199] aria-disabled:cursor-wait md:min-w-[110px] md:text-[15px]';
                      return isPublic
                        ? <a href={pageHref(nextPage)} rel="next" onClick={loadMore} aria-disabled={stationQuery.isFetching || undefined} className={className}>{label}</a>
                        : <button type="button" onClick={loadMore} aria-disabled={stationQuery.isFetching || undefined} className={className}>{label}</button>;
                    })()}
                  </div>
                )}
              </>
            )}
        </div>
      </div>
    </>
  );
}
