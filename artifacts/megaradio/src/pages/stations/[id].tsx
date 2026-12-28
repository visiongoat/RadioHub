import {PlaybackSubtitle,playbackTrack} from '@/components/playback-subtitle';
import { useRoute, Link, useLocation, useSearch } from "wouter";
import { useQueries, useQuery } from "@tanstack/react-query";
import { createRef, useState, useEffect, lazy, Suspense, memo, useCallback, useMemo, useRef } from "react";
import type { StationChatDraft } from '@/components/stations/station-live-chat';
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from '@/components/ui/dialog';
import ownerIcon from '@/components/stations/assets/owner.svg';
import { useToast } from "@/hooks/use-toast";
import { stationBaseName, stationGenres } from '@/lib/similar-stations';
import { useStationRelatedStations, useStationDetailExpansion } from '@/hooks/useStationRelatedStations';
import { usePremiumStatus } from "@/hooks/usePremiumStatus";
import { getAdSensePageType } from '@/lib/adsense-runtime';
import { AD_SLOTS, DIRECT_AD_ROTATION_MS } from '@/lib/advertising-placements';
import { useTranslation } from "@/hooks/useTranslation";
import { stationQueryFreshness } from '@/lib/station-query-policy';
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import FavoriteButton from "@/components/ui/favorite-button";
import { useStationVote } from "@/hooks/useStationVote";
import VoteButton from "@/components/ui/vote-button";
import { countryFlagUrl } from "@/utils/country-flag";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { SeoHead } from "@/components/SeoHead";
import { useBreadcrumbLastItemName } from "@/components/RouteBreadcrumbs";
import { getStationUrl } from "@/utils/slugs";
import { PlaybackVolumeControl } from '@/components/ui/playback-volume-control';
import StationControlButtonGroup from "@/components/ui/station-control-button-group";
import { StationTrackLinks } from "@/components/stations/station-track-links";
import { useIsMobile } from "@/hooks/use-mobile";
import { StationStreamAvailability } from '@/components/StationStreamAvailability';
import { StationArticle } from '@/components/stations/station-article';
import { StationPanels } from '@/components/stations/station-panels';
import { STATION_GRID, StationSimilarGrid } from '@/components/stations/station-similar-grid';
import { StationAdBanner } from '@/components/stations/station-ad-banner';
import { StationAppDownloads, StationAppBanner } from '@/components/stations/station-app-downloads';
import { StationPlaybackReportButton } from '@/components/stations/station-playback-report';
import { ChevronRight, PencilLine, RotateCcw, X } from 'lucide-react';
import { getStationEditorial } from '@workspace/seo-shared/station-editorial';
import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import shareIcon from "@assets/sharebutton.png";
import { StationLocationFlag } from '@/components/stations/station-location-flag';
import { StationCastButton } from '@/components/stations/station-cast-button';
import nosignalIcon from "@assets/nosignal.png";
import StationArtwork from "@/components/stations/visuals/StationArtwork";
import StationLogo from "@/components/ui/station-logo";
import { readStationBootstrap } from '@/lib/station-bootstrap';
import { consumeStationSelection } from '@/lib/station-navigation';
import { apiFetch, apiRequest } from '@/lib/queryClient';
import { getStationControlLabels } from '@/utils/station-control-labels';
import { getStationImageAlt } from '@workspace/seo-shared/station-image-alt';
import { selectStationVisibleDescription } from '@workspace/seo-shared/station-description-template';
import { getNativeCountryName, getStationCountryIdentity, getStationCountryName, getStationCountryQuery, getRetiredLocaleFromPath } from '@workspace/seo-shared/seo-config';
import { getStationRelatedHeading, getStationInformationCopy, isStationInformationPage } from '@workspace/seo-shared/station-page-copy';
import AnimatedEqualizer from "@/components/ui/animated-equalizer";
import { ListeningTimer } from "@/components/ui/listening-timer";
import { Skeleton } from "@/components/ui/skeleton";
import "@/components/stations/station-playing-section.css";

// Lazy load below-the-fold components for performance
const MobileStationSongs = lazy(() => import('@/components/stations/mobile-station-songs'));
const StationLiveChat = lazy(() => import('@/components/stations/station-live-chat'));
const StationRequestDialog = lazy(() => import('@/components/stations/StationRequestDialog'));

function StationRequestButton({ station, suggest = false }: { station: Station; suggest?: boolean }) {
  const [open, setOpen] = useState(false);
  const { t, language } = useTranslation();
  return <Dialog open={open} onOpenChange={setOpen}>
    {suggest ? <DialogTrigger className="station-about__suggest">
      <PencilLine size={14} aria-hidden="true" />
      {t('station_request_suggest', language === 'tr' ? 'Düzeltme öner' :
        language === 'de' ? 'Korrektur vorschlagen' : 'Suggest an edit')}
    </DialogTrigger> : <DialogTrigger className="station-about__owner">
      <img src={ownerIcon} width={16} height={16} alt="" />
      {t('station_request_owner', language === 'tr' ? 'Bu radyonun sahibi misiniz?' :
        language === 'de' ? 'Gehört Ihnen dieser Sender?' : 'Are you the station owner?')}
    </DialogTrigger>}
    {open && <Suspense fallback={null}><StationRequestDialog station={station} suggest={suggest} /></Suspense>}
  </Dialog>;
}
const AdCarousel = lazy(() => import("@/components/ad-carousel").then(m => ({ default: m.AdCarousel })));
const AdSenseUnit = lazy(() => import("@/components/ads/AdSenseUnit"));

