import { useState, useEffect, useRef, useContext, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchStationCardList } from '@/lib/station-card-list-request';
import { stationQueryFreshness } from '@/lib/station-query-policy';
import StationCard from '@/components/ui/station-card';
import CatalogStationItems from '@/components/ads/CatalogStationItems';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer';
import { useTranslation } from '@/hooks/useTranslation';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { StationDirectoryContext } from '@/hooks/useStationDirectory';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import arrowLeftIcon from '@assets/arrow-left.png';
import arrowRightIcon from '@assets/arrow-right.png';

interface RadiosPageProps {
  selectedCountry?: string;
  onCountryChange?: (country: string) => void;
}

export default function RadiosPage({ selectedCountry = 'all' }: RadiosPageProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const cityScrollRef = useRef<HTMLDivElement>(null);
  
  // Parse URL parameters like GitHub example (?state=Wien&page=1)
  const urlParams = new URLSearchParams(window.location.search);
  const [page, setPage] = useState<number>(parseInt(urlParams.get('page') || '1'));
  const [sort, setSort] = useState<string>(urlParams.get('sort') || 'votes');
  const [cityFilter, setCityFilter] = useState(() => ({
    country: selectedCountry,
    name: urlParams.get('state'),
    exact: urlParams.get('stateMatch') === 'exact',
  }));
  const selectedCity = cityFilter.country === selectedCountry ? cityFilter.name : null;
  const exactState = Boolean(selectedCity && cityFilter.exact);
  const { playStation, currentStation, isPlaying, stopStation } = useGlobalPlayer();
  const { t } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const directory = useContext(StationDirectoryContext)?.query.data?.stationDirectory;
  const catalogHref = getLocalizedUrl('/stations');
  const isDefaultCatalog = !selectedCity && sort === 'votes';

  const selectCity = (name: string | null) => {
    setCityFilter({ country: selectedCountry, name, exact: selectedCountry !== 'all' });
    setPage(1);
  };

  const scrollCities = (direction: -1 | 1) => {
    const rail = cityScrollRef.current;
    rail?.scrollBy({ left: direction * Math.floor(rail.clientWidth * 0.75), behavior: 'smooth' });
  };

  useEffect(() => {
    cityScrollRef.current?.scrollTo({ left: 0 });
    if (cityFilter.country !== selectedCountry) {
      setCityFilter({ country: selectedCountry, name: null, exact: false });
      setPage(1);
    }
  }, [selectedCountry, cityFilter.country]);

  // Helper function to get sort title
  const getSortTitle = (sortValue: string) => {
    const sortOptions: { [key: string]: string } = {
      'votes': t('trending', 'Trending'),
      'newest': t('newest_first', 'Newest first'),
      'az': t('sort_az', 'A-Z'),
      'za': t('sort_za', 'Z-A')
    };
    return sortOptions[sortValue] || t('trending', 'Trending');
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Handler functions for station play/stop
  const handlePlay = async (station: any, playlistName: string) => {
    await playStation(station);
  };

  const handleStop = () => {
    stopStation();
  };

  // Country lists use the same public catalog scope as the station grid.
  const { data: cities = [], isLoading: citiesLoading } = useQuery({
    queryKey: ['/api/cities/precomputed', selectedCountry, 'all-broadcast-cities'],
    queryFn: async () => {
      if (selectedCountry === 'all') {
        // Fetch global popular cities for global view
        const response = await fetch('/api/cities/global');
        if (!response.ok) throw new Error('Failed to fetch global cities');
        const result = await response.json();
        return result.data?.cities || [];
      }
      
      const response = await fetch(`/api/cities/precomputed?country=${encodeURIComponent(selectedCountry)}&scope=all`);
      if (!response.ok) throw new Error('Failed to fetch cities');
      const result = await response.json();
      return result.data?.cities || [];
    },
    staleTime: 1000 * 60 * 60,
    gcTime: 1000 * 60 * 60 * 24 * 7, // 7 days garbage collection
  });

  // Fetch stations - ULTRA-FAST: Use precomputed cache for Trending (votes) sort
  // Cache is sorted by hasLogo (logolu önce) + votes (yüksekten düşüğe)
  const { data: stationsData, isLoading: stationsLoading } = useQuery({
    queryKey: ['/api/stations', selectedCountry, page, sort, selectedCity, exactState],
    queryFn: async () => {
      // Use precomputed endpoint when: 
      // 1. No city filter (city filter requires live query)
      // 2. Default sort (votes/Trending) - precomputed is sorted by hasLogo+votes
      // 3. Supports both "all" (global) and specific countries
      const usePrecomputed = !selectedCity && sort === 'votes';
      
      if (usePrecomputed) {
        const params = new URLSearchParams();
        // Send 'global' for all countries, otherwise country name
        params.append('countryName', selectedCountry === 'all' ? 'global' : selectedCountry);
        params.append('page', page.toString());
        params.append('limit', '33');
        const url = `/api/stations/precomputed?${params}&slim=1`;
        const response = await fetch(url);
        if (response.ok) {
          const result = await response.json();
          if (result.success && result.data.length > 0) {
            return {
              stations: result.data,
              pagination: result.pagination
            };
          }
        }
        // Fall through to regular endpoint if precomputed fails or returns empty
      }
      
      // Fallback: Regular endpoint for city filters or special sorts (A-Z, Z-A)
      const params = new URLSearchParams();
      if (selectedCountry !== 'all') {
        params.append('country', selectedCountry);
      }
      if (selectedCity) {
        params.append('state', selectedCity);
        if (exactState) params.set('stateMatch', 'exact');
      }
      params.append('page', page.toString());
      params.append('limit', '33');
      params.append('sort', sort);
      const response = await fetchStationCardList(params);
      if (!response.ok) throw new Error('Failed to fetch stations');
      const data = await response.json();
      return data;
    },
    ...stationQueryFreshness,
    gcTime: 1000 * 60 * 30, // 30 minutes
  });

  // Update URL when parameters change (like GitHub example)
  // IMPORTANT: Preserve language prefix in URL (e.g. /bg/radio instead of /radios)
  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedCity) params.set('state', selectedCity);
    if (exactState) params.set('stateMatch', 'exact');
    if (page > 1) params.set('page', page.toString());
    if (sort !== 'votes') params.set('sort', sort);
    
    // Preserve current pathname (which includes language prefix and translated path)
    const currentPath = window.location.pathname;
    const newUrl = `${currentPath}${params.toString() ? '?' + params.toString() : ''}`;
    window.history.replaceState({}, '', newUrl);
  }, [selectedCity, exactState, page, sort]);



  const itemsPerPage = 33; // Match GitHub example exactly
  const totalPages = stationsData?.pagination ? Math.ceil(stationsData.pagination.total / itemsPerPage) : 0;
  

  const goToPage = (pageNum: number) => {
    if (pageNum !== page && pageNum >= 1 && pageNum <= totalPages) {
      setPage(pageNum);
      // URL will be updated via useEffect
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const pageControl = (number: number, label: ReactNode, className: string, ariaLabel?: string) => {
    const current = number === page;
    const disabled = number < 1 || number > totalPages;
    const activate = (event: ReactMouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      goToPage(number);
    };
    const props = { className, 'aria-current': current ? 'page' as const : undefined, 'aria-label': ariaLabel };
    if (isDefaultCatalog && !disabled && number <= (directory?.totalPages ?? 1)) {
      const href = number === 1 ? catalogHref : `${catalogHref}?page=${number}`;
      const rel = number === page - 1 ? 'prev' : number === page + 1 ? 'next' : undefined;
      return <a href={href} rel={rel} {...props} onClick={activate}>{label}</a>;
    }
    return <button type="button" disabled={disabled} {...props} onClick={activate}>{label}</button>;
  };

  const paginationStart = Math.max(2, Math.min(page - 1, totalPages - 3));
  const paginationEnd = Math.min(totalPages - 1, Math.max(page + 1, 4));
  const pageNumbers = totalPages <= 7
    ? Array.from({ length: totalPages }, (_, index) => index + 1)
    : [1, ...Array.from({ length: paginationEnd - paginationStart + 1 }, (_, index) => paginationStart + index), totalPages];

  return (
    <div>
      {/* Container 1 - Figma: height:118, #151515 - FULL WIDTH background */}
      <div className="w-full h-[118px] bg-[#151515]">
        <div className="container max-sm:!px-5 h-full">
          <div className="h-full flex items-center justify-between">
          <div className="flex-1">
            {/* Ubuntu Bold 36px, line-height 100% */}
            <h1 className="text-white text-[36px] font-bold leading-[1.0]" style={{ fontFamily: "'Ubuntu', system-ui, sans-serif", fontWeight: 700 }}>
              {t('all_radios')}
            </h1>
            {/* Ubuntu Medium 14px, line-height 100% */}
            <p className="text-[14px] text-[#838383] mt-[11px] leading-[1]" style={{ fontFamily: "'Ubuntu', system-ui, sans-serif", fontWeight: 500 }}>
              {selectedCountry !== 'all' ? selectedCountry : 'Global'}
              {selectedCity && <span>, {selectedCity}</span>} {' '}
              <span className="text-white font-bold" style={{ fontWeight: 700 }}>{stationsData?.pagination?.total || 0}</span>
            </p>
          </div>
          
          {/* Sorting Modes */}
          <div className="relative w-32 z-10" ref={dropdownRef}>
            <button
              onClick={() => setDropdownOpen(!dropdownOpen)}
              className="flex w-full items-center justify-end gap-2 font-bold text-white"
            >
              <span>{getSortTitle(sort)}</span>
              <svg width="1em" height="1em" viewBox="0 0 512 512">
                <path
                  d="M98.9 184.7l1.8 2.1 136 156.5c4.6 5.3 11.5 8.6 19.2 8.6 7.7 0 14.6-3.4 19.2-8.6L411 187.1l2.3-2.6c1.7-2.5 2.7-5.5 2.7-8.7 0-8.7-7.4-15.8-16.6-15.8H112.6c-9.2 0-16.6 7.1-16.6 15.8 0 3.3 1.1 6.4 2.9 8.9z"
                  fill="currentColor"
                />
              </svg>
            </button>
            {dropdownOpen && (
              <div className="absolute right-0 top-8 w-[138px] space-y-4 rounded-lg bg-black p-[18px] shadow-lg border border-gray-800">
                {[
                  { value: 'votes', title: t('trending', 'Trending') },
                  { value: 'newest', title: t('newest_first', 'Newest first') },
                  { value: 'az', title: t('sort_az', 'A-Z') },
                  { value: 'za', title: t('sort_za', 'Z-A') }
                ].map((mode) => (
                  <div
                    key={mode.value}
                    onClick={() => {
                      setSort(mode.value);
                      setDropdownOpen(false);
                    }}
                    className={`cursor-pointer font-bold ${
                      sort === mode.value ? 'text-white' : 'text-neutral-500'
                    } hover:text-white transition-colors`}
                  >
                    {mode.title}
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        </div>
      </div>

      {/* Sendestadte - Desktop: height:58 inline, Mobile: 65px 2-row layout */}
      {/* Desktop version */}
      <div className="hidden md:block w-full h-[58px] bg-[#1C1C1C]">
        <div className="container h-full">
          <div className="h-full flex items-center gap-4">
            <p className="text-[#838383] text-[14px] leading-[1] whitespace-nowrap" style={{ fontFamily: "'Ubuntu', sans-serif", fontWeight: 500 }}>{t('broadcast_cities')}</p>
            
            {/* Loading skeleton for cities */}
            {citiesLoading && (
              <div className="flex-1 flex items-center gap-2 overflow-hidden">
                {Array.from({ length: 8 }).map((_, index) => (
                  <div key={index} className="animate-pulse flex-shrink-0">
                    <div className="h-[38px] w-[100px] bg-[#2F2F2F] rounded-lg"></div>
                  </div>
                ))}
              </div>
            )}
            
            {/* Cities content */}
            {!citiesLoading && cities.length > 0 && (
              <div
                ref={cityScrollRef}
                className="flex min-w-0 flex-1 items-center gap-[10px] overflow-x-auto overscroll-x-contain scrollbar-hide"
                role="region"
                aria-label={t('broadcast_cities')}
                tabIndex={0}
              >
                <button
                  onClick={() => selectCity(null)}
                  aria-pressed={!selectedCity}
                  className={`h-[36px] px-[10px] flex shrink-0 items-center gap-[6px] cursor-pointer select-none rounded-[10px] whitespace-nowrap ${
                    !selectedCity ? 'bg-[#FF4199]' : 'bg-[#1C1C1C] border border-[#2F2F2F] hover:bg-[#2a2a2a]'
                  }`}
                  style={{ fontFamily: "'Ubuntu', sans-serif", fontWeight: 500, fontSize: '14px', lineHeight: '100%' }}
                >
                  <span className="text-white">{t('all')}</span>
                </button>
                {cities.map((city: any) => (
                  <button
                    key={`${city.country || selectedCountry}:${city.name}`}
                    onClick={() => selectCity(city.name)}
                    aria-pressed={selectedCity === city.name}
                    className={`h-[36px] px-[10px] flex shrink-0 items-center gap-[6px] cursor-pointer select-none rounded-[10px] whitespace-nowrap ${
                      selectedCity === city.name ? 'bg-[#FF4199]' : 'bg-[#1C1C1C] border border-[#2F2F2F] hover:bg-[#2a2a2a]'
                    }`}
                    style={{ fontFamily: "'Ubuntu', sans-serif", fontWeight: 500, fontSize: '14px', lineHeight: '100%' }}
                  >
                    <span className="text-white">{city.name}</span>
                    {city.stationCount > 1 && (
                      <span className="text-[14px] text-[#838383]">{city.stationCount}</span>
                    )}
                    {city.country && selectedCountry === 'all' && (
                      <span className="text-[14px] text-[#838383]">({city.country})</span>
                    )}
                  </button>
                ))}
              </div>
            )}
            
            {/* Empty state - no cities */}
            {!citiesLoading && cities.length === 0 && (
              <div className="flex-1 text-[#777777] text-sm">
                {t('no_cities_available', 'No cities available')}
              </div>
            )}
            
            {/* Navigation arrows */}
            {!citiesLoading && cities.length > 0 && (
              <div className="md:flex gap-4 hidden">
                <button type="button" aria-label={t('previous', 'Previous')} onClick={() => scrollCities(-1)}>
                  <ChevronLeft className="text-white size-6" />
                </button>
                <button type="button" aria-label={t('next', 'Next')} onClick={() => scrollCities(1)}>
                  <ChevronRight className="text-white size-6" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile version - 2 row layout: title on top, cities below */}
      <div className="container max-sm:!px-5 md:hidden py-3 bg-[#0E0E0E]">
        <div 
          className="w-full rounded-[10px] p-3"
          style={{ backgroundColor: '#1C1C1C' }}
        >
          {/* Row 1: Title */}
          <p 
            className="text-[#838383] text-[14px] leading-[100%] mb-3"
            style={{ fontFamily: "'Ubuntu', sans-serif", fontWeight: 500 }}
          >
            {t('broadcast_cities')}
          </p>
          
          {/* Row 2: Cities slider */}
          {citiesLoading && (
            <div className="flex items-center gap-2 overflow-x-auto">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="animate-pulse flex-shrink-0">
                  <div className="h-[32px] w-[70px] bg-[#2F2F2F] rounded-lg"></div>
                </div>
              ))}
            </div>
          )}
          
          {!citiesLoading && cities.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto overscroll-x-contain scrollbar-hide" role="region" aria-label={t('broadcast_cities')}>
              <button
                onClick={() => selectCity(null)}
                aria-pressed={!selectedCity}
                className={`h-[32px] px-3 flex items-center gap-1 flex-shrink-0 rounded-[8px] whitespace-nowrap ${
                  !selectedCity ? 'bg-[#FF4199]' : 'bg-[#2F2F2F]'
                }`}
                style={{ fontFamily: "'Ubuntu', sans-serif", fontWeight: 500, fontSize: '14px' }}
              >
                <span className="text-white">{t('all')}</span>
              </button>
              {cities.map((city: any) => (
                <button
                  key={`${city.country || selectedCountry}:${city.name}`}
                  onClick={() => selectCity(city.name)}
                  aria-pressed={selectedCity === city.name}
                  className={`h-[32px] px-3 flex items-center gap-1 flex-shrink-0 rounded-[8px] whitespace-nowrap ${
                    selectedCity === city.name ? 'bg-[#FF4199]' : 'bg-[#2F2F2F]'
                  }`}
                  style={{ fontFamily: "'Ubuntu', sans-serif", fontWeight: 500, fontSize: '14px' }}
                >
                  <span className="text-white">{city.name}</span>
                </button>
              ))}
            </div>
          )}
          
          {!citiesLoading && cities.length === 0 && (
            <p className="text-[#777777] text-sm">{t('no_cities_available', 'No cities available')}</p>
          )}
        </div>
      </div>

      <div className="container max-sm:!px-5 pt-6 pb-10 text-white">
        <div>
          {/* Loading skeleton for 33 items per page */}
          {stationsLoading && page === 1 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
              {Array.from({ length: 33 }).map((_, index) => (
                <div key={index} className="animate-pulse">
                  <div className="bg-[#2F2F2F] rounded-lg p-4 h-32">
                    <div className="flex space-x-3">
                      <div className="bg-gray-700 rounded w-20 h-20"></div>
                      <div className="flex-1">
                        <div className="bg-gray-700 rounded h-4 mb-2"></div>
                        <div className="bg-gray-700 rounded h-3 w-3/4 mb-2"></div>
                        <div className="bg-gray-700 rounded h-3 w-1/2"></div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Stations Grid - Match GitHub layout exactly */}
          {!stationsLoading && stationsData && (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 md:gap-5">
              <CatalogStationItems stations={stationsData.stations} getKey={(station: any) => station._id}>
              {(station: any) => (
                <StationCard
                  key={station._id}
                  station={station}
                  onPlay={handlePlay}
                  onStop={handleStop}
                  playlistName="allStations"
                  showVotes={true}
                />
              )}
              </CatalogStationItems>
            </div>
          )}

          {!stationsLoading && totalPages > 1 && (
            <nav aria-label={t('pagination', 'Pagination')} className="flex flex-wrap justify-center gap-1 py-8 md:gap-2">
              {pageControl(page - 1, <img src={arrowLeftIcon} alt="" className="w-5 md:w-6" />,
                'grid h-8 w-10 place-items-center rounded-lg bg-[#2F2F2F] disabled:opacity-40 md:h-9 md:w-12',
                t('previous', 'Previous'))}
              {pageNumbers.map((number, index) => (
                <span key={number} className="flex gap-1 md:gap-2">
                  {index > 0 && number - pageNumbers[index - 1] > 1 && (
                    <span aria-hidden="true" className="self-center text-gray-400">…</span>
                  )}
                  {pageControl(number, number, `grid h-8 min-w-8 place-items-center rounded-lg px-1.5 text-sm font-bold text-white md:h-9 md:min-w-12 ${number === page ? 'bg-[#FF4199]' : 'bg-[#2F2F2F] hover:opacity-80'}`)}
                </span>
              ))}
              {pageControl(page + 1, <img src={arrowRightIcon} alt="" className="w-5 md:w-6" />,
                'grid h-8 w-10 place-items-center rounded-lg bg-[#2F2F2F] disabled:opacity-40 md:h-9 md:w-12',
                t('next', 'Next'))}
            </nav>
          )}
          {directory && (
            <nav aria-label={directory.navLabel} className="flex flex-wrap items-center justify-center gap-2 pb-8 text-sm text-gray-300">
              <span>{directory.navLabel}</span>
              {directory.letters.map(({ href, label }) => (
                <a key={href} href={href} className="rounded px-1.5 py-1 hover:text-white hover:underline">{label}</a>
              ))}
            </nav>
          )}
        </div>
      </div>
    </div>
  );
}
