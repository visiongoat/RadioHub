import { genreDisplayName, genreSearchQuery } from '@workspace/seo-shared/genre-localization';
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { GenrePageTitle } from "@/components/layout/genre-page-title";
import { Pagination, PaginationContent, PaginationItem } from "@/components/ui/pagination";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { useTranslation } from "@/hooks/useTranslation";
import { useGenreMobileViewport, useGenrePagination } from '@/hooks/useGenrePageState';
import { getGenrePageLabels } from '@/utils/genre-page-labels';
import './genres.css';

interface Genre {
  _id: string;
  name: string;
  slug: string;
  total_stations: number;
  stationCount?: number;
}

interface GenresResponse {
  data: Genre[];
  count: number;
  currentPage: number;
  perPage: number;
  totalPages: number;
}

function getPreferredCountryCode(selectedCountry?: string) {
  if (!selectedCountry || selectedCountry === 'all' || selectedCountry === 'global') {
    return null;
  }
  
  // Instead of country codes, pass the actual country name for exact matching
  // The backend API expects country names, not ISO codes
  return selectedCountry;
}

export default function GenresPage({ 
  selectedCountry = "all", 
  onCountryChange 
}: { 
  selectedCountry?: string; 
  onCountryChange?: (country: string) => void; 
}) {
  const { getLocalizedUrl } = useSeoRouting();
  const { t, language, localeTranslations } = useTranslation();
  const labels = getGenrePageLabels(language, localeTranslations);
  const [searchQuery, setSearchQuery] = useState("");
  const canonicalSearch = genreSearchQuery(searchQuery, language);
  const isMobile = useGenreMobileViewport();
  const limit = isMobile ? 9 : 27;
  const countryParam = getPreferredCountryCode(selectedCountry) || 'global';
  const isGlobal = countryParam === 'global';
  const filterScope = JSON.stringify([countryParam, canonicalSearch, limit]);
  const { currentPage, pageHref } = useGenrePagination(filterScope);
  const searchInput = useRef<HTMLInputElement>(null);

  const genreQuery = useInfiniteQuery({
    queryKey: ['/api/genres/precomputed', currentPage, canonicalSearch, countryParam, limit],
    initialPageParam: currentPage,
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({
        countryName: countryParam,
        page: pageParam.toString(),
        limit: String(limit),
        search: canonicalSearch,
        excludeFeatured: String(!canonicalSearch),
      });
      
      const response = await fetch(`/api/genres/precomputed?${params}`, { signal });
      if (!response.ok) throw new Error('Failed to fetch genres');
      return await response.json() as GenresResponse;
    },
    getNextPageParam: (lastPage, _pages, lastPageNumber) =>
      !isGlobal && lastPage.data.length > 0 && lastPageNumber < lastPage.totalPages ? lastPageNumber + 1 : undefined,
    placeholderData: (previous, previousQuery) => isGlobal
      && previousQuery?.queryKey[2] === canonicalSearch
      && previousQuery.queryKey[3] === countryParam
      && previousQuery.queryKey[4] === limit ? previous : undefined,
    staleTime: 7 * 24 * 60 * 60 * 1000, // 7 days
  });

  // Fetch popular genres from 7-day cache (top 5 by station count)
  const { data: popularGenresResponse, isLoading: popularLoading, isError: popularError, refetch: retryPopular, isFetching: popularFetching } = useQuery<Genre[]>({
    queryKey: ['/api/genres/popular', countryParam],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        countryName: countryParam,
        page: '1',
        limit: '5'
      });
      
      const response = await fetch(`/api/genres/precomputed?${params}`, { signal });
      if (!response.ok) throw new Error('Failed to fetch popular genres');
      const data = await response.json();
      return data.data; // Return just the genres array
    },
    staleTime: 7 * 24 * 60 * 60 * 1000, // 7 days
  });

  const popularGenres = popularGenresResponse || [];
  const genres = [...new Map(
    genreQuery.data?.pages.flatMap(page => page.data.map(genre => [genre.slug, genre] as const)),
  ).values()];
  const nextPage = currentPage + (genreQuery.data?.pages.length ?? 1);
  const totalPages = genreQuery.data?.pages[0]?.totalPages ?? 0;
  const loadingPage = genreQuery.isLoading || genreQuery.isPlaceholderData;
  const railRef = useRef<HTMLDivElement>(null);
  const genreGrid = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<{ scope: string; index: number } | null>(null);
  const focusScope = JSON.stringify([filterScope, currentPage]);
  const [trackEdges, setTrackEdges] = useState({ atStart: true, atEnd: true });

  useEffect(() => {
    const rail = railRef.current;
    if (!rail || !popularGenresResponse?.length) return;
    const update = () => {
      const offset = Math.abs(rail.scrollLeft);
      const atStart = offset <= 1;
      const atEnd = rail.scrollWidth - rail.clientWidth - offset <= 1;
      setTrackEdges(previous => previous.atStart === atStart && previous.atEnd === atEnd
        ? previous : { atStart, atEnd });
    };
    update();
    rail.addEventListener('scroll', update, { passive: true });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resize?.observe(rail);
    if (rail.firstElementChild) resize?.observe(rail.firstElementChild);
    return () => {
      rail.removeEventListener('scroll', update);
      resize?.disconnect();
    };
  }, [countryParam, popularGenresResponse]);

  useLayoutEffect(() => {
    const requested = nextFocus.current;
    if (!requested) return;
    if (requested.scope !== focusScope || genreQuery.isFetchNextPageError) {
      nextFocus.current = null;
    } else if (genres.length > requested.index) {
      nextFocus.current = null;
      const firstAdded = genreGrid.current?.children[requested.index];
      if (firstAdded instanceof HTMLElement) firstAdded.focus({ preventScroll: true });
    }
  }, [focusScope, genreQuery.isFetchNextPageError, genres.length]);

  function loadMore(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    if (genreQuery.isFetching || !genreQuery.hasNextPage) return;
    if (event.detail === 0) nextFocus.current = { scope: focusScope, index: genres.length };
    void genreQuery.fetchNextPage({ cancelRefetch: false });
  }

  const searchLabel = t('search_genre', 'Search genre');
  const popularLabel = t('popular', 'Popular');

  return (
    <div>
      <GenrePageTitle title={labels.genres} />
      <div className="container pb-10 pt-4 text-white max-sm:!px-5 md:pt-5">
        <div className="mb-2.5 grid gap-4 overflow-hidden rounded-[10px] bg-[#2f2f2f] pb-3 ps-[11px] pt-3 md:mb-5 md:min-h-[91px] md:grid-cols-[min(38%,453px)_minmax(0,1fr)] md:items-center md:gap-[35px] md:py-5 md:ps-[18px]">
          <label className="me-[11px] flex h-[34px] min-w-0 items-center gap-2.5 rounded-[5px] bg-[#454545] px-2.5 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#8f8f95] md:me-0 md:h-[45px] md:gap-4 md:px-6">
            <picture className="shrink-0">
              <source media="(min-width: 768px)" srcSet="/icons/home-search/search-normal.svg" />
              <img src="/icons/home-search/search-normal-16.svg" alt="" />
            </picture>
            <input
              ref={searchInput}
              type="search"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              aria-label={searchLabel}
              placeholder={searchLabel}
              className="h-full w-full min-w-0 border-0 bg-transparent p-0 text-xs text-white outline-none placeholder:text-white/70 focus:ring-0 md:text-xl"
            />
          </label>

          <div className="flex min-w-0 flex-col gap-2.5 md:flex-row md:items-center md:gap-6">
            <span className="shrink-0 text-sm font-medium text-[#ff4fa0] md:text-xl">{popularLabel}</span>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {popularGenres.length > 0 ? (
                <div className="genre-rail-mask min-w-0 flex-1"
                  data-scroll-start={!trackEdges.atStart} data-scroll-end={!trackEdges.atEnd}>
                  <div className="genre-rail" key={countryParam} ref={railRef} role="group"
                    aria-label={popularLabel} tabIndex={trackEdges.atStart && trackEdges.atEnd ? undefined : 0}>
                    <div className="genre-rail-track">
                      {popularGenres.map(genre => (
                        <Link key={genre.slug} href={getLocalizedUrl(`/genres/${genre.slug}`)}
                          className="inline-flex min-h-8 min-w-[83px] shrink-0 items-center justify-center whitespace-nowrap rounded-[5px] bg-[#454545] px-3 text-xs font-medium text-white/80 transition-colors hover:bg-[#505050] hover:text-[#ff4199] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white md:min-h-[45px] md:min-w-[147px] md:text-xl">
                          {genreDisplayName(genre, language)}
                        </Link>
                      ))}
                    </div>
                  </div>
                </div>
              ) : popularLoading ? (
                <div className="flex gap-2.5 overflow-hidden md:gap-5">
                  {Array.from({ length: 4 }, (_, index) => (
                    <div key={index} className="h-8 w-[83px] shrink-0 animate-pulse rounded-[5px] bg-[#454545] md:h-[45px] md:w-[147px]" />
                  ))}
                </div>
              ) : popularError ? (
                <p role="alert" className="text-sm text-white/70">{labels.error} <button disabled={popularFetching} onClick={() => void retryPopular()} className="underline">{labels.retry}</button></p>
              ) : (
                <p role="status" className="text-sm text-white/70">{labels.emptyGenres}</p>
              )}
            </div>
          </div>
        </div>

          {/* Genres Grid - exact layout from original */}
          {genreQuery.isLoadingError ? (
            <p role="alert" className="py-5 text-white/70">{labels.error} <button disabled={genreQuery.isFetching} onClick={() => void genreQuery.refetch()} className="underline">{labels.retry}</button></p>
          ) : loadingPage ? (
            <p role="status" className="py-5 text-white/70">{labels.loading}</p>
          ) : genres.length === 0 && (canonicalSearch || popularGenres.length === 0) ? (
            <p role="status" className="py-5 text-white/70">{labels.emptyGenres}</p>
          ) : null}
          <div ref={genreGrid} aria-busy={loadingPage || genreQuery.isFetchingNextPage} className="grid grid-cols-1 gap-x-[21px] gap-y-2.5 md:grid-cols-2 lg:grid-cols-3 lg:gap-y-5">
            {!loadingPage && genres.map((genre: Genre, i: number) => (
              <Link
                key={genre._id || i}
                href={getLocalizedUrl(`/genres/${genre.slug}`)}
                className="group flex min-h-[78px] flex-col justify-center gap-1 rounded-[10px] bg-[#2f2f2f] px-3.5 py-3 text-white transition-colors hover:bg-[#3f3f3f] md:px-5 lg:min-h-[130px]"
              >
                <h2 className="text-base font-medium leading-tight group-hover:text-[#ff4199] group-focus-visible:text-[#ff4199] md:text-[24px]">
                  {genreDisplayName(genre, language)}
                </h2>
                <p className="text-sm font-normal text-white/75 md:text-[15px]">
                  {(genre.total_stations ?? genre.stationCount ?? 0).toLocaleString(language)} {labels.stations}
                </p>
              </Link>
            ))}
          </div>

          {isGlobal && totalPages > 1 && (
            <GenresPagination
              currentPage={currentPage}
              totalPages={totalPages}
              compact={isMobile}
              language={language}
              labels={labels}
              pageHref={pageHref}
              onPageClick={event => {
                if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
                window.scrollTo({ top: 0, behavior: 'instant' });
                if (event.detail === 0) searchInput.current?.focus({ preventScroll: true });
              }}
            />
          )}
          {!isGlobal && (genreQuery.hasNextPage || genreQuery.isFetchNextPageError) && (
            <div className="pb-[60px] pt-4 text-center [overflow-anchor:none] md:pb-20 md:pt-[30px]">
              {genreQuery.isFetchNextPageError && <p role="alert" className="mb-3 text-sm text-white/70">{labels.error}</p>}
              <a href={pageHref(nextPage)} rel="next" onClick={loadMore}
                aria-disabled={genreQuery.isFetching || undefined}
                className="inline-flex min-h-10 items-center justify-center rounded-full bg-white/20 px-[18px] py-2 text-sm font-bold text-white transition-colors hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF4199] aria-disabled:cursor-wait md:min-h-[45px] md:px-[21px] md:text-[15px]">
                {genreQuery.isFetchingNextPage ? labels.loading
                  : genreQuery.isFetchNextPageError ? labels.retry
                    : t('see_more', 'See More')}
              </a>
            </div>
          )}
      </div>
    </div>
  );
}

