import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { stationQueryFreshness } from '@/lib/station-query-policy';
import { useState, useMemo } from "react";
import { useLocation, Link } from "wouter";
import { Swiper, SwiperSlide } from 'swiper/react';
import { FreeMode, Navigation } from 'swiper/modules';
import 'swiper/css';
import 'swiper/css/free-mode';
import 'swiper/css/navigation';
import './profile-discover.css';
import StationsGrid from "@/components/ui/stations-grid";
import { useAuth } from "@/hooks/useAuth";
import { useRecentlyPlayed } from "@/hooks/useRecentlyPlayed";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTranslation } from "@/hooks/useTranslation";
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { COUNTRY_TO_LANGUAGE } from "@workspace/seo-shared/seo-config";
import { getPrecomputedStationsSlice } from '@/lib/precomputed-pool';
import { RouteBreadcrumbs } from '@/components/RouteBreadcrumbs';
import { Button } from '@/components/ui/button';
import { getProfileNavCopy } from '@/lib/profile-nav-copy';
import { getProfileDiscoverCopy } from '@/lib/profile-discover-copy';
import { getStationControlLabels } from '@/utils/station-control-labels';
import { availableStations } from '@/utils/station-availability';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';

// Genre background gradients - same as homepage
const getRandomImage = (index: number) => {
  const images = [
    '/images/genre-bg-grad-1.webp',
    '/images/genre-bg-grad-2.webp', 
    '/images/genre-bg-grad-2.webp',
    '/images/genre-bg-grad-4.webp'
  ];
  const selectedIndex = Math.abs(index) % images.length;
  return `url(${images[selectedIndex]})`;
};

// Helper function to shuffle array and get random items
function getRandomStations(stationsArray: any[], count: number): any[] {
  if (!Array.isArray(stationsArray) || stationsArray.length === 0) return [];
  
  // Shuffle using Fisher-Yates algorithm
  const shuffled = [...stationsArray];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  
  return shuffled.slice(0, count);
}

// Helper to check if station has REAL logo (not fallback mega logo)
function hasRealLogo(station: any): boolean {
  // Check assets.logo.isFallback flag - if false, it's a real logo
  if (station.assets?.logo?.isFallback === false) {
    return true;
  }
  // If isFallback is true, it's a fallback logo
  if (station.assets?.logo?.isFallback === true) {
    return false;
  }
  // Legacy check: if no assets.logo but has favicon that's not our fallback
  if (station.favicon && !station.favicon.includes('mega') && !station.favicon.includes('fallback')) {
    return true;
  }
  return false;
}

function DiscoverStationSection({ title, stations, playlistName, pageSize, previous, next }: {
  title: string;
  stations: Station[];
  playlistName: string;
  pageSize: number;
  previous: string;
  next: string;
}) {
  const [offset, setOffset] = useState(0);
  const available = availableStations(stations);
  const lastOffset = Math.max(0, Math.ceil(available.length / pageSize) - 1) * pageSize;
  const pageOffset = Math.min(Math.floor(offset / pageSize) * pageSize, lastOffset);
  if (!available.length) return null;

  const arrowClass = 'grid size-10 shrink-0 place-items-center rounded-full bg-[#2a2a2a] text-[#ff4199] hover:bg-[#3a3a3a] disabled:opacity-40';
  return (
    <section aria-label={title} className="mb-6 md:mb-[30px]">
      <header className="mb-4 flex min-h-10 items-center justify-between gap-3 md:mb-6">
        <h2 className="text-sm font-bold text-white md:text-[22px]">{title}</h2>
        {lastOffset > 0 && <div className="flex items-center gap-2">
          <button type="button" className={arrowClass} aria-label={previous} disabled={pageOffset === 0} onClick={() => setOffset(pageOffset - pageSize)}><ChevronLeft size={20} strokeWidth={3} /></button>
          <button type="button" className={arrowClass} aria-label={next} disabled={pageOffset === lastOffset} onClick={() => setOffset(pageOffset + pageSize)}><ChevronRight size={20} strokeWidth={3} /></button>
        </div>}
      </header>
      <StationsGrid variant="profile" stations={available.slice(pageOffset, pageOffset + pageSize)} playlistName={playlistName} />
    </section>
  );
}