// Inline ThumbsUp SVG to avoid loading entire lucide-react library for single icon
const ThumbsUpIcon = memo(({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"/>
  </svg>
));


// Helper to filter out similar station names (prevents "Rock FM" and "Rock FM 2" duplicates)
// Same logic used on homepage for consistency
function filterSimilarNames(stations: any[], excludeBaseNames: Set<string> = new Set()): { filtered: any[], usedBaseNames: Set<string> } {
  const result: any[] = [];
  const usedBaseNames = new Set(excludeBaseNames);
  
  for (const station of stations) {
    const baseName = stationBaseName(station.name);
    if (baseName && !usedBaseNames.has(baseName)) {
      result.push(station);
      usedBaseNames.add(baseName);
    }
  }
  
  return { filtered: result, usedBaseNames };
}

const genreTagKey = (name: string) => name.normalize('NFKC').trim().toLowerCase().replace(/[\s_]+/g, '-');

// Format vote count to K/M format (9.3K, 1.2M, etc.)
const formatVoteCount = (count: number): string => {
  if (count >= 1000000) {
    return (count / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
  }
  if (count >= 1000) {
    return (count / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  }
  return count.toString();
};

const RelatedStationSubtitle = memo(function RelatedStationSubtitle({ station, language, index, similarTo }: {
  station: Station;
  language: string;
  index: number;
  similarTo?: { countryCode?: string; genres: string[] };
}) {
  const identity = getStationCountryIdentity(station);
  const country = identity ? getNativeCountryName(identity.name, language, identity.code) : '';
  const city = station.city?.trim() || station.state?.trim();
  const location = [country, city].filter(Boolean).join(', ');
  const foreign = similarTo?.countryCode && identity?.code && similarTo.countryCode !== identity.code;

  // Keep the mix stable across re-renders and expansion. The country heading
  // already supplies the country, so reserve fewer slots for local cities there.
  const citySlot = similarTo ? index % 2 === 1 : index % 4 === 1;
  if (!foreign && (!citySlot || !city)) {
    const genres = stationGenres(station);
    const shared = similarTo?.genres.filter(genre => genres.includes(genre));
    const slug = shared?.length ? shared[Math.floor(index / 2) % shared.length] : genres[0];
    if (slug) {
      // Slim station rows only carry slugs. Keep niche genres readable
      // when the localization table doesn't have a display name.
      const name = slug.replace(/-/g, ' ').trim();
      const genre = genreDisplayName({ slug, name: name.charAt(0).toUpperCase() + name.slice(1) }, language);
      return <p className="station-card-location" title={[genre, location].filter(Boolean).join(' · ')}>{genre}</p>;
    }
  }

  if (!location) return null;
  const label = country.replace(/^(the )?united states of america$/i, 'United States');
  return (
    <p className="station-card-location" title={location}>
      {label}{city && <span className="font-normal text-gray-400">{label && ', '}{city}</span>}
    </p>
  );
});

interface Station {
  stationPageMode?: string;
  _id: string;
  name: string;
  url: string;
  urlResolved?: string;
  slug?: string;
  favicon?: string;
  localImagePath?: string;
  logoAssets?: {
    folder: string;
    webp48?: string;
    webp96?: string;
    webp256?: string;
    status: 'completed' | 'pending' | 'processing' | 'failed';
  };
  country?: string;
  countryCode?: string;
  language?: string;
  codec?: string;
  bitrate?: number;
  votes?: number;
  clickCount?: number;
  tags?: string;
  homepage?: string;
  state?: string;
  city?: string;
  iso31662?: string;
  lastCheckOk?: boolean;
  lastCheckTime?: string;
  lastCheckOkTime?: string;
  lastLocalCheckTime?: string;
  clickTimestamp?: string;
  clickTrend?: number;
  sslError?: boolean;
  geoLat?: number;
  geoLong?: number;
  hasExtendedInfo?: boolean;
  // Rating fields
  averageRating?: number;
  totalRatings?: number;
  ratingBreakdown?: {
    stars1: number;
    stars2: number;
    stars3: number;
    stars4: number;
    stars5: number;
  };
}

export default function StationDetails({ selectedCountry }: { selectedCountry?: string }) {
  const isMobile = useIsMobile();
  const stackedChat = useIsMobile(1024);
  const wideStationGrid = !useIsMobile(1280);
  // Use useSeoRouting to get cleanPath which handles ALL translated URLs automatically
  const { cleanPath, getLocalizedUrl, navigateWithLanguage } = useSeoRouting();
  const [, setLocation] = useLocation();
  const search = useSearch();
  
  // Extract station identifier from cleanPath (already reverse-translated to English)
  // This works for ALL 57 languages automatically: /bg/stantsiya/dance-wave-2 → /station/dance-wave-2
  const pathSegments = cleanPath.split('/').filter(Boolean);
  
  // Determine if this is a station detail page and extract the identifier
  let stationId: string | undefined;
  let stationSlug: string | undefined;
  
  // Match patterns: /station/:slug, /stations/:id
  if (pathSegments.length >= 2) {
    if (pathSegments[0] === 'station') {
      // /station/:slug pattern
      stationSlug = pathSegments[1];
    } else if (pathSegments[0] === 'stations') {
      // /stations/:id pattern (API handles both slug and ID)
      stationId = pathSegments[1];
    }
  }
  

  
  // Fetch advertisements for display - Extended cache for performance
  const { data: advertisements } = useQuery({
    queryKey: ["/api/advertisements"],
    queryFn: async () => {
      const response = await fetch('/api/advertisements');
      if (!response.ok) throw new Error('Failed to fetch advertisements');
      return response.json();
    },
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    gcTime: 10 * 60 * 1000, // Keep in cache for 10 minutes
  });
  
  const { isPremium, isActive: isAdFree, isLoading: premiumLoading, error: premiumError } = usePremiumStatus();
  const showAdvertisements = !isAdFree && !premiumLoading && !premiumError
    && getAdSensePageType(window.location.pathname + window.location.search) === 'station';
  const hasMiddleSponsor = advertisements?.some((ad: any) => ad.position === 'middle_section' && ad.isActive);
  const { t, language, localeTranslations } = useTranslation();
  const controlLabels = useMemo(() => getStationControlLabels(language, localeTranslations), [language, localeTranslations]);
  const { toast } = useToast();
  const { audioElement, nextStation, previousStation, canGoToPreviousStation, currentStation, isPlaying, playStation, pauseStation, stopStation, stationMeta, hasError, isLoading: playbackLoading, isHydrated } = useGlobalPlayer();

  // Apply radio theme
  useEffect(() => {
    document.body.classList.add('radio-theme');
    return () => {
      document.body.classList.remove('radio-theme');
    };
  }, []);

  // Fetch station details - use unified endpoint that handles both slug and ID
  const identifier = stationSlug || stationId;
  
  // Immediate redirect for ObjectId URLs - don't wait for station data
  useEffect(() => {
    const currentIdentifier = stationSlug || stationId;
    const requestedPath = window.location.pathname;
    if (getRetiredLocaleFromPath(window.location.pathname)) return;
    
    // Check if the current identifier is an ObjectId (24 hex characters)
    if (currentIdentifier && currentIdentifier.match(/^[0-9a-fA-F]{24}$/)) {
      // Make a quick API call to get just the slug, then redirect immediately
      const redirectToSlugUrl = async () => {
        try {
          const response = await fetch(`/api/station/${currentIdentifier}`);
          if (response.ok) {
            const stationData = await response.json();
            if (stationData.slug && window.location.pathname === requestedPath) {
              const slugUrl = getStationUrl(stationData);
              setLocation(slugUrl, { replace: true, state: window.history.state });
            }
          }
        } catch (error) {
          // Continue with ObjectId URL if redirect fails
        }
      };
      
      redirectToSlugUrl();
    }
  }, [stationSlug, stationId, setLocation]);

  const bootstrapStation = useMemo(() => readStationBootstrap(identifier, language), [identifier, language]);
  const retiredPath = getRetiredLocaleFromPath(window.location.pathname) ? window.location.pathname : undefined;
  const { data: apiStation, isLoading: stationLoading, error, refetch: refetchStation } = useQuery<any>({
    queryKey: retiredPath ? ['/api/station', 'retired', retiredPath] : [`/api/station/${identifier}`],
    ...(retiredPath ? { queryFn: async ({ signal }: { signal: AbortSignal }) => {
      // Initial HTML and SPA navigation use the same server-verified identity.
      // Always enrich by ID: a stored slug may be unsafe or owned by another row.
      let resolvedId = bootstrapStation?._id;
      if (!resolvedId) {
        const response = await apiRequest('GET', `/api/seo/page-data?url=${encodeURIComponent(retiredPath)}&slim=1`, { signal });
        resolvedId = (await response.json()).stationIdentity;
      }
      if (typeof resolvedId !== 'string' || !resolvedId) throw new Error('503: Station identity unavailable');
      const response = await apiRequest('GET', `/api/station/${encodeURIComponent(resolvedId)}`, { signal });
      const station = await response.json();
      if (String(station?._id) !== resolvedId) throw new Error('503: Station identity mismatch');
      return station;
    } } : {}),
    ...stationQueryFreshness,
    placeholderData: bootstrapStation,
    enabled: !!identifier,
  });
  // Query placeholder data disappears on error. Keep the matching SSR article
  // through transient enrichment failures, without seeding the complete cache
  // or reviving a station rejected by an authoritative client-error response.
  const apiStatus = Number(error?.message.match(/^(\d{3}):/)?.[1]);
  const canUseBootstrap = !(apiStatus >= 400 && apiStatus < 500 && apiStatus !== 408 && apiStatus !== 429);
  const station = apiStation ?? (canUseBootstrap ? bootstrapStation : undefined);

  useEffect(() => {
    if (!isHydrated || !station || (!apiStation && !(station.urlResolved || station.url))) return;
    if (!consumeStationSelection(window.location.href, window.history.state)) return;
    // Cards carrying a stream may already have handed this station to the player.
    if (currentStation?._id === station._id || isStationInformationPage(station)
      || !(station.urlResolved || station.url)) return;
    void playStation(station);
  }, [apiStation, currentStation?._id, isHydrated, playStation, station]);
  const stationEditorial = getStationEditorial(station, language, window.location.pathname);
  const [chatStationId, setChatStationId] = useState<string | null>(null);
  const chatTrigger = useRef<HTMLButtonElement>(null);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  const dockToggle = useRef<HTMLButtonElement>(null);
  const chatAvailable = /^[a-f0-9]{24}$/i.test(station?._id ?? '');
  const docked = chatAvailable && !stackedChat;
  const chatOpen = docked || Boolean(station && chatStationId === station._id);
  const microChat = docked && chatCollapsed;
  const requestedChat = chatAvailable && new URLSearchParams(search).get('chat') === '1' ? station?._id : undefined;
  const chatToggleLabel = microChat
    ? t('chat_dock_expand', language === 'tr' ? 'Sohbeti genişlet' : 'Expand chat')
    : t('chat_dock_minimize', language === 'tr' ? 'Sohbeti daralt' : 'Minimize chat');
  const chatLabel = t('station_live_chat', language === 'tr' ? 'Canlı sohbet' : 'Live chat');

  useEffect(() => {
    setChatStationId(null);
  }, [identifier]);

  useEffect(() => {
    if (requestedChat) {
      setChatStationId(requestedChat);
      setChatCollapsed(false);
    }
  }, [identifier, requestedChat]);

  // Task #371: publish the station name into the layout breadcrumb so the
  // last crumb shows the real name (matches SSR's stationData.name) instead
  // of the title-cased URL slug.
  useBreadcrumbLastItemName(station?.name);

  const stationCountryName = getStationCountryName(station || {}, language);
  const stationFlag = countryFlagUrl(station?.countryCode);
  const stationCountryQuery = getStationCountryQuery(station || {});
  // The header scopes similar stations. The separate "More from…" section
  // always describes the station's own country.
  const targetCountry = selectedCountry || stationCountryQuery;
  const similarTo = useMemo(() => ({
    countryCode: getStationCountryIdentity({ country: targetCountry })?.code ?? getStationCountryIdentity(station || {})?.code,
    genres: stationGenres(station),
  }), [station, targetCountry]);

  const { allSimilarStations, loadingSimilar, allCountryStations, loadingCountry, countryStationsTotal } =
    useStationRelatedStations(station, targetCountry, identifier);
  const { showMoreCountryCount, setShowMoreCountryCount, isAboutExpanded, setIsAboutExpanded } =
    useStationDetailExpansion(identifier, station?._id);

  // DYNAMIC DEDUPLICATION: Filter similar names + exclude IDs across sections
  // Step 1: Filter Similar Radios for duplicate names
  const { filteredSimilarStations, similarBaseNames } = useMemo(() => {
    // Add current station's base name to exclusion set
    const currentStationBaseName = new Set<string>();
    if (station?.name) {
      const baseName = stationBaseName(station.name);
      if (baseName) currentStationBaseName.add(baseName);
    }
    
    const { filtered, usedBaseNames } = filterSimilarNames(allSimilarStations, currentStationBaseName);
    return { filteredSimilarStations: filtered.slice(0, 12), similarBaseNames: usedBaseNames };
  }, [allSimilarStations, station?.name]);
  
  // Country suggestions are separate. Never pad a short list with the current
  // station or one of the visible similar stations.
  const filteredCountryStations = useMemo(() => {
    const excluded = new Set(filteredSimilarStations.map(row => row._id));
    const filtered = allCountryStations.filter(s => s._id !== station?._id && !excluded.has(s._id));
    const { filtered: nameFiltered } = filterSimilarNames(filtered, similarBaseNames);
    const displayCount = showMoreCountryCount === 0 ? 12 : 24;
    return nameFiltered.slice(0, displayCount);
  }, [allCountryStations, filteredSimilarStations, similarBaseNames, station?._id, showMoreCountryCount]);

  // Helper function for country flags - matching original
  const getCountryImage = (countrycode: string) => {
    return `/flags/${countrycode?.toLowerCase() || 'unknown'}.webp`;
  };

  // Audio playback with global player
  const handlePlay = async () => {
    if (!station) return;

    try {
      // Always play the station - if it's the same station and playing, pause it, otherwise play it
      if (currentStation?._id === station._id && isPlaying && !hasError) {
        pauseStation();
      } else {
        // This will automatically stop current station and play new one
        if (isStationInformationPage(station)) return;
        await playStation(station);
      }
    } catch (error) {
      toast({
        title: t('error_playback_error', 'Playback Error'),
        description: t('error_unable_to_stream', 'Unable to stream this station. Please try another one.'),
        variant: "destructive",
      });
    }
  };

  // Function to handle play from station cards (always play new station and navigate)
  const handleStationCardPlay = async (selectedStation: any) => {
    try {
      // Always play the selected station (will auto-stop current if different)
      await playStation(selectedStation);
      
      // Navigate to the station's detail page with translated URL
      const stationUrl = `/station/${selectedStation.slug || selectedStation._id}`;
      const translatedUrl = getLocalizedUrl(stationUrl);
      setLocation(translatedUrl);
    } catch (error) {
      // Station card play failed
      toast({
        title: t('error_playback_error', 'Playback Error'),
        description: t('error_unable_to_stream', 'Unable to stream this station. Please try another one.'),
        variant: "destructive",
      });
    }
  };



  const { vote, owner } = useStationVote(station?._id ?? '', true);
  // A narrower viewport can unmount the room. Keep its draft in memory only for this account and station.
  const chatDraft = useMemo(() => createRef<StationChatDraft>(), [station?._id, owner]);
  const totalVotes = vote?.votes ?? station?.votes ?? 0;
  const isCurrentStationPlaying = currentStation?._id === station?._id && isPlaying;
  const pageStationMeta = currentStation?._id === station?._id ? stationMeta : null;
  const pageTrack = station ? playbackTrack(pageStationMeta,station.name) : undefined;
  const rawTags: unknown = station?.tags;
  const stationTags = typeof rawTags === 'string'
    ? Array.from(new Set(rawTags.split(/[,;]/).map(tag => tag.trim().toLowerCase()).filter(Boolean))).slice(0, 3)
    : [];

  const genreSlugs = Array.from(new Set(stationTags.map(genreTagKey)))
    .filter(slug => /[\p{L}\p{N}]/u.test(slug));
  const genreQueries = useQueries({ queries: genreSlugs.map(slug => {
    const path = `/api/genres/slug/${encodeURIComponent(slug)}`;
    return {
      queryKey: [path],
      queryFn: async ({ signal }): Promise<{ name: string; slug: string } | null> => {
        const response = await apiFetch(path, { signal });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error('Could not load station genre');
        return response.json();
      },
      staleTime: 60 * 60 * 1000,
      retry: false,
    };
  }) });
  const genreByTag = new Map(genreSlugs.map((slug, index) => [slug, genreQueries[index].data]));

  const handleShare = async () => {
    const url = window.location.href;
    if (navigator.share && station) {
      try {
        await navigator.share({ title: station.name, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: t('success_link_copied', 'Link Copied'),
        description: t('success_station_link_copied', 'Station link copied to clipboard'),
      });
    } catch {
      toast({ variant: 'destructive', title: t('profile_copy_failed', 'Could not copy the link.') });
    }
  };

  if (stationLoading) {
    return (
      <div className="min-h-screen bg-[#101010] flex items-center justify-center">
        <div className="text-white text-xl">{t('station_details_loading', 'Loading station...')}</div>
      </div>
    );
  }

  if (!station) {
    const errorMessage = error?.message || '';
    const is404 = errorMessage.startsWith('404');
    if (error && !is404) {
      return (
        <div className="min-h-screen bg-[#101010] flex items-center justify-center flex-col gap-4">
          <div className="text-white text-xl">{t('error_connection', 'Connection error. Please try again.')}</div>
          <button 
            onClick={() => refetchStation()} 
            className="px-6 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
          >
            {t('retry', 'Retry')}
          </button>
        </div>
      );
    }
    return (
      <div className="min-h-screen bg-[#101010] text-white flex justify-center items-center pt-10">
        <div className="text-2xl">{t('station_details_not_found', 'Station not found.')}</div>
      </div>
    );
  }

  const closeChat = () => {
    setChatStationId(null);
    if (docked) setChatCollapsed(true);
    requestAnimationFrame(() => (docked ? dockToggle : chatTrigger).current?.focus({ preventScroll: true }));
  };
  const chatButton = chatAvailable && stackedChat && (
    <button type="button" ref={chatTrigger}
      className="station-chat-trigger"
      data-invite={!chatOpen || undefined}
      aria-label={chatLabel} aria-expanded={chatOpen}
      aria-controls={chatOpen ? 'station-live-chat' : undefined}
      onClick={() => setChatStationId(chatOpen ? null : station._id)}>
      <span className="station-chat-trigger__glyph" aria-hidden="true" />
    </button>
  );
  const castButton = !isStationInformationPage(station) && (station.urlResolved || station.url) && (
    <StationCastButton key={`cast-${station._id}`} station={station} metadata={pageStationMeta} accountId={owner}
      genre={stationTags.length ? genreDisplayName(genreByTag.get(genreTagKey(stationTags[0])) ??
        { name: stationTags[0], slug: stationTags[0] }, language) : undefined} />
  );

  const shownDescription = stationEditorial?.summary ?? selectStationVisibleDescription(station, language, getStationCountryName(station, 'en'));
  const requestStation = { ...station, description: shownDescription };
  const stationDetails = (
    <ul className="station-about__details">
      {stationFlag && <li>
        <StationLocationFlag key={station._id} src={stationFlag} country={stationCountryName || station.countryCode || ''}
          city={station.city?.trim() || station.state} />
      </li>}
      {Number(station.bitrate) > 0 && <li className="station-about__tag">{station.bitrate} kbps</li>}
      {station.codec?.trim() && <li className="station-about__tag">{station.codec.trim().toUpperCase()}</li>}
      {stationFlag && <li className="station-about__tag">{station.countryCode?.trim().toUpperCase()}</li>}
      {stationTags.map(tag => {
        const genre = genreByTag.get(genreTagKey(tag));
        const href = genre?.slug
          ? getLocalizedUrl(`/genres/${encodeURIComponent(genre.slug)}`)
          : `${getLocalizedUrl('/search')}?${new URLSearchParams({ q: tag })}`;
        return <li key={tag}><Link className="station-about__tag" href={href}>
          {genreDisplayName(genre ?? { name: tag, slug: tag }, language)}
        </Link></li>;
      })}
    </ul>
  );

  return (
    <div>
      {/* SEO Head for Station Page */}
      <SeoHead 
        stationData={station ? {
          name: station.name,
          stationPageMode: station.stationPageMode,
          slug: station.slug || station._id,
          favicon: station.favicon,
          descriptions: station.descriptions,
          country: station.country,
          countryCode: station.countryCode,
          language: station.language,
          tags: station.tags,
          bitrate: station.bitrate,
          votes: station.votes
        } : null}
        pageType="station"
      />
      
      {station && (
        <>
          {/* Task #371: legacy inline breadcrumb removed. The shared
              <RouteBreadcrumbs /> mounted in the layout (App.tsx) now
              renders the SSR-equivalent trail with the real station name
              fed in via useBreadcrumbLastItemName(station?.name) above. */}

          {/* Radio Playing Section - Mobile First Responsive */}
          <div className={`relative bg-[#101010] md:bg-[#1D1D1D] py-4 md:py-0 overflow-hidden ${hasError && currentStation?._id === station._id ? 'isolate min-h-[420px] md:min-h-[340px]' : ''}`}>
            {/* Connection Failed Overlay - Figma: 1512x308, #00000080, blur(13px) */}
            {hasError && currentStation?._id === station._id && (
              <div 
                className="absolute inset-0 z-50 flex flex-col items-center overflow-y-auto px-4 py-6"
                data-testid="station-playback-error"
                style={{
                  backgroundColor: 'rgba(0, 0, 0, 0.5)',
                  backdropFilter: 'blur(13px)',
                  WebkitBackdropFilter: 'blur(13px)'
                }}
              >
                <button
                  type="button"
                  onClick={() => stopStation()}
                  className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center hover:opacity-80 transition-opacity focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                  aria-label={controlLabels.close}
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-[#1D1D1D]">
                    <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={2.5} />
                  </span>
                </button>
                
                {/* Error Icon - Figma: 82x82 circle with nosignal.png inside */}
                <div 
                  className="mt-auto flex shrink-0 items-center justify-center mb-4"
                  style={{
                    width: '82px',
                    height: '82px',
                    borderRadius: '87.23px',
                    backgroundColor: '#FF415829'
                  }}
                >
                  <img 
                    src={nosignalIcon} 
                    alt="No Signal"
                    style={{
                      width: '40.92px',
                      height: '54.09px'
                    }}
                  />
                </div>
                
                {/* Error Message */}
                <h3 
                  className="text-center text-white text-xl md:text-2xl font-medium mb-1"
                  style={{ fontFamily: "'Ubuntu', system-ui, sans-serif" }}
                >
                  {t('error_playback_error', language === 'de' ? 'Wiedergabefehler' : 'Playback error')}
                </h3>
                <p 
                  className="text-white/80 text-sm md:text-base text-center px-4 mb-6"
                  style={{ fontFamily: "'Ubuntu', system-ui, sans-serif" }}
                >
                  {t('error_unable_to_stream', language === 'de'
                    ? 'Die Verbindung zum Stream ist fehlgeschlagen. Versuche es erneut oder wähle einen anderen Sender.'
                    : 'The stream connection failed. Try again or choose another station.')}
                </p>
                
                <div className="mb-auto flex max-w-full shrink-0 flex-wrap items-start justify-center gap-3">
                  <button type="button" onClick={handlePlay}
                    disabled={isStationInformationPage(station)}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded border border-white/40 px-4 py-2 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
                    <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
                    {t('general_try_again', language === 'de' ? 'Erneut versuchen' : 'Try again')}
                  </button>
                  <StationPlaybackReportButton stationId={station._id} stationName={station.name} />
                </div>
              </div>
            )}
            
            <div aria-hidden="true" className="station-playing-glow hidden md:block absolute pointer-events-none" />
            <div className="container station-playing-container m-auto relative z-10">
              <div className="station-playing-row items-center justify-between gap-5 lg:flex bg-[#151515] md:bg-transparent rounded">
                <div className="station-playing-column min-w-0">
                <div className="station-playing-main">
                  {/* Station Image - Figma: Mobile 79x79, Desktop 224x224, border-radius 11.14px, border 2.24px */}
                  <div 
                    data-testid="station-playing-cover"
                    className="station-playing-cover relative size-[79px] shrink-0 overflow-hidden rounded-[7.9px] md:size-[224px] md:rounded-[11.144px] md:border-[2.24px] md:border-[#424242] md:shadow-[0_6.686px_53.491px_#04282c]"
                  >
                    <StationLogo 
                      station={station} 
                      size="hero"
                      priority={true}
                      className="w-full h-full"
                    />
                    {!isStationInformationPage(station) && <StationArtwork key={station._id}
                      track={pageTrack} country={station.countryCode} spotifyTrackId={pageStationMeta?.spotifyTrackId}
                      language={language} labels={controlLabels} premiumUrl={getLocalizedUrl('/premium')}
                      userId={owner ?? undefined} premium={isPremium} playing={isCurrentStationPlaying}
                      buffering={currentStation?._id === station._id && playbackLoading}
                      audio={audioElement} onPlay={handlePlay} onStep={async forward => {
                        if (!forward && canGoToPreviousStation && !canGoToPreviousStation(station)) return;
                        const next = await (forward ? nextStation : previousStation)(station);
                        if (next) setLocation(getLocalizedUrl('/station/' + (next.slug || next._id)));
                      }} />}
                    {station.bitrate >= 128 && <img className="station-hq pointer-events-none absolute start-1.5 top-1.5 md:start-3 md:top-3"
                      src="/icons/playing-section/hq.svg" width="28" height="16" alt="HQ" />}
                  </div>

                  {/* Station Info and Controls - Figma Layout */}
                  <div className="station-playing-info relative min-w-0 pt-1 md:pt-[9px]">
                    {/* Top Section: Equalizer + Station Name + Vote Count */}
                    <div className="min-w-0">
                      <div className="station-playing-equalizer" aria-hidden="true">
                        <AnimatedEqualizer isPlaying={isCurrentStationPlaying} color="#FF4199" />
                      </div>
                      {isMobile && chatButton}

                      {/* Station Name + Vote Count Row */}
                      <div className="mt-2 flex items-center gap-2 md:mt-[9px] md:gap-3">
                        {/* Station Name - Figma: Mobile 16px/700 | Desktop 32px/500 - NO truncate */}
                        <h1 
                          className="text-white text-left text-base md:text-[32px] font-bold md:font-medium min-w-0 break-words leading-none md:leading-[38px]"
                          style={{ 
                            fontFamily: "'Ubuntu', system-ui, sans-serif"
                          }}
                        >
                          {station.name}
                        </h1>
                        
                        <VoteButton key={station._id} stationId={station._id}
                          label={controlLabels.vote + ' · ' + totalVotes}
                          appearance="plain" className="station-playing-vote station-vote-count">
                          {formatVoteCount(totalVotes)}
                        </VoteButton>
                        <span className="sr-only" role="status" aria-atomic="true">
                          {totalVotes} {t('station_vote_total_label', language === 'tr' ? 'oy' : language === 'de' ? 'Stimmen' : 'votes')}
                        </span>
                      </div>

                      {/* Now Playing Meta or Country - Figma: Mobile 14px/500 | Desktop 16px/500 */}
                      {/* Mobile: 35 char limit for song title */}
                      <div 
                        className="text-gray-300 truncate mt-1 md:mt-[6px] text-left text-sm leading-4 md:text-base md:leading-[18px] max-w-full overflow-hidden"
                        style={{ 
                          fontFamily: "'Ubuntu', system-ui, sans-serif",
                          fontWeight: 500
                        }}
                      >
                        <PlaybackSubtitle className="station-playing-subtitle" stationId={station._id} stationName={station.name} metadata={pageStationMeta} playing={isPlaying} buffering={playbackLoading} error={hasError} active={currentStation?._id===station._id} fallback={stationCountryName}/>
                      </div>
                    </div>

                    <div className="hidden items-center gap-[9px] md:flex mt-[19px]">
                      <StationTrackLinks track={pageTrack} />
                      {!isMobile && castButton}
                      <button type="button" onClick={handleShare}
                        className="shrink-0 rounded-full hover:opacity-80" data-testid="station-share-desktop"
                        title={controlLabels.share} aria-label={controlLabels.share}>
                        <img src={shareIcon} alt="" width={26} height={26} />
                      </button>
                    </div>

                  </div>
                  <div className="station-playing-controls">
                    <div className="station-playing-transport">
                      <StationControlButtonGroup currentPageStation={station} labels={controlLabels} appearance="playing-section" hideVote
                        onStationChange={next => setLocation(getLocalizedUrl(`/station/${next.slug || next._id}`))}
                        size={isMobile ? 'compact' : 'default'} />
                      <PlaybackVolumeControl className="station-playing-volume hidden md:flex" />
                    </div>
                    <StationStreamAvailability station={station} language={language} />
                  </div>
                  {stackedChat && <div className="station-playing-action-bar">
                    <div className="station-playing-mobile-links md:hidden">
                      <StationTrackLinks track={pageTrack} />
                      {isMobile && castButton}
                    </div>
                    <div className="station-playing-actions" data-testid="station-playing-actions">
                      {isMobile ? (
                        <button type="button" onClick={handleShare} className="station-playing-share-mobile md:hidden"
                          title={controlLabels.share} aria-label={controlLabels.share} data-testid="station-share-mobile">
                          <span className="station-playing-share-icon" aria-hidden="true">
                            <img src="/icons/playing-section/share-circle-mobile.svg" alt="" width={26} height={26} />
                            <img src="/icons/playing-section/share-arrow-mobile.svg" alt="" width={14} height={14} />
                          </span>
                        </button>
                      ) : chatButton}
                    </div>
                  </div>}
                </div>

                </div>
                <div className="station-playing-side min-w-0 flex-1">
                  {!stackedChat && (!chatOpen || (microChat && wideStationGrid && showAdvertisements)) && (
                    <div className={isAdFree ? 'mt-4 text-center sm:mt-0 hidden lg:block' : 'mt-4 text-center sm:mt-0 hidden lg:grid'}
                      data-testid="station-desktop-ad-frame"
                      style={isAdFree ? undefined : { width: 'clamp(224px, 25%, 300px)', flexShrink: 0, gridTemplateRows: 'minmax(224px, auto)', alignItems: 'center' }}>
                      <div style={isAdFree ? undefined : { minHeight: '224px' }}>
                        {showAdvertisements && (advertisements && advertisements.some((ad: any) => ad.position === 'desktop_sidebar' && ad.isActive) ? (
                          <Suspense fallback={<div className="bg-gray-800 rounded flex items-center justify-center text-gray-400 w-[218px] h-[218px] flex-none animate-pulse" />}>
                            <AdCarousel
                              ads={advertisements}
                              position="desktop_sidebar"
                              autoSwitchInterval={DIRECT_AD_ROTATION_MS}
                              placeholderText={t('general_ad_space', 'Ad Space')}
                              fallback={<AdSenseUnit adSlot={AD_SLOTS.stationSidebar} creativeHeight={224} />}
                            />
                          </Suspense>
                        ) : (
                          <Suspense fallback={<div className="bg-gray-800 rounded flex items-center justify-center text-gray-400 w-full h-[224px] flex-none animate-pulse" />}>
                            <AdSenseUnit adSlot={AD_SLOTS.stationSidebar} creativeHeight={224} />
                          </Suspense>
                        ))}
                      </div>
                    </div>
                  )}
                  {chatOpen && (
                    <div key="room" className="station-playing-chat min-w-0 px-2 pb-2 md:p-0" data-compact={microChat || undefined}>
                      {docked && (
                        <button ref={dockToggle} type="button" className="station-chat-handle"
                          title={chatToggleLabel} aria-label={chatToggleLabel}
                          aria-expanded={!microChat} aria-controls="station-live-chat"
                          onClick={() => microChat ? setChatCollapsed(false) : closeChat()}>
                          <ChevronRight size={17} strokeWidth={2.5} aria-hidden="true" />
                        </button>
                      )}
                      <Suspense fallback={<div id="station-live-chat" role="status" className="grid h-full place-items-center rounded-lg bg-[#262626] text-white">{t('general_loading', 'Loading…')}</div>}>
                        <StationLiveChat key={station._id} stationId={station._id} onClose={closeChat}
                          docked={docked} compact={microChat} draft={chatDraft} />
                      </Suspense>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <section className="station-about" aria-labelledby="station-about-title">
            <div className="container station-about__layout">
              <div>
                <div className="station-about__heading">
                  <h2 id="station-about-title" className="station-about__title">{t('station_about_station', 'About the station')}</h2>
                  <StationRequestButton key={station._id} station={requestStation} suggest />
                </div>
                <div className="station-about__copy">
                  {isStationInformationPage(station) && (
                    <p className="station-intro mb-3">{getStationInformationCopy(language, station.name).intro}</p>
                  )}
                  <StationArticle
                    text={shownDescription}
                    expanded={isAboutExpanded}
                    onExpandedChange={setIsAboutExpanded}
                    moreLabel={t('general_more', 'more')}
                    lessLabel={t('faq_show_less', 'less')}
                  />
                </div>
                <div className="station-about__footer">
                  {stationDetails}
                  {!isMobile && <StationRequestButton key={station._id} station={requestStation} />}
                </div>
              </div>
              <StationAppDownloads />
            </div>
          </section>

          <StationPanels key={station._id} station={station}
            playing={isCurrentStationPlaying} track={pageTrack}
            similar={filteredSimilarStations} onPlay={handleStationCardPlay} />
          {isMobile && !isStationInformationPage(station) && (
            <Suspense fallback={null}>
              <MobileStationSongs key={station._id} station={station} playing={isCurrentStationPlaying} track={pageTrack} />
            </Suspense>
          )}
          {isMobile && (
            <div className="container station-owner-footer">
              <StationRequestButton key={station._id} station={requestStation} />
            </div>
          )}

          <div className="container m-auto space-y-4 pb-10 text-white">
            {/* Similar Radios Section - Independent Loading */}
            {(loadingSimilar || (filteredSimilarStations && filteredSimilarStations.length > 0)) && (
              <div>
                <div className="py-6">
                  <h2 className="text-xl font-bold">
                    {getStationRelatedHeading(language, 'country', '', localeTranslations)}
                  </h2>
                </div>
                <StationSimilarGrid
                  key={JSON.stringify([station._id, targetCountry])}
                  withAd={showAdvertisements && wideStationGrid && !hasMiddleSponsor && !loadingSimilar}
                  moreLabel={t('see_more', 'See More')}
                >
                  {loadingSimilar ? (
                    // Skeleton loading - 12 placeholder cards
                    Array.from({ length: 12 }).map((_, idx) => (
                      <div key={`skeleton-similar-${idx}`} className="flex items-center rounded-lg bg-[#2F2F2F] p-4 overflow-hidden min-h-[110px]">
                        <Skeleton className="h-[73px] w-[73px] flex-shrink-0 bg-gray-700" style={{ borderRadius: '7.3px' }} />
                        <div className="ml-4 flex-1 space-y-2">
                          <Skeleton className="h-5 w-3/4 bg-gray-700" />
                          <Skeleton className="h-4 w-1/2 bg-gray-700" />
                          <Skeleton className="h-3 w-1/4 bg-gray-700" />
                        </div>
                        <div className="ml-auto flex items-center gap-2">
                          <Skeleton className="h-10 w-10 rounded-full bg-gray-700" />
                          <Skeleton className="h-10 w-10 rounded-full bg-gray-700" />
                        </div>
                      </div>
                    ))
                  ) : filteredSimilarStations.map((similarStation: Station, index) => (
                    <div key={similarStation._id} className="group flex cursor-pointer items-center rounded-lg bg-[#2F2F2F] p-4 overflow-hidden min-h-[110px] transition-colors duration-300 hover:bg-[#383838]">
                      <div className="h-[73px] w-[73px] flex-shrink-0 overflow-hidden rounded-[7.3px]">
                        <StationLogo
                          station={similarStation}
                          size="card"
                          className="!w-[73px] !h-[73px]"
                          alt={getStationImageAlt(similarStation, language, t)}
                        />
                      </div>
                      <Link
                        href={getLocalizedUrl(`/station/${similarStation.slug || similarStation._id}`)}
                        onClick={(e) => {
                          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          e.stopPropagation();
                          handleStationCardPlay(similarStation);
                        }}
                        className="ml-4 min-w-0 flex-1 text-left rounded p-2 me-1"
                      >
                        <div>
                          <h3 className="text-[16px] font-medium text-white truncate" style={{ fontFamily: "'Ubuntu', system-ui, sans-serif", fontWeight: 500 }}>
                            {similarStation.name}
                          </h3>
                          <RelatedStationSubtitle station={similarStation} language={language} index={index} similarTo={similarTo} />
                          {/* Vote Count */}
                          {similarStation.votes !== undefined && (
                            <div className="flex items-center gap-1 text-xs text-white/70 mt-1" style={{ fontFamily: "'Ubuntu', system-ui, sans-serif" }}>
                              <ThumbsUpIcon className="w-3 h-3" />
                              <span>{formatVoteCount(similarStation.votes || 0)}</span>
                            </div>
                          )}
                        </div>
                      </Link>
                      <div className="ml-auto flex shrink-0 items-center gap-2">
                        {/* Favorite Button - Mobile Only - Figma: 40x40, border 1.6px, transparent bg, icon 22.4px */}
                        <div className="md:hidden">
                          <FavoriteButton 
                            stationId={similarStation._id} 
                            className="!w-10 !h-10 !rounded-[32.22px] !border-[1.6px] !border-black !bg-transparent"
                            iconSizeOverride="22.4px"
                            borderWidth="1.6px"
                          />
                        </div>
                        {/* Play Button - with hover effect */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleStationCardPlay(similarStation);
                          }}
                          className={`flex items-center justify-center w-10 h-10 rounded-full transition-colors duration-300 ${
                            currentStation?._id === similarStation._id && isPlaying 
                              ? 'bg-[#FF4199] hover:bg-[#E63A87]' 
                              : 'bg-[#656565] hover:bg-[#FF4199] group-hover:bg-[#FF4199]'
                          }`}
                        >
                          <span className="sr-only">{controlLabels.play}</span>
                          {currentStation?._id === similarStation._id && isPlaying ? (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[26px] w-[26px] text-white">
                              <path fillRule="evenodd" d="M6.75 5.25a.75.75 0 0 1 .75-.75H9a.75.75 0 0 1 .75.75v13.5a.75.75 0 0 1-.75.75H7.5a.75.75 0 0 1-.75-.75V5.25Zm7.5 0A.75.75 0 0 1 15 4.5h1.5a.75.75 0 0 1 .75.75v13.5a.75.75 0 0 1-.75.75H15a.75.75 0 0 1-.75-.75V5.25Z" clipRule="evenodd"></path>
                            </svg>
                          ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[26px] w-[26px] text-white ml-0.5">
                              <path fillRule="evenodd" d="M4.5 5.653c0-1.427 1.529-2.33 2.779-1.643l11.54 6.347c1.295.712 1.295 2.573 0 3.286L7.28 19.99c-1.25.687-2.779-.217-2.779-1.643V5.653Z" clipRule="evenodd"></path>
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </StationSimilarGrid>
              </div>
            )}

            {/* Wide screens use the grid instead of a Google banner. Keep
                direct sponsors in their original full-width format. */}
            {showAdvertisements && !isMobile && (!wideStationGrid || hasMiddleSponsor) && (
              <div className="hidden md:block pt-10 pb-6 md:empty:hidden" data-ad-section="station-content-desktop">
                {hasMiddleSponsor ? (
                  <Suspense fallback={null}>
                    <AdCarousel
                      ads={advertisements}
                      position="middle_section"
                      autoSwitchInterval={DIRECT_AD_ROTATION_MS}
                      fallback={wideStationGrid ? null : <StationAdBanner />}
                    />
                  </Suspense>
                ) : <StationAdBanner />}
              </div>
            )}

            {/* Mobile Bottom Ad — hidden for premium users */}
            {showAdvertisements && isMobile && (
              <div className="md:hidden pt-10 pb-6 empty:hidden" data-ad-section="station-content-mobile">
                {advertisements && advertisements.some((ad: any) => ad.position === 'mobile_bottom' && ad.isActive) ? (
                  <Suspense fallback={null}>
                    <AdCarousel
                      ads={advertisements}
                      position="mobile_bottom"
                      autoSwitchInterval={DIRECT_AD_ROTATION_MS}
                      fallback={<StationAdBanner />}
                    />
                  </Suspense>
                ) : <StationAdBanner />}
              </div>
            )}

            {/* More from Country Section - Independent Loading with Skeleton */}
            {stationCountryQuery && (loadingCountry || (filteredCountryStations && filteredCountryStations.length > 0)) && (
              <div>
                <div className="py-6">
                  <h2 className="text-xl font-bold">
                    {getStationRelatedHeading(language, 'country', stationCountryName, localeTranslations)}
                  </h2>
                </div>
                <div className={STATION_GRID}>
                  {loadingCountry ? (
                    // Skeleton loading - 12 placeholder cards
                    Array.from({ length: 12 }).map((_, idx) => (
                      <div key={`skeleton-country-${idx}`} className="flex items-center rounded-lg bg-[#2F2F2F] p-4 overflow-hidden min-h-[110px]">
                        <Skeleton className="h-[73px] w-[73px] flex-shrink-0 bg-gray-700" style={{ borderRadius: '7.3px' }} />
                        <div className="ml-4 flex-1 space-y-2">
                          <Skeleton className="h-5 w-3/4 bg-gray-700" />
                          <Skeleton className="h-4 w-1/2 bg-gray-700" />
                          <Skeleton className="h-3 w-1/4 bg-gray-700" />
                        </div>
                        <div className="ml-auto flex items-center gap-2">
                          <Skeleton className="h-10 w-10 rounded-full bg-gray-700" />
                          <Skeleton className="h-10 w-10 rounded-full bg-gray-700" />
                        </div>
                      </div>
                    ))
                  ) : filteredCountryStations.map((countryStation: Station, index) => (
                    <div key={countryStation._id} className="group flex cursor-pointer items-center rounded-lg bg-[#2F2F2F] p-4 overflow-hidden min-h-[110px] transition-colors duration-300 hover:bg-[#383838]">
                      <div className="h-[73px] w-[73px] flex-shrink-0 overflow-hidden rounded-[7.3px]">
                        <StationLogo
                          station={countryStation}
                          size="card"
                          className="!w-[73px] !h-[73px]"
                          alt={getStationImageAlt(countryStation, language, t)}
                        />
                      </div>
                      <Link
                        href={getLocalizedUrl(`/station/${countryStation.slug || countryStation._id}`)}
                        onClick={(e) => {
                          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          e.stopPropagation();
                          handleStationCardPlay(countryStation);
                        }}
                        className="ml-4 min-w-0 flex-1 text-left rounded p-2 me-1"
                      >
                        <div>
                          <h3 className="text-[16px] font-medium text-white truncate" style={{ fontFamily: "'Ubuntu', system-ui, sans-serif", fontWeight: 500 }}>
                            {countryStation.name}
                          </h3>
                          <RelatedStationSubtitle station={countryStation} language={language} index={index} />
                          {/* Vote Count */}
                          {countryStation.votes !== undefined && (
                            <div className="flex items-center gap-1 text-xs text-white/70 mt-1" style={{ fontFamily: "'Ubuntu', system-ui, sans-serif" }}>
                              <ThumbsUpIcon className="w-3 h-3" />
                              <span>{formatVoteCount(countryStation.votes || 0)}</span>
                            </div>
                          )}
                        </div>
                      </Link>
                      <div className="ml-auto flex shrink-0 items-center gap-2">
                        {/* Favorite Button - Mobile Only - Figma: 40x40, border 1.6px, transparent bg, icon 22.4px */}
                        <div className="md:hidden">
                          <FavoriteButton 
                            stationId={countryStation._id} 
                            className="!w-10 !h-10 !rounded-[32.22px] !border-[1.6px] !border-black !bg-transparent"
                            iconSizeOverride="22.4px"
                            borderWidth="1.6px"
                          />
                        </div>
                        {/* Play Button - with hover effect */}
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleStationCardPlay(countryStation);
                          }}
                          className={`flex items-center justify-center w-10 h-10 rounded-full transition-colors duration-300 ${
                            currentStation?._id === countryStation._id && isPlaying 
                              ? 'bg-[#FF4199] hover:bg-[#E63A87]' 
                              : 'bg-[#656565] hover:bg-[#FF4199] group-hover:bg-[#FF4199]'
                          }`}
                        >
                          <span className="sr-only">{controlLabels.play}</span>
                          {currentStation?._id === countryStation._id && isPlaying ? (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[26px] w-[26px] text-white">
                              <path fillRule="evenodd" d="M6.75 5.25a.75.75 0 0 1 .75-.75H9a.75.75 0 0 1 .75.75v13.5a.75.75 0 0 1-.75.75H7.5a.75.75 0 0 1-.75-.75V5.25Zm7.5 0A.75.75 0 0 1 15 4.5h1.5a.75.75 0 0 1 .75.75v13.5a.75.75 0 0 1-.75.75H15a.75.75 0 0 1-.75-.75V5.25Z" clipRule="evenodd"></path>
                            </svg>
                          ) : (
                            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-[26px] w-[26px] text-white ml-0.5">
                              <path fillRule="evenodd" d="M4.5 5.653c0-1.427 1.529-2.33 2.779-1.643l11.54 6.347c1.295.712 1.295 2.573 0 3.286L7.28 19.99c-1.25.687-2.779-.217-2.779-1.643V5.653Z" clipRule="evenodd"></path>
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* See More Button - Responsive: min 110px, auto width for long translations */}
                <div className="py-6 flex justify-center">
                  <button
                    onClick={() => {
                      if (showMoreCountryCount === 0) {
                        // First click: expand to 24
                        setShowMoreCountryCount(1);
                      } else {
                        // Second click: go to /radios page with country filter
                        // CRITICAL: Separate path and query string - getLocalizedUrl only translates the path portion
                        const localizedPath = getLocalizedUrl('/radios');
                        setLocation(`${localizedPath}?country=${encodeURIComponent(stationCountryQuery)}`);
                      }
                    }}
                    className="px-6 py-3 rounded-[25px] bg-white/20 hover:bg-white/30 transition-colors whitespace-nowrap"
                    style={{
                      minWidth: '110px',
                      height: '45px',
                      fontFamily: "'Ubuntu', system-ui, sans-serif",
                      fontWeight: 700,
                      fontSize: '15px',
                      lineHeight: '100%',
                      textAlign: 'center',
                      color: 'white',
                    }}
                    data-testid="button-see-more-country"
                  >
                    {t('see_more', 'See More')}
                  </button>
                </div>
              </div>
            )}
          </div>
          {!isMobile && <StationAppBanner />}
          {showAdvertisements && wideStationGrid && (
            <div className="container hidden xl:block pt-10 pb-8 xl:empty:hidden" data-ad-section="station-after-app">
              <StationAdBanner adSlot={AD_SLOTS.catalogFooter} />
            </div>
          )}
        </>
      )}
      
      {!station && (
        <div className="text-2xl text-white flex justify-center items-center pt-10">
          {t('station_not_found', 'Station not found.')}
        </div>
      )}
    </div>
  );
}