function GenresPagination({ currentPage, totalPages, compact, language, labels, pageHref, onPageClick }: {
  currentPage: number;
  totalPages: number;
  compact: boolean;
  language: string;
  labels: ReturnType<typeof getGenrePageLabels>;
  pageHref: (page: number) => string;
  onPageClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const page = Math.min(currentPage, totalPages);
  const windowSize = compact && page > 2 && page < totalPages - 1 ? 1 : compact ? 3 : 5;
  const start = Math.max(1, Math.min(page - Math.floor(windowSize / 2), totalPages - windowSize + 1));
  const end = Math.min(totalPages, start + windowSize - 1);
  const numbers = [1, ...Array.from({ length: end - start + 1 }, (_, index) => start + index), totalPages];
  const pages = [...new Set(numbers)];
  const formatter = new Intl.NumberFormat(language, { useGrouping: false });

  const arrow = (direction: 'prev' | 'next', target: number, label: string) => {
    const icon = <img className="rtl:-scale-x-100" src={`/icons/genre-page-${direction}.svg`} width={26} height={26} alt="" />;
    return (
      <PaginationItem>
        {target < 1 || target > totalPages ? (
          <span className="genre-page-control" aria-disabled="true" aria-label={label}>{icon}</span>
        ) : (
          <Link className="genre-page-control" href={pageHref(target)} rel={direction} aria-label={label} onClick={onPageClick}>{icon}</Link>
        )}
      </PaginationItem>
    );
  };

  return (
    <Pagination aria-label={labels.genres} className="pb-2 pt-5 md:pt-[46px]">
      <PaginationContent className="gap-1 md:gap-2.5">
        {arrow('prev', page - 1, labels.previous)}
        {pages.map((number, index) => (
          <PaginationItem key={number} className="flex items-center gap-1 md:gap-2.5">
            {number - (pages[index - 1] ?? number) > 1 && <span className="genre-page-control" aria-hidden="true">…</span>}
            <Link className="genre-page-control" href={pageHref(number)}
              aria-current={number === currentPage ? 'page' : undefined} onClick={onPageClick}>
              {formatter.format(number)}
            </Link>
          </PaginationItem>
        ))}
        {arrow('next', page + 1, labels.next)}
      </PaginationContent>
    </Pagination>
  );
}