// Helper to filter out similar station names (e.g., "Rock Antenne" and "ROCK ANTENNE Classic")
function filterSimilarNames(stations: any[]): any[] {
  const result: any[] = [];
  const usedBaseNames = new Set<string>();
  
  for (const station of stations) {
    // Normalize name: lowercase, remove special chars, take first 2-3 words
    const name = (station.name || '').toLowerCase();
    const words = name.replace(/[^a-z0-9\s]/gi, '').split(/\s+/).filter(Boolean);
    const baseName = words.slice(0, 2).join(' '); // First 2 words as base
    
    if (baseName && !usedBaseNames.has(baseName)) {
      result.push(station);
      usedBaseNames.add(baseName);
    }
  }
  
  return result;
}

// Time-based greeting helper
function getTimeBasedGreeting(): { greeting: string; period: 'morning' | 'afternoon' | 'evening' | 'night'; icon: string } {
  const hour = new Date().getHours();
  
  if (hour >= 5 && hour < 12) {
    return { greeting: 'Good Morning', period: 'morning', icon: '☀️' };
  } else if (hour >= 12 && hour < 17) {
    return { greeting: 'Good Afternoon', period: 'afternoon', icon: '🌤️' };
  } else if (hour >= 17 && hour < 21) {
    return { greeting: 'Good Evening', period: 'evening', icon: '🌅' };
  } else {
    return { greeting: 'Good Night', period: 'night', icon: '🌙' };
  }
}

export default function ProfileDiscover() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const { t, language, localeTranslations } = useTranslation();
  const controls = getStationControlLabels(language, localeTranslations);
  const copy = getProfileDiscoverCopy(language, localeTranslations);
  const discoverTitle = localeTranslations?.user_menu_discover?.trim();
  const title = discoverTitle && !(language !== 'en' && discoverTitle === 'Discover')
    ? discoverTitle : getProfileNavCopy(language).discover;
  const { playStation } = useGlobalPlayer();
  const { getLocalizedUrl } = useSeoRouting();
  const [location] = useLocation();
  const [isShuffling, setIsShuffling] = useState(false);
  
  // Time-based greeting
  const timeInfo = useMemo(() => getTimeBasedGreeting(), []);
  
  // Get user's first name for personalized greeting
  const firstName = user?.fullName?.split(' ')[0] || user?.username || '';
  
  // Extract country code from URL (e.g., /de/profil/entdecken -> "de")
  const countryCode = useMemo(() => {
    const pathSegments = location.split('/').filter(Boolean);
    const firstSegment = pathSegments[0];
    if (firstSegment && firstSegment.length === 2 && COUNTRY_TO_LANGUAGE[firstSegment]) {
      return firstSegment.toUpperCase();
    }
    return null;
  }, [location]);

  // Fetch user's favorites ONCE - memoize the favorite IDs set to prevent constant re-renders
  const { data: favoritesData = [] } = useQuery({
    queryKey: ["/api/user/favorites"],
    enabled: !!user?._id,
    ...stationQueryFreshness,
  });
  
  const favoriteIds = useMemo(() => {
    return new Set(Array.isArray(favoritesData) ? favoritesData.map((s: any) => s._id) : []);
  }, [favoritesData]);

  // Helper to filter out favorited stations
  const filterOutFavorites = useMemo(() => {
    return (stations: any[]) => {
      return (Array.isArray(stations) ? stations : []).filter(s => !favoriteIds.has(s._id));
    };
  }, [favoriteIds]);

  // PERF: this page used to fire FIVE parallel /api/stations/precomputed
  // requests (country×30, country×50, global×30 unused, global×100, global×100)
  // which made first-load very slow. Consolidated to TWO shared queries:
  //   - countryStationsData: one country fetch (limit 50) feeding both
  //     "popular stations" (top 30) and "surprise me" (full 50).
  //   - globalStationsRaw: one global fetch (limit 100) feeding similar +
  //     hybrid random + surprise me.
  // The previously-fetched-but-unused popular-global-fallback was deleted.
  const { data: countryStationsData = [], isLoading: popularLoading } = useQuery({
    queryKey: ["/api/stations/country", countryCode],
    queryFn: async () => {
      if (!countryCode) return [];
      // EMPTY-SECTION FIX (2026-07-04): this sent countryName=TR (an ISO
      // CODE) to an endpoint that expects a country NAME — the aggregate
      // matched country:'TR', found nothing, and "Popular Radio Stations"
      // rendered permanently empty. The endpoint has a countryCode param
      // that resolves codes properly; use it.
      const response = await fetch(`/api/stations/precomputed?countryCode=${countryCode}&page=1&limit=50&slim=1`, {
        credentials: "include",
      });
      if (!response.ok) throw new Error("Failed to fetch country stations");
      const result = await response.json();
      return result.data || [];
    },
    enabled: !!countryCode,
    ...stationQueryFreshness,
    placeholderData: keepPreviousData,
  });
  const popularStationsData = countryStationsData;
  const localStationsRaw = countryStationsData;
  const localStationsLoading = popularLoading;
  
  const popularStations = useMemo(() => {
    const rawCountry = Array.isArray(popularStationsData) ? popularStationsData : [];
    
    // Step 1: Get country stations with REAL logos (not fallback)
    let pool = filterOutFavorites(rawCountry.filter(hasRealLogo));
    
    // Step 2: Filter out similar names (e.g., "Rock Antenne" and "ROCK ANTENNE Classic")
    pool = filterSimilarNames(pool);
    
    // Step 3: If not enough, add country stations WITHOUT real logos (no global fallback)
    if (pool.length < 6) {
      const countryNoLogo = filterSimilarNames(filterOutFavorites(rawCountry.filter((s: any) => !hasRealLogo(s))));
      const existingIds = new Set(pool.map((s: any) => s._id));
      const additional = countryNoLogo.filter((s: any) => !existingIds.has(s._id));
      pool = [...pool, ...additional];
    }
    
    // NO global fallback - only show selected country's stations
    // Random 6 from pool (so it changes on refresh)
    return getRandomStations(pool, 6);
  }, [popularStationsData, filterOutFavorites]);

  // Fetch genres
  const { data: genresData = [] } = useQuery<any>({
    queryKey: ["/api/genres"],
    staleTime: 30 * 60 * 1000,
  });

  const genres = (Array.isArray(genresData) ? genresData : (genresData as any)?.genres || []).slice(0, 8);
  const genresLoading = !genres || genres.length === 0;

  const { recentlyPlayed } = useRecentlyPlayed();
  const lastPlayedStations = recentlyPlayed.flatMap(station => {
    const url = station.urlResolved || station.url;
    return typeof station.name === 'string' && typeof url === 'string' && url
      ? [{ ...station, name: station.name, url }] : [];
  });

  // SHARED global query — feeds "Similar stations you like", "Discover Random
  // Stations", and "Surprise Me". Single 100-station fetch instead of three.
  const { data: globalStationsRaw = [], isLoading: globalStationsLoading } = useQuery<any[]>({
    queryKey: ["/api/stations/global-100"],
    // PERF (2026-07-04): served from the shared page-1 pool — if the user
    // navigated here from home, the global list is already in memory and
    // this costs ZERO network (the old dedicated fetch was ~5s cold).
    queryFn: async () => (await getPrecomputedStationsSlice('global', 100)) as any[],
    ...stationQueryFreshness,
    placeholderData: keepPreviousData,
  });
  const similarStations = useMemo(() => {
    const all = (Array.isArray(globalStationsRaw) ? globalStationsRaw : []).slice(0, 100);
    return filterOutFavorites(all).slice(0, 18);
  }, [globalStationsRaw, filterOutFavorites]);
  
  // Diverse random stations: 6 stations from 6 DIFFERENT countries (no duplicates, REAL logos only)
  const hybridRandomStations = useMemo(() => {
    const allGlobal = Array.isArray(globalStationsRaw) ? globalStationsRaw : [];
    
    // First filter: real logos only, then filter out favorites
    const withRealLogos = filterOutFavorites(allGlobal.filter(hasRealLogo));
    
    // Shuffle the stations
    const shuffled = getRandomStations(withRealLogos, withRealLogos.length);
    
    // Pick stations ensuring each is from a unique country
    const result: any[] = [];
    const usedCountries = new Set<string>();
    
    for (const station of shuffled) {
      const country = station.country || station.countrycode || 'Unknown';
      if (!usedCountries.has(country) && result.length < 6) {
        result.push(station);
        usedCountries.add(country);
      }
      if (result.length >= 6) break;
    }
    
    return result;
  }, [globalStationsRaw, filterOutFavorites]);
  
  const randomStationsLoading = localStationsLoading || globalStationsLoading;

  // Surprise Me - play a random station (prefer local, fallback to global)
  const handleSurpriseMe = async () => {
    const allStations = [...(localStationsRaw || []), ...(globalStationsRaw || [])];
    if (allStations.length === 0) return;
    
    setIsShuffling(true);
    
    // Small delay for animation effect
    await new Promise(resolve => setTimeout(resolve, 300));
    
    const filtered = filterOutFavorites(allStations);
    const randomIndex = Math.floor(Math.random() * filtered.length);
    const randomStation = filtered[randomIndex];
    
    if (randomStation) {
      playStation(randomStation, filtered);
    }
    
    setIsShuffling(false);
  };

  const genresSection = genres.length > 0 && (
    <section aria-label={t('homepage_genres', 'Genres')} className="mb-6 md:mb-[30px]">
      <div className="hidden items-center justify-between pb-4 md:flex">
        <h2 className="text-[22px] font-bold text-white">{t('homepage_genres', 'Genres')}</h2>
        <div className="hidden md:flex items-center gap-3">
          <Link className="text-[#FF4199] text-sm font-medium hover:underline" href={getLocalizedUrl('/genres')}>
            {t('homepage_see_all', 'See all')}
          </Link>
          <div className="flex items-center gap-2">
            <button
              className="discover-genres-prev w-8 h-8 flex items-center justify-center rounded-full bg-[#2A2A2A] hover:bg-[#3A3A3A] transition-colors"
              aria-label="Previous genres"
              data-testid="button-discover-genres-prev"
            >
              <ChevronLeft className="w-5 h-5 text-[#FF4199] stroke-[3]" />
            </button>
            <button
              className="discover-genres-next w-8 h-8 flex items-center justify-center rounded-full bg-[#2A2A2A] hover:bg-[#3A3A3A] transition-colors"
              aria-label="Next genres"
              data-testid="button-discover-genres-next"
            >
              <ChevronRight className="w-5 h-5 text-[#FF4199] stroke-[3]" />
            </button>
          </div>
        </div>
      </div>

      <div className="-me-5 min-h-[46px] md:me-0 md:min-h-[87px]">
        <Swiper
          modules={[FreeMode, Navigation]}
          freeMode={true}
          loop={true}
          spaceBetween={10}
          navigation={{
            prevEl: '.discover-genres-prev',
            nextEl: '.discover-genres-next',
          }}
          breakpoints={{
            320: { slidesPerView: 'auto' as any, spaceBetween: 8 },
            480: { slidesPerView: 'auto' as any, spaceBetween: 8 },
            768: { slidesPerView: 'auto' as any, spaceBetween: 20 },
            1200: { slidesPerView: 'auto' as any, spaceBetween: 20 },
          }}
          className="flex gap-2"
        >
          {genres.map((genre: any, index: number) => (
            <SwiperSlide
              key={`genre-${genre._id}-${index}`}
              className="cursor-pointer select-none genre-bg-full dynamic-bg-image rounded-[5px] md:rounded-[10px] !w-[130px] !h-[46px] md:!w-[280px] md:!h-[87px]"
              style={{ '--bg-image': getRandomImage(index) } as React.CSSProperties}
            >
              <Link
                href={getLocalizedUrl(`/genres/${genre.slug || genre.name.toLowerCase()}`)}
                className="w-full h-full flex items-center justify-center rounded-[5px] md:rounded-[10px]"
              >
                <h4 className="px-2 text-sm md:text-xl font-bold capitalize text-center text-white drop-shadow-lg">
                  {genre.name}
                </h4>
              </Link>
            </SwiperSlide>
          ))}
        </Swiper>
      </div>
    </section>
  );

  const randomStationsSection = hybridRandomStations.length > 0 && (
    <section className="mb-6 md:mb-[30px]">
      <h2 className="pb-4 text-sm font-bold text-white md:pb-6 md:text-[22px]">
        {t('discover_random', 'Discover Random Stations')}
      </h2>
      <StationsGrid variant="profile"
        stations={hybridRandomStations.slice(0, 6)}
        playlistName="randomStations"
        loading={randomStationsLoading}
        showVotes={true}
      />
    </section>
  );

  const popularStationsSection = (
    <section className="mb-6 md:mb-[30px]">
      <h2 className="pb-4 text-sm font-bold text-white md:pb-6 md:text-[22px]">
        {t('popular_stations', 'Popular Stations')}
      </h2>
      <StationsGrid variant="profile"
        stations={popularStations}
        playlistName="popularStations"
        loading={popularLoading}
        showVotes={true}
      />
    </section>
  );

  const recentStationsSection = user && (
    <DiscoverStationSection title={t('recently_played', 'Recently Played')} stations={lastPlayedStations}
      playlistName="lastPlayedStations" pageSize={isMobile ? 3 : 6} previous={controls.previous} next={controls.next} />
  );

  const similarStationsSection = (
    <DiscoverStationSection title={t('similar_stations_you_like', 'Similar Stations You Like')} stations={similarStations}
      playlistName="similarStations" pageSize={isMobile ? 3 : 6} previous={controls.previous} next={controls.next} />
  );

  return (
    <div>
      <header className="mb-4 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 md:mb-0">
          <p className="col-span-2 mb-2 flex items-center gap-2 text-sm leading-5 text-[#AFAFAF]" data-testid="discover-greeting">
            <span aria-hidden="true" className="shrink-0 text-base">{timeInfo.icon}</span>
            <span className="min-w-0 break-words">
              {copy[`greeting_${timeInfo.period}`]}
              {firstName && <span>, {firstName}</span>}
            </span>
          </p>
          <h1 className="text-sm font-bold leading-5 text-white md:text-2xl md:leading-7">{title}</h1>

          <Button
            type="button"
            variant="ghost"
            onClick={handleSurpriseMe}
            disabled={isShuffling || (globalStationsRaw.length === 0 && localStationsRaw.length === 0)}
            aria-busy={isShuffling}
            aria-labelledby="discover-surprise-label"
            aria-describedby="discover-surprise-hint"
            title={copy.discover_surprise_hint}
            className="discover-tuner relative h-9 w-fit max-w-[200px] gap-2 justify-self-end whitespace-normal rounded-sm bg-transparent px-1 py-1 text-[13px] font-medium leading-4 text-[#BDBDBD] after:absolute after:-inset-y-1 after:inset-x-0 hover:bg-transparent hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF4199]"
            data-testid="button-surprise-me"
          >
            <span id="discover-surprise-label">{copy.surprise_me}</span>
            <span aria-hidden="true" className="discover-tuner-dial">
              <span className="discover-tuner-knob" />
            </span>
            <span id="discover-surprise-hint" className="sr-only" aria-live="polite">
              {isShuffling ? copy.discover_tuning : copy.discover_surprise_hint}
            </span>
          </Button>
          <div className="col-span-2 min-w-0">
            <RouteBreadcrumbs placement="content" compact />
          </div>
      </header>

      {isMobile ? (
        <>{genresSection}{popularStationsSection}{recentStationsSection}{similarStationsSection}{randomStationsSection}</>
      ) : (
        <>{randomStationsSection}{popularStationsSection}{genresSection}{recentStationsSection}{similarStationsSection}</>
      )}
    </div>
  );
}
