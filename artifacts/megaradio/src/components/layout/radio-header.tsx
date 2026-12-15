import { useState, useEffect, useContext, useRef, useMemo, useCallback, Suspense, lazy } from "react";
import { createPortal } from "react-dom";
import { fetchStationCardList } from '@/lib/station-card-list-request';
import { getLocalizedCountryDisplayName } from '@/utils/localized-country';
import { foldForSearch } from '@/utils/search-text';
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from '@/lib/queryClient';
import { AccountNotifications } from './account-notifications';
import MessagePreviewPanel, { MessagePreviewTrigger } from './message-preview-panel';
import { useAccountNotifications } from '@/hooks/useAccountNotifications';
import { useUnreadMessageCount } from '@/hooks/useUnreadMessageCount';
import { tvPairingLoginReturnTo, withAuthReturnTo } from '@/lib/safe-auth-return';
import { Link, useLocation } from "wouter";
import { PanelLeftClose, PanelLeftOpen, User } from "lucide-react";
import { useGlobalPlayer } from "@/hooks/useGlobalPlayer";
import { useAuth } from "@/hooks/useAuth";
import { UserMenuDropdown } from "@/components/ui/UserMenuDropdown";
import { PublicProfileAvatar } from "@/components/ui/public-profile-avatar";
const MobileNavigation = lazy(() => import('./mobile-navigation'));
const QuickSearchDialog = lazy(() => import('./quick-search-dialog'));
const AddYourStationModal = lazy(() => import('@/components/modals/AddYourStationModal'));
const RequestStationModal = lazy(() => import('@/components/modals/RequestStationModal'));
import { ScrollArea } from '@/components/ui/scroll-area';
import { formatSearchVoteCount } from '@/lib/search-presentation';
import { getQuickSearchCopy } from '@/lib/quick-search-copy';
import { requestHomeSearch, revealSearchResult } from '@/lib/home-search';
import { useTranslation } from "@/hooks/useTranslation";
import { getProfileNavCopy } from '@/lib/profile-nav-copy';
import { MessagesNavigationContext } from './messages-navigation';
import { logoutAccount } from '@/lib/logout';
import { toast } from '@/hooks/use-toast';
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { URL_TRANSLATIONS } from "@workspace/seo-shared/url-translations";
import { getImageUrl, getUserDisplayName } from "@/lib/utils";
import { getStationUrl } from "@/utils/slugs";
import { StationLogo } from "@/components/ui/station-logo";
import { HeaderBrand } from './header-brand';
import { CountryPickerAnchorContext } from './country-picker-anchor';
import { countryFlagUrl, knownCountryCode } from '@/utils/country-flag';
import { getLanguageForCountry } from "@workspace/seo-shared/seo-config";
import {
  canonicalizeCountry,
  countrySlug,
  getRegionSlugForCountry,
} from "@workspace/seo-shared/country-regions";
import { Music, Globe, ThumbsUp, Crown, Heart, Compass, MessageCircle, MessageSquareWarning, LogOut } from "lucide-react";
import {
  buildDropdownKeyHandler as buildSharedDropdownKeyHandler,
  focusFirstInside as focusFirstInsideShared,
} from "@/lib/dropdown-keyboard";
import { usePremiumStatus } from "@/hooks/usePremiumStatus";

interface RadioHeaderProps {
  profileLayout?: boolean;
  showSearch?: boolean;
  selectedCountry?: string;
  onCountryChange?: (country: string, isManual?: boolean) => void;
}

export default function RadioHeader({ 
  profileLayout = false,
  showSearch = true,
  selectedCountry = "all",
  onCountryChange
}: RadioHeaderProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchReturnFocusRef = useRef<HTMLElement | null>(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [addStationTrigger, setAddStationTrigger] = useState<HTMLButtonElement | null>(null);
  const [stationRequestOpen, setStationRequestOpen] = useState(false);
  const stationRequestTrigger = useRef<HTMLElement | null>(null);
  const [messagePreview, setMessagePreview] = useState<{ owner: string; trigger: HTMLButtonElement } | null>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [isNotificationDropdownOpen, setIsNotificationDropdownOpen] = useState(false);
  const [isMobileProfileMenuOpen, setIsMobileProfileMenuOpen] = useState(false);
  
  const { t, setLanguage, localeTranslations } = useTranslation();
  const { getLocalizedUrl, cleanPath, englishPath, navigateTranslated, currentLanguage } = useSeoRouting();
  const quickSearchCopy = getQuickSearchCopy(currentLanguage);
  const profileNavCopy = getProfileNavCopy(currentLanguage);
  const messagesNavigation = useContext(MessagesNavigationContext);
  const messagesNavigationLabel = messagesNavigation?.expanded ? profileNavCopy.collapse : profileNavCopy.expand;
  const englishProfileNav = getProfileNavCopy('en');
  const profileNavLabel = (key: string, name: keyof typeof profileNavCopy) => {
    const value = localeTranslations?.[key]?.trim();
    return value && !(currentLanguage !== 'en' && value === englishProfileNav[name]) ? value : profileNavCopy[name];
  };
  const langPrefix = currentLanguage === "en" ? "" : `/${currentLanguage}`;
  // 2026-05-12 SEO audit: header search dropdown was emitting hardcoded
  // /<lang>/regions/... links, but per-language routes expect the
  // translated segment (e.g. /tr/bolgeler/...). Resolve from the shared
  // URL_TRANSLATIONS map; falls back to "regions" for English / unknown.
  const getLocalizedRegionsSegment = (): string =>
    URL_TRANSLATIONS[currentLanguage]?.['regions'] || 'regions';
  const [location, setLocation] = useLocation();
  const loginReturnTo = tvPairingLoginReturnTo(location, typeof window === 'undefined' ? '' : window.location.search);
  
  // Use getLanguageForCountry helper from @shared/seo-config (single source of truth)
  
  // Country selection state
  const [selectedCountryObj, setSelectedCountryObj] = useState<{ name: string; code: string } | null>(null);
  const pickerControl = useContext(CountryPickerAnchorContext);
  const [localCountryAnchor, setLocalCountryAnchor] = useState<HTMLButtonElement | null>(null);
  const countryAnchor = pickerControl ? pickerControl.anchor : localCountryAnchor;
  const setCountryAnchor = pickerControl?.setAnchor ?? setLocalCountryAnchor;
  const isCountryDropdownOpen = countryAnchor !== null;
  const [countrySearchQuery, setCountrySearchQuery] = useState("");
  const [filteredStations, setFilteredStations] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);

  const closeSearch = useCallback(() => {
    setIsSearchOpen(false);
    setSearchQuery('');
    setDebouncedSearchQuery('');
  }, []);
  const openSearch = useCallback((event?: React.MouseEvent<HTMLButtonElement>, returnFocusTo?: HTMLElement | null) => {
    if (!showSearch) return;
    searchReturnFocusRef.current = returnFocusTo || event?.currentTarget ||
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    setIsMobileMenuOpen(false);
    setCountryAnchor(null);
    setCountrySearchQuery("");
    setIsNotificationDropdownOpen(false);
    setIsMobileProfileMenuOpen(false);
    if (cleanPath === '/' && requestHomeSearch(searchReturnFocusRef.current)) {
      setIsSearchOpen(false);
      return;
    }
    setIsSearchOpen(true);
  }, [showSearch, cleanPath, setCountryAnchor]);

  useEffect(() => {
    if (!showSearch) return;
    const onShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.altKey) return;
      const command = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey;
      if (!command && !slash) return;
      const editable = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"]';
      if (event.composedPath().some(target => target instanceof Element && !!target.closest(editable))) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [showSearch, openSearch]);
  
  // Touch handling for mobile scroll
  const [touchStartY, setTouchStartY] = useState<number>(0);
  const [touchStartTime, setTouchStartTime] = useState<number>(0);
  const [isMac, setIsMac] = useState(false);

  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      setIsMac(/Mac|iPhone|iPad|iPod/.test(navigator.platform));
    }
  }, []);
  
  // Refs for positioning dropdown
  const countryButtonRef = useRef<HTMLButtonElement>(null);
  const countryButtonDesktopRef = useRef<HTMLButtonElement>(null);
  const countryButtonMobileRef = useRef<HTMLButtonElement>(null);
  const countryDropdownRef = useRef<HTMLDivElement>(null);
  const toggleCountryDropdown = (event: React.MouseEvent<HTMLButtonElement>) => {
    const trigger = event.currentTarget;
    setCountrySearchQuery('');
    setCountryAnchor(countryAnchor === trigger ? null : trigger);
  };

  const closeCountryDropdownAndRestoreFocus = useCallback(() => {
    setCountryAnchor(null);
    setCountrySearchQuery('');
    window.requestAnimationFrame(() => countryAnchor?.focus({ preventScroll: true }));
  }, [countryAnchor, setCountryAnchor]);
  const notificationButtonRef = useRef<HTMLButtonElement>(null);
  const notificationButtonDesktopRef = useRef<HTMLButtonElement>(null);
  const mobileProfileButtonRef = useRef<HTMLDivElement>(null);
  // Tracks the trigger button that opened the notification or mobile profile
  // dropdown so keyboard users get focus restored to it on close.
  const lastNotificationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileProfileTriggerButtonRef = useRef<HTMLButtonElement | null>(null);
  // Refs to the rendered dropdown roots, used for the on-open focus move and
  // the Tab/Shift+Tab focus trap inside each open popover.
  const notificationDropdownRef = useRef<HTMLDivElement | null>(null);
  const mobileProfileDropdownRef = useRef<HTMLDivElement | null>(null);

  const toggleNotificationDropdown = useCallback(
    (e: React.MouseEvent<HTMLButtonElement> | React.KeyboardEvent<HTMLButtonElement>) => {
      lastNotificationTriggerRef.current = e.currentTarget;
      setIsNotificationDropdownOpen((prev) => !prev);
    },
    []
  );

  const closeNotificationDropdownAndRestoreFocus = useCallback(() => {
    setIsNotificationDropdownOpen(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        lastNotificationTriggerRef.current?.focus({ preventScroll: true });
      });
    }
  }, []);

  const toggleMobileProfileMenu = useCallback(() => {
    setIsMobileProfileMenuOpen((prev) => !prev);
  }, []);

  const closeMobileProfileMenuAndRestoreFocus = useCallback(() => {
    setIsMobileProfileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        mobileProfileTriggerButtonRef.current?.focus();
      });
    }
  }, []);

  // Focus the first focusable element in a dropdown root once it mounts. If
  // there is nothing focusable, fall back to focusing the root container so
  // Escape and the Tab trap still work.
  const focusFirstInside = useCallback((root: HTMLElement | null) => {
    focusFirstInsideShared(root);
  }, []);

  useEffect(() => {
    if (!isNotificationDropdownOpen) return;
    const id = window.requestAnimationFrame(() => {
      const root = notificationDropdownRef.current;
      const row = root?.querySelector<HTMLElement>('[data-testid^="notification-item-"]');
      if (row) row.focus();
      else focusFirstInside(root);
    });
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const anotherDialog = document.activeElement?.closest('[role="dialog"]');
      if (anotherDialog && anotherDialog !== notificationDropdownRef.current) return;
      closeNotificationDropdownAndRestoreFocus();
    };
    window.addEventListener('keydown', dismissOnEscape);
    return () => {
      window.cancelAnimationFrame(id);
      window.removeEventListener('keydown', dismissOnEscape);
    };
  }, [isNotificationDropdownOpen, focusFirstInside, closeNotificationDropdownAndRestoreFocus]);

  useEffect(() => {
    if (!isMobileProfileMenuOpen) return;
    const id = window.requestAnimationFrame(() => {
      focusFirstInside(mobileProfileDropdownRef.current);
    });
    return () => window.cancelAnimationFrame(id);
  }, [isMobileProfileMenuOpen, focusFirstInside]);

  // Build a keyboard handler that traps Tab/Shift+Tab inside the open
  // dropdown and closes it (with focus restore) on Escape.
  const buildDropdownKeyHandler = useCallback(
    (rootRef: React.RefObject<HTMLDivElement | null>, close: () => void) =>
      buildSharedDropdownKeyHandler<HTMLDivElement>(rootRef, close),
    []
  );

  const { playStation } = useGlobalPlayer();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { isPremium } = usePremiumStatus();
  const notificationUserId = isAuthenticated ? (user?._id || (user as { id?: string } | null)?.id || '') : '';
  const { data: notificationsData } = useAccountNotifications(notificationUserId, 'desktop', 1, true);
  const unreadCount = notificationsData?.unreadCount ?? 0;
  const unreadMessages = useUnreadMessageCount(notificationUserId, true);
  const messageLabel = profileNavLabel('messages', 'messages');
  const messageTrigger = messagePreview?.owner === notificationUserId ? messagePreview.trigger : null;

  function toggleMessagePreview(trigger: HTMLButtonElement) {
    setMessagePreview(messageTrigger === trigger ? null : { owner: notificationUserId, trigger });
  }

  function closeMessagePreview(restoreFocus = false) {
    setMessagePreview(null);
    if (restoreFocus) messageTrigger?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!messageTrigger) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest('[data-message-trigger], [data-message-preview]')) {
        setMessagePreview(null);
      }
    }
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [messageTrigger]);
  useEffect(() => {
    // Marking the last notification as read disables the focused action.
    // Keep keyboard focus in the panel so Escape can still close it.
    const root = notificationDropdownRef.current;
    if (root && unreadCount === 0
      && (!root.contains(document.activeElement) || document.activeElement?.matches(':disabled'))) {
      root.focus({ preventScroll: true });
    }
  }, [unreadCount]);
  const currentPath = (englishPath || cleanPath).replace(/\/$/, '');
  const genresActive = currentPath === '/genres' || currentPath.startsWith('/genres/');

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Detect mobile device
  useEffect(() => {
    const checkMobile = () => {
      setIsMobileDevice(window.innerWidth < 768 || /Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent));
    };
    
    checkMobile();
    window.addEventListener('resize', checkMobile);
    
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Close search dropdown when route changes
  useEffect(() => {
    setIsSearchOpen(false);
    setSearchQuery("");
    setIsMobileMenuOpen(false);
    setCountryAnchor(null);
    setCountrySearchQuery("");
    setMessagePreview(null);
  }, [location, setCountryAnchor]);

  useEffect(() => { setMessagePreview(null); }, [notificationUserId]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('request-station') !== '1') return;
    url.searchParams.delete('request-station');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setStationRequestOpen(true);
  }, [location]);

  function openStationRequest(trigger: HTMLElement | null) {
    stationRequestTrigger.current = trigger;
    setStationRequestOpen(true);
  }

  // Handle click outside to close country dropdown and notification dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      
      // Don't close if clicking on any country button (including mobile)
      const countryButtons = document.querySelectorAll('[data-country-button], .country-selector');
      for (let i = 0; i < countryButtons.length; i++) {
        if (countryButtons[i].contains(target)) {
          return;
        }
      }
      
      // Don't close if clicking inside the search bar or search results
      const searchElements = document.querySelectorAll('[data-search-element]');
      for (let i = 0; i < searchElements.length; i++) {
        if (searchElements[i].contains(target)) {
          return;
        }
      }
      
      // Don't close if clicking inside the country dropdown (portal rendered elements)
      const countryDropdownElements = document.querySelectorAll('[data-country-dropdown]');
      for (let i = 0; i < countryDropdownElements.length; i++) {
        if (countryDropdownElements[i].contains(target)) {
          return;
        }
      }
      
      // Check for notification dropdown clicks (button or dropdown itself)
      const notificationElements = document.querySelectorAll('[data-notification-trigger], [data-notification-dropdown]');
      let clickedNotificationElement = false;
      for (let i = 0; i < notificationElements.length; i++) {
        if (notificationElements[i].contains(target)) {
          clickedNotificationElement = true;
          break;
        }
      }
      
      if (!clickedNotificationElement) {
        setIsNotificationDropdownOpen(false);
      }
      
      // Check for mobile profile dropdown clicks
      const profileElements = document.querySelectorAll('[data-testid="button-mobile-profile"], [data-testid="mobile-profile-dropdown"]');
      let clickedProfileElement = false;
      for (let i = 0; i < profileElements.length; i++) {
        if (profileElements[i].contains(target)) {
          clickedProfileElement = true;
          break;
        }
      }
      
      if (!clickedProfileElement) {
        setIsMobileProfileMenuOpen(false);
      }
      
      setCountryAnchor(null);
      setCountrySearchQuery("");
      // Profile and notification menus close only for an outside target above.
      // Closing them on an inside mousedown removes links before click can fire.
    };

    if (isCountryDropdownOpen || isNotificationDropdownOpen || isMobileProfileMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isCountryDropdownOpen, isNotificationDropdownOpen, isMobileProfileMenuOpen, setCountryAnchor]);

  // Dropdown scroll prevention handled by backdrop only - no body manipulation

  // Fetch countries for dropdown from stations - OPTIMIZED with cache
  const { data: countriesRaw = [], isLoading: countriesLoading } = useQuery<string[]>({
    queryKey: ['/api/filters/countries'],
    staleTime: 10 * 60 * 1000, // 10 minutes - country list rarely changes
    gcTime: 30 * 60 * 1000, // 30 minutes garbage collection
  });

  // Rich country list (small, cached) — filtered client-side just like /search
  const { data: richCountries = [], isFetching: isCountriesFetching, isError: countrySearchError } = useQuery<Array<{ name: string; code?: string; stationCount?: number }>>({
    queryKey: ['/api/countries', 'rich'],
    enabled: isSearchOpen || isCountryDropdownOpen,
    queryFn: async ({ signal }) => {
      const res = await fetch(`/api/countries?format=rich`, { signal });
      if (!res.ok) throw new Error('Country list failed');
      return res.json();
    },
    staleTime: 60 * 60 * 1000,
  });

  // The catalogue returns aliases as separate count rows. Merge by ISO code so
  // each country has a single row with all the stations attributed to it.
  const countries = useMemo(() => {
    const options = new Map<string, { name: string; code?: string; displayName: string; stationCount?: number }>();
    const rows = richCountries.length ? richCountries : countriesRaw.map(name => ({ name, code: knownCountryCode(name), stationCount: undefined }));
    for (const row of rows) {
      const name = row.name?.trim();
      if (!name) continue;
      const code = (row.code || knownCountryCode(name))?.toUpperCase();
      const key = code || name;
      const previous = options.get(key);
      options.set(key, {
        name,
        code,
        displayName: getLocalizedCountryDisplayName(name, currentLanguage),
        stationCount: typeof row.stationCount === 'number' ? (previous?.stationCount ?? 0) + row.stationCount : previous?.stationCount,
      });
    }
    return [...options.values()];
  }, [richCountries, countriesRaw, currentLanguage]);

  const selectedCountryCode = selectedCountry === 'all' || selectedCountry === 'Global' ? undefined
    : countries.find(country => country.name === selectedCountry)?.code || knownCountryCode(selectedCountry);

  const selectedCountryDisplayName = useMemo(() =>
    selectedCountry === 'all' || selectedCountry === 'Global'
      ? t('nav_global', 'Global')
      : getLocalizedCountryDisplayName(selectedCountry, currentLanguage),
  [selectedCountry, currentLanguage, t]);

  const filteredCountries = useMemo(() => {
    if (!countries) return [];

    if (!countrySearchQuery.trim()) {
      return countries; // Show all countries when no search query
    }

    const q = foldForSearch(countrySearchQuery.trim());
    return countries.filter((country) =>
      [country.name, country.displayName, country.code].some(value => foldForSearch(value || '').includes(q))
    );
  }, [countries, countrySearchQuery]);

  // Genre search results for the header dropdown (mirrors /search)
  const { data: genresSearchData, isFetching: isGenresFetching, isError: genreSearchError } = useQuery<{
    genres?: Array<{ slug: string; name: string; stationCount?: number }>;
    data?: Array<{ slug: string; name: string; stationCount?: number }>;
  }>({
    queryKey: ['/api/genres', { search: debouncedSearchQuery, limit: 5 }],
    enabled: isSearchOpen && debouncedSearchQuery.trim().length >= 2,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        search: debouncedSearchQuery.trim(),
        limit: '5',
        page: '1',
      });
      const res = await fetch(`/api/genres?${params}`, { signal });
      if (!res.ok) throw new Error('Genre search failed');
      return res.json();
    },
    staleTime: 60 * 1000,
  });

  const matchingGenres = useMemo(
    () => (genresSearchData?.genres || genresSearchData?.data || []).slice(0, 5),
    [genresSearchData]
  );

  const matchingCountries = useMemo(() => {
    const term = foldForSearch(debouncedSearchQuery.trim());
    if (term.length < 2 || !richCountries.length) return [];
    const seen = new Set<string>();
    const hits: Array<{ name: string; displayName: string; canonical: string; regionSlug: string; stationCount?: number }> = [];
    for (const c of richCountries) {
      if (!c?.name) continue;
      const displayName = getLocalizedCountryDisplayName(c.name, currentLanguage);
      if (![c.name, displayName, c.code || knownCountryCode(c.name)].some(value => foldForSearch(value || '').includes(term))) continue;
      const canonical = canonicalizeCountry(c.name);
      if (seen.has(canonical)) continue;
      const regionSlug = getRegionSlugForCountry(canonical);
      if (!regionSlug) continue;
      seen.add(canonical);
      hits.push({ name: c.name, displayName, canonical, regionSlug, stationCount: c.stationCount });
      if (hits.length >= 5) break;
    }
    return hits;
  }, [debouncedSearchQuery, richCountries, currentLanguage]);

  // Station search — AbortController cancels any in-flight request when the
  // debounced term changes, preventing stale responses from overwriting fresh ones.
  useEffect(() => {
    const searchTerm = debouncedSearchQuery.trim();

    if (!isSearchOpen || searchTerm.length < 2) {
      setFilteredStations([]);
      setIsSearching(false);
      setSearchError(false);
      return;
    }

    const controller = new AbortController();
    setIsSearching(true);
    setSearchError(false);

    const params = new URLSearchParams({ search: searchTerm, limit: '20' });
    fetchStationCardList(params, { signal: controller.signal })
      .then(res => {
        if (!res.ok) throw new Error(`Search failed: ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (!controller.signal.aborted) setFilteredStations(data.stations ?? data.data ?? []);
      })
      .catch(err => {
        // AbortError is expected when the effect re-runs — not a real error.
        if (!controller.signal.aborted && err.name !== 'AbortError') {
          setFilteredStations([]);
          setSearchError(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsSearching(false);
      });

    return () => controller.abort();
  }, [debouncedSearchQuery, isSearchOpen]);

  // Close search and other modals when mobile menu opens
  useEffect(() => {
    if (isMobileMenuOpen) {
      setIsSearchOpen(false);
      setSearchQuery("");
      setCountryAnchor(null);
      setCountrySearchQuery("");
    }
  }, [isMobileMenuOpen]);

  const searchLoading = (searchQuery.trim().length >= 2 && debouncedSearchQuery !== searchQuery) || isSearching || isGenresFetching || isCountriesFetching;
  const hasAnyResults = filteredStations.length > 0 || matchingGenres.length > 0 || matchingCountries.length > 0;

  // Keyboard navigation for the header search dropdown — mirrors /search.
  // Items are flattened in display order: genres → countries → stations.
  const PAGE_STEP = 10;
  const STATION_LIMIT = 20;
  const visibleStations = useMemo(
    () => filteredStations.slice(0, STATION_LIMIT),
    [filteredStations]
  );
  const flatSearchItems = useMemo(() => {
    type Item =
      | { kind: 'genre'; id: string; href: string }
      | { kind: 'country'; id: string; href: string }
      | { kind: 'station'; id: string; station: any };
    const items: Item[] = [];
    for (const g of matchingGenres) {
      items.push({
        kind: 'genre',
        id: `genre-${g.slug}`,
        href: getLocalizedUrl(`/genres/${encodeURIComponent(g.slug)}`),
      });
    }
    for (const c of matchingCountries) {
      items.push({
        kind: 'country',
        id: `country-${c.canonical}`,
        // 2026-05-12 SEO audit: was hardcoded `regions` which produced
        // /tr/regions/... 404s when the matched route expects the
        // language-translated segment (e.g. /tr/bolgeler/...). Use the
        // shared URL_TRANSLATIONS lookup so every language gets the
        // correct localized prefix.
        href: `${langPrefix}/${getLocalizedRegionsSegment()}/${c.regionSlug}/${countrySlug(c.canonical)}`,
      });
    }
    visibleStations.forEach((station: any, idx: number) => {
      const slug = station.slug || station._id || idx;
      items.push({
        kind: 'station',
        id: `station-${slug}-${idx}`,
        station,
      });
    });
    return items;
  }, [matchingGenres, matchingCountries, visibleStations, langPrefix]);

  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);
  const searchItemRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const suppressSearchHoverRef = useRef(false);

  useEffect(() => {
    const onMove = () => { suppressSearchHoverRef.current = false; };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  // Reset highlight whenever the query or the result set changes
  useEffect(() => {
    setActiveSearchIndex(-1);
  }, [debouncedSearchQuery]);

  useEffect(() => {
    if (activeSearchIndex >= flatSearchItems.length) setActiveSearchIndex(-1);
  }, [flatSearchItems.length, activeSearchIndex]);

  // Reset when the dropdown closes
  useEffect(() => {
    if (!isSearchOpen) setActiveSearchIndex(-1);
  }, [isSearchOpen]);

  // Scroll the highlighted item into view
  useEffect(() => {
    if (activeSearchIndex < 0) return;
    const item = flatSearchItems[activeSearchIndex];
    if (!item) return;
    const el = searchItemRefs.current.get(item.id);
    revealSearchResult(el);
  }, [activeSearchIndex, flatSearchItems]);

  const setSearchItemRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) searchItemRefs.current.set(id, el);
      else searchItemRefs.current.delete(id);
    },
    []
  );

  const setActiveSearchById = useCallback(
    (id: string) => {
      if (suppressSearchHoverRef.current) return;
      const idx = flatSearchItems.findIndex((it) => it.id === id);
      if (idx >= 0) setActiveSearchIndex(idx);
    },
    [flatSearchItems]
  );

  const activateSearchItem = useCallback(
    (item: typeof flatSearchItems[number]) => {
      if (item.kind === 'station') {
        playStation(item.station);
        setIsSearchOpen(false);
        setSearchQuery('');
        setLocation(getStationUrl(item.station));
      } else {
        setIsSearchOpen(false);
        setSearchQuery('');
        setLocation(item.href);
      }
    },
    [playStation, setLocation]
  );

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
      return;
    }
    // Don't navigate or activate when the dropdown isn't showing results.
    // Without this, a short window exists where the user can press Enter on
    // stale results after backspacing the query below the 2-char threshold.
    if (e.nativeEvent.isComposing || searchLoading || searchQuery.trim().length < 2 || flatSearchItems.length === 0) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      suppressSearchHoverRef.current = true;
      setActiveSearchIndex((i) => (i < 0 ? 0 : (i + 1) % flatSearchItems.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      suppressSearchHoverRef.current = true;
      setActiveSearchIndex((i) => (i <= 0 ? flatSearchItems.length - 1 : i - 1));
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      suppressSearchHoverRef.current = true;
      setActiveSearchIndex(0);
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      suppressSearchHoverRef.current = true;
      setActiveSearchIndex(flatSearchItems.length - 1);
      return;
    }
    if (e.key === 'PageDown') {
      e.preventDefault();
      suppressSearchHoverRef.current = true;
      setActiveSearchIndex((i) => Math.min((i < 0 ? 0 : i) + PAGE_STEP, flatSearchItems.length - 1));
      return;
    }
    if (e.key === 'PageUp') {
      e.preventDefault();
      suppressSearchHoverRef.current = true;
      setActiveSearchIndex((i) => Math.max((i < 0 ? 0 : i) - PAGE_STEP, 0));
      return;
    }
    if (e.key === 'Enter') {
      const target = flatSearchItems[activeSearchIndex] ?? flatSearchItems[0];
      if (target) {
        e.preventDefault();
        activateSearchItem(target);
      }
    }
  };

  const activeSearchId =
    activeSearchIndex >= 0 ? flatSearchItems[activeSearchIndex]?.id ?? null : null;

  // ---------- Country picker keyboard navigation ----------
  const countryItems = useMemo(() => {
    const items: Array<{ id: string; activate: () => void }> = [
      {
        id: 'global',
        activate: () => {
          onCountryChange?.("all", true);
          closeCountryDropdownAndRestoreFocus();
        },
      },
    ];
    for (const country of filteredCountries) {
      const code = country.code || country.name;
      items.push({
        id: `country-${code}`,
        activate: () => {
          onCountryChange?.(country.name, true);
          if (isAuthenticated) {
            setSelectedCountryObj({ name: country.name, code: country.code ?? '' });
          }
          localStorage.setItem('selectedCountry', country.name);
          localStorage.setItem('countryPreference', 'manual');
          closeCountryDropdownAndRestoreFocus();
        },
      });
    }
    return items;
  }, [filteredCountries, isAuthenticated, onCountryChange, closeCountryDropdownAndRestoreFocus]);

  const [activeCountryIndex, setActiveCountryIndex] = useState(-1);
  const countryItemRefs = useRef<Map<string, HTMLElement | null>>(new Map());
  const suppressCountryHoverRef = useRef(false);

  useEffect(() => {
    const onMove = () => { suppressCountryHoverRef.current = false; };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);

  // Reset highlight when search query changes or dropdown closes
  useEffect(() => {
    setActiveCountryIndex(-1);
  }, [countrySearchQuery]);
  useEffect(() => {
    if (!isCountryDropdownOpen) setActiveCountryIndex(-1);
  }, [isCountryDropdownOpen]);
  useEffect(() => {
    if (activeCountryIndex >= countryItems.length) setActiveCountryIndex(-1);
  }, [countryItems.length, activeCountryIndex]);

  // Scroll the highlighted country into view
  useEffect(() => {
    if (activeCountryIndex < 0) return;
    const item = countryItems[activeCountryIndex];
    if (!item) return;
    const el = countryItemRefs.current.get(item.id);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeCountryIndex, countryItems]);

  const setCountryItemRef = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      if (el) countryItemRefs.current.set(id, el);
      else countryItemRefs.current.delete(id);
    },
    []
  );

  const setActiveCountryById = useCallback(
    (id: string) => {
      if (suppressCountryHoverRef.current) return;
      const idx = countryItems.findIndex((it) => it.id === id);
      if (idx >= 0) setActiveCountryIndex(idx);
    },
    [countryItems]
  );

  const handleCountryKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (countrySearchQuery !== '') {
        setCountrySearchQuery('');
        setActiveCountryIndex(-1);
      } else {
        closeCountryDropdownAndRestoreFocus();
      }
      return;
    }
    // Trap Tab/Shift+Tab inside the dropdown so focus does not leak back to
    // the page while the picker is open. The search input is the only
    // focusable element inside the dropdown, so we just keep focus on it.
    if (e.key === 'Tab') {
      e.preventDefault();
      return;
    }
    if (countryItems.length === 0) {
      if (e.key === 'Enter') e.preventDefault();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      suppressCountryHoverRef.current = true;
      setActiveCountryIndex((i) => (i < 0 ? 0 : (i + 1) % countryItems.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      suppressCountryHoverRef.current = true;
      setActiveCountryIndex((i) => (i <= 0 ? countryItems.length - 1 : i - 1));
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      suppressCountryHoverRef.current = true;
      setActiveCountryIndex(0);
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      suppressCountryHoverRef.current = true;
      setActiveCountryIndex(countryItems.length - 1);
      return;
    }
    if (e.key === 'PageDown') {
      e.preventDefault();
      suppressCountryHoverRef.current = true;
      setActiveCountryIndex((i) => Math.min((i < 0 ? 0 : i) + PAGE_STEP, countryItems.length - 1));
      return;
    }
    if (e.key === 'PageUp') {
      e.preventDefault();
      suppressCountryHoverRef.current = true;
      setActiveCountryIndex((i) => Math.max((i < 0 ? 0 : i) - PAGE_STEP, 0));
      return;
    }
    if (e.key === 'Enter') {
      const target = countryItems[activeCountryIndex] ?? countryItems[0];
      if (target) {
        e.preventDefault();
        target.activate();
      }
    }
  };

  const activeCountryId =
    activeCountryIndex >= 0 ? countryItems[activeCountryIndex]?.id ?? null : null;
  const countryPanelStyle = countryAnchor ? (() => {
    const rect = countryAnchor.getBoundingClientRect();
    const inForm = countryAnchor.hasAttribute('data-country-picker-form');
    const width = Math.min(window.innerWidth - 32, inForm ? rect.width : 340);
    const below = window.innerHeight - rect.bottom - 24;
    const above = rect.top - 24;
    const openAbove = inForm && below < 220 && above > below;
    const height = Math.max(100, Math.min(400, openAbove ? above : below));
    return {
      width,
      maxHeight: height,
      left: Math.max(16, Math.min(window.innerWidth - width - 16, rect.right - width)),
      ...(openAbove ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
    };
  })() : undefined;
  const countryActiveClass = 'bg-[#2A2A2A]';
  let headerInsets = '';
  if (profileLayout) {
    headerInsets = 'lg:max-w-none lg:px-[30px]';
  } else if (isAuthenticated) {
    headerInsets = 'min-[1512px]:!px-[103px]';
  }

  return (
    <>
      <nav className="fixed left-0 right-0 top-[var(--app-recommendation-inset,0px)] z-40 w-full text-white md:top-0">
        <div className="flex w-full items-center justify-center bg-black">
          {/* CRITICAL: Desktop nav shows at xl(1280px) to prevent overflow on tablet */}
          <div className={`container ${headerInsets} relative flex items-center justify-between max-sm:!px-5 xl:justify-start xl:gap-4 min-[1400px]:gap-5 h-[70px] md:h-[80px] lg:h-[90px] xl:h-[105px]`}>
            
            <div className="flex shrink-0 items-center gap-[9px] xl:gap-0">
              {/* Mobile Menu Toggle - hidden on desktop (xl+) */}
              <button
                ref={mobileMenuTriggerRef}
                onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
                className="-ms-3 flex size-12 items-center justify-center rounded-md text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199] xl:hidden"
                aria-label={t('nav_menu', 'Menu')}
                aria-expanded={isMobileMenuOpen}
                aria-controls="mobile-navigation"
                aria-haspopup="dialog"
                data-testid="button-mobile-menu"
              >
                {isMobileMenuOpen ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                ) : (
                  <img src="/icons/header/menu.svg" width="24" height="24" alt="" />
                )}
              </button>

              <HeaderBrand href={getLocalizedUrl("/")} variant={profileLayout ? 'profile' : 'public'} />
            </div>

            <div className="ms-auto hidden min-w-0 items-center gap-4 xl:flex min-[1400px]:gap-[30px] [&>.nav-item]:min-w-0 [&>.nav-item]:truncate [&>.nav-item]:px-0 [&>.nav-item]:text-sm min-[1400px]:[&>.nav-item]:text-[15px]">
              <Link href={getLocalizedUrl("/genres")} title={t('nav_genres', 'Genres')} className="nav-item" aria-current={genresActive ? 'page' : undefined}>{t('nav_genres', 'Genres')}</Link>
              <button type="button" className="nav-item" aria-haspopup="dialog" aria-expanded={stationRequestOpen}
                onClick={event => openStationRequest(event.currentTarget)}>
                {t('modal_request_station_title', currentLanguage === 'tr' ? 'İstasyon Talep Et' : 'Request a Station')}
              </button>
              <button type="button" className="nav-item" aria-haspopup="dialog" aria-expanded={Boolean(addStationTrigger)} onClick={event => setAddStationTrigger(event.currentTarget)}>
                {t('nav_add_your_station', currentLanguage === 'tr' ? 'Radyonu Ekle' : 'Add Your Radio')}
              </button>
              {isAuthenticated && (
                <Link href={getLocalizedUrl('/profile/favorites')} className="nav-item" aria-current={currentPath === '/profile/favorites' ? 'page' : undefined}>
                  {profileNavLabel('nav_your_favorites', 'favorites')}
                </Link>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-3 min-[1400px]:gap-[15px]">
              {messagesNavigation && isAuthenticated && (
                <button type="button" className="hidden size-[38px] shrink-0 items-center justify-center rounded-md bg-[#202020] text-white hover:bg-[#303030] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ff4199] lg:inline-flex"
                  aria-expanded={messagesNavigation.expanded} aria-controls="profile-sidebar"
                  aria-label={messagesNavigationLabel} title={messagesNavigationLabel} onClick={messagesNavigation.toggle}>
                  {messagesNavigation.expanded ? <PanelLeftClose size={20} aria-hidden="true" /> : <PanelLeftOpen size={20} aria-hidden="true" />}
                </button>
              )}
              {/* Mobile and tablet account controls */}
              {!authLoading && isAuthenticated && (
                <div className="flex h-[45px] items-center gap-[17px] xl:hidden">
                  {notificationUserId && <MessagePreviewTrigger count={unreadMessages} label={messageLabel} open={Boolean(messageTrigger)}
                    onClick={toggleMessagePreview} />}
                  {/* 2. Notification Icon - Layout: 24x24, Icon: 24x24, Dot: 8x8 */}
                  <button
                    ref={notificationButtonRef}
                    onClick={toggleNotificationDropdown}
                    className="relative flex items-center justify-center flex-shrink-0 before:absolute before:-inset-2"
                    style={{ width: '24px', height: '24px' }}
                    aria-label={t('notifications_title', currentLanguage === 'tr' ? 'Bildirimler' : 'Notifications')}
                    data-notification-trigger
                    aria-haspopup="dialog"
                    aria-expanded={isNotificationDropdownOpen}
                    data-testid="button-notifications-mobile"
                  >
                    <img src="/icons/header/notification.svg" width={24} height={24} alt="" />
                    {unreadCount > 0 && (
                      <span aria-hidden="true" data-testid="notification-unread-indicator" className="absolute bg-[#FF4199]" style={{ width: '8px', height: '8px', borderRadius: '30px', top: '1px', right: '0px' }} />
                    )}
                  </button>
                  
                  {/* 3. Country Selector - Layout: 34x34, border-radius: 4px, bg: #2F2F2F, border: 1px #2F2F2F */}
                  <button 
                    ref={countryButtonMobileRef}
                    onClick={toggleCountryDropdown}
                    className="flex items-center justify-center flex-shrink-0"
                    style={{ width: '34px', height: '34px', minWidth: '34px', minHeight: '34px', borderRadius: '4px', backgroundColor: '#0E0E0E', padding: '0px' }}
                    aria-label={t('general_select_country', 'Select country')}
                    aria-haspopup="listbox"
                    aria-expanded={isCountryDropdownOpen}
                    data-country-button
                    title={selectedCountryDisplayName}
                  >
                    {(selectedCountry === "all" || selectedCountry === "Global") ? (
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="fill-[#FF4199]" style={{ width: '24px', height: '24px' }}>
                        <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM6.262 6.072a8.25 8.25 0 1010.562-.766 4.5 4.5 0 01-1.318 1.357L14.25 7.5l.165.33a.809.809 0 01-1.086 1.085l-.604-.302a1.125 1.125 0 00-1.298.21l-.132.131c-.439.44-.439 1.152 0 1.591l.296.296c.256.257.622.374.98.314l1.17-.195c.323-.054.654.036.905.245l1.33 1.108c.32.267.46.694.358 1.1a8.7 8.7 0 01-2.288 4.04l-.723.724a1.125 1.125 0 01-1.298.21l-.153-.076a1.125 1.125 0 01-.622-1.006v-1.089c0-.298-.119-.585-.33-.796l-1.347-1.347a1.125 1.125 0 01-.21-1.298L9.75 12l-1.64-1.64a6 6 0 01-1.676-3.257l-.172-1.03Z" clipRule="evenodd" />
                      </svg>
                    ) : selectedCountryCode ? (
                      <img
                        src={countryFlagUrl(selectedCountryCode)}
                        alt={selectedCountryDisplayName}
                        width={24}
                        height={24}
                        loading="lazy"
                        decoding="async"
                        style={{ width: '24px', height: '24px' }}
                        className="object-cover rounded-full"
                      />
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-gray-600 animate-pulse" />
                    )}
                  </button>
                  
                  {/* 3. User Avatar with Dropdown Menu - Layout: 45x45, border-radius: 50px */}
                  <div className="relative flex-shrink-0" ref={mobileProfileButtonRef}>
                    <button 
                      ref={mobileProfileTriggerButtonRef}
                      onClick={toggleMobileProfileMenu}
                      className="flex items-center justify-center overflow-hidden"
                      style={{ width: '45px', height: '45px', borderRadius: '50px' }}
                      aria-label="Profile menu"
                      aria-haspopup="menu"
                      aria-expanded={isMobileProfileMenuOpen}
                      data-testid="button-mobile-profile"
                    >
                      <PublicProfileAvatar profile={user ?? {}} name={getUserDisplayName(user)} className="size-[45px]" size={45} />
                    </button>
                  </div>
                </div>
              )}
              
              {/* Guest controls in the compact header */}
              {!authLoading && !isAuthenticated && (
                <>
                  {/* Country Selector - Layout: 34x34, border-radius: 4px, bg: #2F2F2F, border: 1px #2F2F2F */}
                  <button 
                    ref={countryButtonMobileRef}
                    onClick={toggleCountryDropdown}
                    className="xl:hidden flex items-center justify-center flex-shrink-0"
                    style={{ width: '34px', height: '34px', minWidth: '34px', minHeight: '34px', borderRadius: '4px', backgroundColor: '#0E0E0E', padding: '0px' }}
                    aria-label={t('general_select_country', 'Select country')}
                    aria-haspopup="listbox"
                    aria-expanded={isCountryDropdownOpen}
                    data-country-button
                    title={selectedCountryDisplayName}
                  >
                    {(selectedCountry === "all" || selectedCountry === "Global") ? (
                      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="fill-[#FF4199]" style={{ width: '24px', height: '24px' }}>
                        <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM6.262 6.072a8.25 8.25 0 1010.562-.766 4.5 4.5 0 01-1.318 1.357L14.25 7.5l.165.33a.809.809 0 01-1.086 1.085l-.604-.302a1.125 1.125 0 00-1.298.21l-.132.131c-.439.44-.439 1.152 0 1.591l.296.296c.256.257.622.374.98.314l1.17-.195c.323-.054.654.036.905.245l1.33 1.108c.32.267.46.694.358 1.1a8.7 8.7 0 01-2.288 4.04l-.723.724a1.125 1.125 0 01-1.298.21l-.153-.076a1.125 1.125 0 01-.622-1.006v-1.089c0-.298-.119-.585-.30-.796l-1.347-1.347a1.125 1.125 0 01-.21-1.298L9.75 12l-1.64-1.64a6 6 0 01-1.676-3.257l-.172-1.03Z" clipRule="evenodd" />
                      </svg>
                    ) : selectedCountryCode ? (
                      <img
                        src={countryFlagUrl(selectedCountryCode)}
                        alt={selectedCountryDisplayName}
                        width={24}
                        height={24}
                        loading="lazy"
                        decoding="async"
                        style={{ width: '24px', height: '24px' }}
                        className="object-cover rounded-full"
                      />
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-gray-600 animate-pulse" />
                    )}
                  </button>
                  <Link href={withAuthReturnTo(getLocalizedUrl('/login'), loginReturnTo)}
                    className="ms-1 inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md px-2 text-sm font-medium text-white hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF4199] xl:hidden"
                    aria-label={t('nav_login', 'Log in')} data-testid="compact-header-login">
                    <User aria-hidden="true" size={20} />
                    <span className="hidden sm:inline">{t('nav_login', 'Log in')}</span>
                  </Link>
                  <Link href={withAuthReturnTo(getLocalizedUrl('/signup'), loginReturnTo)}
                    className="hidden min-h-11 items-center whitespace-nowrap rounded-full bg-[#D82C80] px-4 text-sm font-medium text-white hover:bg-[#C32470] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white md:inline-flex xl:hidden"
                    data-testid="compact-header-signup">
                    {t('nav_signup', 'Sign Up')}
                  </Link>
                  </>
              )}
              
              {/* Desktop only (xl+) */}
              {authLoading ? (
                <div className="hidden xl:flex items-center gap-[15px]">
                  <div className="nav-skeleton nav-skeleton-button loading-placeholder"></div>
                  <div className="nav-skeleton nav-skeleton-button loading-placeholder"></div>
                </div>
              ) : isAuthenticated ? (
                <>
                  {/* Account notifications precede the country selector. */}
                  <button
                    ref={notificationButtonDesktopRef}
                    onClick={toggleNotificationDropdown}
                    className="hidden xl:flex relative items-center justify-center"
                    style={{ width: '24px', height: '24px' }}
                    aria-label={t('notifications_title', currentLanguage === 'tr' ? 'Bildirimler' : 'Notifications')}
                    data-notification-trigger
                    aria-haspopup="dialog"
                    aria-expanded={isNotificationDropdownOpen}
                    data-testid="button-notifications-desktop"
                  >
                    <img src="/icons/header/notification.svg" width={24} height={24} alt="" />
                    {unreadCount > 0 && (
                      <span aria-hidden="true" data-testid="notification-unread-indicator" className="absolute bg-[#FF4199]" style={{ width: '8px', height: '8px', borderRadius: '30px', top: '1px', right: '0px' }} />
                    )}
                  </button>

                  {/* 3. Country Selector - desktop only (xl+) - Figma: 147x38px, border-radius 5px */}
                  <div className="hidden xl:block relative dropdown-container" ref={countryDropdownRef}>
                    <button 
                      ref={countryButtonDesktopRef}
                      onClick={toggleCountryDropdown}
                      className="country-selector flex items-center text-white bg-[#1D1D1D] hover:bg-[#2A2A2A] transition-colors overflow-hidden whitespace-nowrap"
                      style={{ width: '147px', height: '38px', borderRadius: '5px' }}
                      aria-label={`${selectedCountryDisplayName}: ${t('general_select_country', 'Select country')}`}
                      aria-haspopup="listbox"
                      aria-expanded={isCountryDropdownOpen}
                      title={selectedCountryDisplayName}
                    >
                      {/* Flag - Figma: 24x24px, left 9px - Uses selectedCountryCode directly (no API wait) */}
                      <div className="flex-shrink-0 flex items-center justify-center" style={{ width: '24px', height: '24px', marginLeft: '9px' }}>
                        {(selectedCountry === "all" || selectedCountry === "Global") ? (
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" style={{ width: '24px', height: '24px' }} className="fill-[#FF4199]">
                            <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM6.262 6.072a8.25 8.25 0 1010.562-.766 4.5 4.5 0 01-1.318 1.357L14.25 7.5l.165.33a.809.809 0 01-1.086 1.085l-.604-.302a1.125 1.125 0 00-1.298.21l-.132.131c-.439.44-.439 1.152 0 1.591l.296.296c.256.257.622.374.98.314l1.17-.195c.323-.054.654.036.905.245l1.33 1.108c.32.267.46.694.358 1.1a8.7 8.7 0 01-2.288 4.04l-.723.724a1.125 1.125 0 01-1.298.21l-.153-.076a1.125 1.125 0 01-.622-1.006v-1.089c0-.298-.119-.585-.33-.796l-1.347-1.347a1.125 1.125 0 01-.21-1.298L9.75 12l-1.64-1.64a6 6 0 01-1.676-3.257l-.172-1.03Z" clipRule="evenodd" />
                          </svg>
                        ) : selectedCountryCode ? (
                          <img
                            src={countryFlagUrl(selectedCountryCode)}
                            alt={selectedCountryDisplayName}
                            width={24}
                            height={24}
                            loading="lazy"
                            decoding="async"
                            style={{ width: '24px', height: '24px' }}
                            className="object-cover rounded-full"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-gray-600 animate-pulse" />
                        )}
                      </div>
                      {/* Country text - Figma: Ubuntu Bold 15px, line-height 100%, left aligned */}
                      <span className="font-ubuntu font-bold text-white truncate flex-1 text-left" style={{ fontSize: '15px', lineHeight: '100%', marginLeft: '9px' }}>
                        {selectedCountryDisplayName}
                      </span>
                      <img src="/icons/country-disclosure.svg" alt="" width={20} height={20}
                        className={`me-[10px] shrink-0 transition-transform motion-reduce:transition-none ${isCountryDropdownOpen ? 'rotate-90' : '-rotate-90'}`} />
                    </button>
                  </div>
                  
                  {/* 3. Search Button - desktop only (xl+) - Figma: 38x38px, #1D1D1D, rounded-[5px] */}
                  <button
                    onClick={openSearch}
                    className="hidden size-[38px] items-center justify-center rounded-[5px] bg-[#1D1D1D] transition-colors hover:bg-[#2A2A2A] xl:flex"
                    aria-label={`${t('general_search', 'Search')}: ${isMac ? '⌘K' : 'Ctrl K'}`}
                    aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
                    title={isMac ? '⌘K' : 'Ctrl+K'}
                  >
                    <img src="/icons/search-normal.svg" width="20" height="20" alt="" />
                  </button>

                  {/* 4. Vertical Divider */}
                  <div className="hidden xl:block w-[2px] h-[33px] bg-[#222222] rounded-sm" />

                  {notificationUserId && <MessagePreviewTrigger desktop count={unreadMessages} label={messageLabel} open={Boolean(messageTrigger)}
                    onClick={toggleMessagePreview} />}

                  {/* 5. User Section - Username + Avatar - Desktop only (xl+) */}
                  <Link 
                    href={getLocalizedUrl("/profile/favorites")}
                    className="hidden xl:flex min-w-0 items-center gap-4 hover:opacity-80 transition-opacity cursor-pointer"
                    data-testid="link-desktop-profile"
                    aria-label={getUserDisplayName(user)}
                    title={getUserDisplayName(user)}
                  >
                    {/* Figma followers: 25×5 px accent below the left edge of the name. */}
                    {user && (
                      <span className="relative flex h-[45px] min-w-0 items-center font-ubuntu text-[15px] font-bold text-white">
                        <span className="max-w-[180px] truncate">{getUserDisplayName(user)}</span>
                        <span aria-hidden="true" className="absolute bottom-0 left-0 h-[5px] w-[25px] bg-[#FF4199]" />
                      </span>
                    )}
                    <PublicProfileAvatar profile={user ?? {}} name={getUserDisplayName(user)} className="size-[45px]" size={45} />
                  </Link>
                </>
              ) : (
                <>
                  {/* NOT Authenticated: Country Selector + Search + Divider + Login + Sign Up */}
                  {/* Country Selector - desktop only (xl+) - Figma: 147x38px, border-radius 5px */}
                  <div className="hidden xl:block relative dropdown-container" ref={countryDropdownRef}>
                    <button 
                      ref={countryButtonRef}
                      onClick={toggleCountryDropdown}
                      className="country-selector flex items-center text-white bg-[#1D1D1D] hover:bg-[#2A2A2A] transition-colors overflow-hidden"
                      style={{ width: '147px', height: '38px', borderRadius: '5px' }}
                      aria-label={`${selectedCountryDisplayName}: ${t('general_select_country', 'Select country')}`}
                      aria-haspopup="listbox"
                      aria-expanded={isCountryDropdownOpen}
                      title={selectedCountryDisplayName}
                    >
                      {/* Flag - Figma: 24x24px, left 9px - Uses selectedCountryCode directly (no API wait) */}
                      <div className="flex-shrink-0 flex items-center justify-center" style={{ width: '24px', height: '24px', marginLeft: '9px' }}>
                        {(selectedCountry === "all" || selectedCountry === "Global") ? (
                          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" style={{ width: '24px', height: '24px' }} className="fill-[#FF4199]">
                            <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM6.262 6.072a8.25 8.25 0 1010.562-.766 4.5 4.5 0 01-1.318 1.357L14.25 7.5l.165.33a.809.809 0 01-1.086 1.085l-.604-.302a1.125 1.125 0 00-1.298.21l-.132.131c-.439.44-.439 1.152 0 1.591l.296.296c.256.257.622.374.98.314l1.17-.195c.323-.054.654.036.905.245l1.33 1.108c.32.267.46.694.358 1.1a8.7 8.7 0 01-2.288 4.04l-.723.724a1.125 1.125 0 01-1.298.21l-.153-.076a1.125 1.125 0 01-.622-1.006v-1.089c0-.298-.119-.585-.33-.796l-1.347-1.347a1.125 1.125 0 01-.21-1.298L9.75 12l-1.64-1.64a6 6 0 01-1.676-3.257l-.172-1.03Z" clipRule="evenodd" />
                          </svg>
                        ) : selectedCountryCode ? (
                          <img
                            src={countryFlagUrl(selectedCountryCode)}
                            alt={selectedCountryDisplayName}
                            width={24}
                            height={24}
                            loading="lazy"
                            decoding="async"
                            style={{ width: '24px', height: '24px' }}
                            className="object-cover rounded-full"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-gray-600 animate-pulse" />
                        )}
                      </div>
                      {/* Country text - Figma: Ubuntu Bold 15px, line-height 100%, left aligned */}
                      <span className="font-ubuntu font-bold text-white truncate flex-1 text-left" style={{ fontSize: '15px', lineHeight: '100%', marginLeft: '9px' }}>
                        {selectedCountryDisplayName}
                      </span>
                      <img src="/icons/country-disclosure.svg" alt="" width={20} height={20}
                        className={`me-[10px] shrink-0 transition-transform motion-reduce:transition-none ${isCountryDropdownOpen ? 'rotate-90' : '-rotate-90'}`} />
                    </button>
                  </div>
                  
                  {/* Search Button - desktop only (xl+) - Figma: 38x38px */}
                  <button
                    onClick={openSearch}
                    className="hidden size-[38px] items-center justify-center rounded-[5px] bg-[#1D1D1D] transition-colors hover:bg-[#2A2A2A] xl:flex"
                    aria-label={`${t('general_search', 'Search')}: ${isMac ? '⌘K' : 'Ctrl K'}`}
                    aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
                    title={isMac ? '⌘K' : 'Ctrl+K'}
                  >
                    <img src="/icons/search-normal.svg" width="20" height="20" alt="" />
                  </button>
                  
                  {/* Vertical Divider - desktop only (xl+) */}
                  <div className="hidden xl:block w-[2px] h-[33px] bg-[#222222] rounded-sm" />
                  
                  <div className="hidden items-center gap-5 xl:flex">
                    <Link
                      href={withAuthReturnTo(getLocalizedUrl('/login'), loginReturnTo)}
                      className="inline-flex min-h-[45px] items-center whitespace-nowrap text-[15px] font-medium text-white transition-colors hover:text-[#FF4199]"
                    >
                      {t('nav_login', 'Log in')}
                    </Link>
                    <Link
                      href={getLocalizedUrl('/signup')}
                      className="inline-flex min-h-[45px] min-w-[97px] items-center justify-center whitespace-nowrap rounded-full bg-[#D82C80] px-4 text-[15px] font-medium text-white transition-colors hover:bg-[#C32470]"
                    >
                      {t('nav_signup', 'Sign Up')}
                    </Link>
                  </div>
                </>
              )}

            </div>
          </div>
        </div>
      </nav>
      {addStationTrigger && <Suspense fallback={null}><AddYourStationModal isOpen returnFocusTo={addStationTrigger} onClose={() => setAddStationTrigger(null)} /></Suspense>}
      {stationRequestOpen && <Suspense fallback={null}><RequestStationModal returnFocusTo={stationRequestTrigger.current} onClose={() => setStationRequestOpen(false)} /></Suspense>}
      {messageTrigger && notificationUserId && createPortal(
        <MessagePreviewPanel key={notificationUserId} owner={notificationUserId} trigger={messageTrigger} onClose={closeMessagePreview} />,
        document.body,
      )}

      {isMobileMenuOpen && (
        <Suspense fallback={null}>
          <MobileNavigation open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}
            triggerRef={mobileMenuTriggerRef} isAuthenticated={isAuthenticated} authLoading={authLoading}
            onSearch={showSearch ? () => {
              setIsMobileMenuOpen(false);
              requestAnimationFrame(() => openSearch(undefined, mobileMenuTriggerRef.current));
            } : undefined}
            onAddStation={() => { setIsMobileMenuOpen(false); setAddStationTrigger(mobileMenuTriggerRef.current); }}
            onRequestStation={() => { setIsMobileMenuOpen(false); openStationRequest(mobileMenuTriggerRef.current); }} />
        </Suspense>
      )}

      {/* One interaction-gated surface for header buttons and Ctrl/Cmd+K. */}
      {isSearchOpen && showSearch && !isMobileMenuOpen && (
        <Suspense fallback={null}>
          <QuickSearchDialog title={quickSearchCopy.title} hint={quickSearchCopy.hint}
            onClose={closeSearch} inputRef={searchInputRef}
            returnFocusRef={searchReturnFocusRef}>
              <div className="home-search-input-row">
                <input
                  ref={searchInputRef}
                  data-testid="input-quick-search"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={quickSearchCopy.title}
                  placeholder={t('search_placeholder', 'Search stations, genres, countries…')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.stopPropagation()}
                  onKeyDown={handleSearchKeyDown}
                  role="combobox"
                  aria-expanded={searchQuery.trim().length >= 2 && !searchLoading && hasAnyResults}
                  aria-controls="header-search-results"
                  aria-activedescendant={!searchLoading ? activeSearchId ?? undefined : undefined}
                  aria-autocomplete="list"
                  className="home-search-input"
                />
                <img className="home-search-icon" src="/icons/home-search/search-normal.svg" width="24" height="24" alt="" />
                <button type="button" onClick={closeSearch} aria-label={quickSearchCopy.close} className="home-search-close">
                  <img src="/icons/home-search/close-circle.svg" width="24" height="24" alt="" />
                </button>
                <img className="home-search-divider" src="/icons/home-search/divider.svg" alt="" />
              </div>

              {/* Search Results */}
              {searchQuery.trim().length >= 2 && (
                <>
                  <p className="home-search-count" aria-live="polite" aria-atomic="true">
                    {searchLoading ? t('general_searching', 'Searching...') : [
                      `${visibleStations.length} ${visibleStations.length === 1 ? t('station_found', 'station found') : t('stations_found', 'stations found')}`,
                      ...(matchingGenres.length ? [`${matchingGenres.length} ${t('search_section_genres', 'Genres')}`] : []),
                      ...(matchingCountries.length ? [`${matchingCountries.length} ${t('search_section_countries', 'Countries')}`] : []),
                    ].join(' · ')}
                  </p>
                <ScrollArea
                  type="auto"
                  className="home-search-results quick-search-results"
                  id="header-search-results"
                  role="listbox"
                  aria-label={quickSearchCopy.title}
                  aria-busy={searchLoading}
                >
                  {searchLoading ? (
                    <div className="flex items-center justify-center py-10" role="status">
                      <div className="animate-spin rounded-full h-6 w-6 border-2 border-gray-300 border-t-transparent"></div>
                      <span className="ml-2 text-gray-300">{t('general_searching', 'Searching...')}</span>
                    </div>
                  ) : hasAnyResults ? (
                    <div className="space-y-2">
                      {matchingGenres.length > 0 && (
                        <div className="min-w-0">
                          <div className="quick-search-section-label">
                            <Music size={14} className="text-[#FF4199]" />
                            <span>{t('search_section_genres', 'Genres')}</span>
                          </div>
                          {matchingGenres.map((g) => {
                            const id = `genre-${g.slug}`;
                            const isActive = activeSearchId === id;
                            return (
                            <Link
                              key={id}
                              href={getLocalizedUrl(`/genres/${encodeURIComponent(g.slug)}`)}
                              ref={setSearchItemRef(id)}
                              id={id}
                              role="option"
                              aria-selected={isActive}
                              onMouseEnter={() => setActiveSearchById(id)}
                              onClick={() => {
                                setIsSearchOpen(false);
                                setSearchQuery("");
                              }}
                              className="home-search-option"
                              data-testid={`header-search-genre-${g.slug}`}
                            >
                              <div className="size-[38px] rounded-[6px] bg-white/10 flex items-center justify-center flex-shrink-0">
                                <Music size={16} className="text-[#FF4199]" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="home-search-station-name capitalize">
                                  {g.name}
                                </div>
                                {typeof g.stationCount === 'number' && (
                                  <div className="text-xs text-white/80">
                                    {g.stationCount.toLocaleString()} {t('stations', 'stations')}
                                  </div>
                                )}
                              </div>
                            </Link>
                            );
                          })}
                        </div>
                      )}

                      {matchingCountries.length > 0 && (
                        <div className="min-w-0">
                          <div className="quick-search-section-label">
                            <Globe size={14} className="text-[#FF4199]" />
                            <span>{t('search_section_countries', 'Countries')}</span>
                          </div>
                          {matchingCountries.map((c) => {
                            const id = `country-${c.canonical}`;
                            const isActive = activeSearchId === id;
                            return (
                            <Link
                              key={id}
                              href={`${langPrefix}/${getLocalizedRegionsSegment()}/${c.regionSlug}/${countrySlug(c.canonical)}`}
                              ref={setSearchItemRef(id)}
                              id={id}
                              role="option"
                              aria-selected={isActive}
                              onMouseEnter={() => setActiveSearchById(id)}
                              onClick={() => {
                                setIsSearchOpen(false);
                                setSearchQuery("");
                              }}
                              className="home-search-option"
                              data-testid={`header-search-country-${countrySlug(c.canonical)}`}
                            >
                              <div className="size-[38px] rounded-[6px] bg-white/10 flex items-center justify-center flex-shrink-0">
                                <Globe size={16} className="text-[#FF4199]" />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="home-search-station-name">
                                  {c.displayName}
                                </div>
                                {typeof c.stationCount === 'number' && (
                                  <div className="text-xs text-white/80">
                                    {c.stationCount.toLocaleString()} {t('stations', 'stations')}
                                  </div>
                                )}
                              </div>
                            </Link>
                            );
                          })}
                        </div>
                      )}

                      {filteredStations.length > 0 && (
                        <div className="min-w-0">
                          {(matchingGenres.length > 0 || matchingCountries.length > 0) && (
                            <div className="quick-search-section-label">
                              <span>{t('search_section_stations', 'Stations')}</span>
                            </div>
                          )}
                      {visibleStations.map((station: any, index: number) => {
                        const slug = station.slug || station._id || index;
                        const id = `station-${slug}-${index}`;
                        const isActive = activeSearchId === id;
                        return (
                        <div
                          key={station._id || index}
                          ref={setSearchItemRef(id)}
                          id={id}
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveSearchById(id)}
                          className="home-search-option"
                          onClick={() => {
                            playStation(station);
                            setIsSearchOpen(false);
                            setSearchQuery("");
                            // Use localized URL for station
                            const stationUrl = getStationUrl(station);
                            setLocation(stationUrl);
                          }}
                        >
                          <div className="relative size-[38px] flex-shrink-0">
                            <StationLogo station={station} size="md" sizes="38px" className="w-[38px] h-[38px] rounded-[6px]" />
                            {station.countryCode && (
                              <img loading="lazy" src={`https://flagcdn.com/w80/${station.countryCode.toLowerCase()}.webp`}
                                width="16" height="16" alt="" className="absolute -bottom-1 -right-1 size-4 rounded-full border border-white/30" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="home-search-station-name">
                              {station.name}
                            </div>
                            <div className="text-xs text-white/80 truncate">
                              {getLocalizedCountryDisplayName(station.country || '', currentLanguage)}
                            </div>
                          </div>
                          
                          {/* Station Votes */}
                          {station.votes !== undefined && (
                            <div className="flex items-center gap-1 text-xs text-white/70 flex-shrink-0 ms-2">
                              <ThumbsUp className="size-3" aria-hidden="true" />
                              <span>{formatSearchVoteCount(station.votes || 0)}</span>
                            </div>
                          )}
                        </div>
                        );
                      })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-center py-10 text-gray-400" role="status">
                      {searchError || genreSearchError || countrySearchError
                        ? t('general_error_loading', 'Could not load results. Please try again.')
                        : t('search_no_results', 'No stations, genres or countries match your search.')}
                    </div>
                  )}
                </ScrollArea>
                </>
              )}

              {searchQuery.trim().length < 2 && (
                <div className="quick-search-empty">
                  <p>{t('search_min_chars_hint', 'Type at least 2 characters to start searching.')}</p>
                </div>
              )}

          </QuickSearchDialog>
        </Suspense>
      )}

      {/* Country Dropdown - Portal rendered for authenticated users (mobile + desktop) */}
      {isCountryDropdownOpen && isAuthenticated && (() => {
        return createPortal(
        <div 
          data-country-dropdown
          className="fixed z-50 overflow-hidden rounded-[5px] bg-black shadow-2xl"
          style={countryPanelStyle}
          data-testid="country-dropdown-authenticated"
        >
          <div className="flex max-h-[inherit] flex-col overflow-hidden p-[15px] text-sm">
            <div className="relative mb-3 shrink-0">
              <img src="/icons/country-picker-search.svg" alt="" width={18} height={18}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={countrySearchQuery}
                onChange={(e) => setCountrySearchQuery(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={handleCountryKeyDown}
                role="combobox"
                aria-label={t('general_search_countries', 'Search countries')}
                aria-expanded={true}
                aria-controls="header-country-list-auth"
                aria-activedescendant={activeCountryId ? `header-country-auth-${activeCountryId}` : undefined}
                aria-autocomplete="list"
                className="h-[38px] w-full rounded-[5px] border-2 border-[#5c5c5c] bg-[#1b1b1b] ps-10 pe-3 text-sm text-white placeholder:text-white/70 transition-colors focus:border-[#8f8f95] focus:outline-none focus:ring-0"
                placeholder={t('general_search_countries', 'Search countries...')}
                autoFocus
              />
            </div>
            <div
              id="header-country-list-auth"
              role="listbox"
              className="min-h-0 overflow-y-auto overscroll-contain"
                 style={{ 
                   scrollbarWidth: 'none', 
                   msOverflowStyle: 'none',
                   WebkitOverflowScrolling: 'touch'
                 }}>
              <div 
                ref={setCountryItemRef('global')}
                id="header-country-auth-global"
                role="option"
                aria-selected={activeCountryId === 'global'}
                onMouseEnter={() => setActiveCountryById('global')}
                className={`relative flex cursor-pointer select-none items-center min-h-[38px] gap-3 rounded-[5px] px-2 py-1 hover:bg-[#2A2A2A] ${activeCountryId === 'global' ? countryActiveClass : ''}`}
                onClick={() => {
                  onCountryChange?.("all", true);
                  closeCountryDropdownAndRestoreFocus();
                }}
              >
                <span className="grid w-7 shrink-0 place-items-center">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6 fill-[#FF4199]">
                    <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM6.262 6.072a8.25 8.25 0 1010.562-.766 4.5 4.5 0 01-1.318 1.357L14.25 7.5l.165.33a.809.809 0 01-1.086 1.085l-.604-.302a1.125 1.125 0 00-1.298.21l-.132.131c-.439.44-.439 1.152 0 1.591l.296.296c.256.257.622.374.98.314l1.17-.195c.323-.054.654.036.905.245l1.33 1.108c.32.267.46.694.358 1.1a8.7 8.7 0 01-2.288 4.04l-.723.724a1.125 1.125 0 01-1.298.21l-.153-.076a1.125 1.125 0 01-.622-1.006v-1.089c0-.298-.119-.585-.33-.796l-1.347-1.347a1.125 1.125 0 01-.21-1.298L9.75 12l-1.64-1.64a6 6 0 01-1.676-3.257l-.172-1.03Z" clipRule="evenodd" />
                  </svg>
                </span>
                <span className="block truncate text-white">{t('nav_global', 'Global')}</span>
              </div>
              {filteredCountries.map((country, index: number) => {
                // Unique per row even when ISO-code fallbacks collide.
                const itemId = `country-${index}-${country.code || country.name}`;
                const isActive = activeCountryId === itemId;
                return (
                <div 
                  key={`mobile-portal-${index}-${country.name}`}
                  ref={setCountryItemRef(itemId)}
                  id={`header-country-auth-${itemId}`}
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveCountryById(itemId)}
                  className={`relative flex cursor-pointer select-none items-center min-h-[38px] gap-3 rounded-[5px] px-2 py-1 hover:bg-[#2A2A2A] ${isActive ? countryActiveClass : ''}`}
                  onClick={() => {
                    onCountryChange?.(country.name, true);
                    setSelectedCountryObj({ name: country.name, code: country.code ?? '' });
                    localStorage.setItem('selectedCountry', country.name);
                    localStorage.setItem('countryPreference', 'manual'); // Persist manual selection
                    closeCountryDropdownAndRestoreFocus();
                    // NOTE: No URL navigation - country is just a content filter, not a URL change
                    // User's language preference (URL slug) stays unchanged
                  }}
                  title={country.displayName}
                >
                  <span className="grid w-7 shrink-0 place-items-center">
                    {country.code ? (
                      <img
                        src={countryFlagUrl(country.code)}
                        alt=""
                        width={28}
                        height={20}
                        loading="lazy"
                        decoding="async"
                        className="w-7 h-5 object-cover rounded-[4px]"
                        onError={(e) => {
                          const img = e.target as HTMLImageElement;
                          img.style.display = 'none';
                        }}
                      />
                    ) : (
                      <span className="text-xs font-bold text-white bg-gray-600 px-1.5 py-0.5 rounded shadow-sm">
                        {country.displayName.split(' ').map(word => word.charAt(0)).join('').substring(0, 2).toUpperCase()}
                      </span>
                    )}
                  </span>
                  <span className="flex-1 min-w-0 break-words text-white">{country.displayName}</span>
                  {typeof country.stationCount === 'number' && <span className="shrink-0 text-xs tabular-nums text-[#bcbcc0]">
                    {country.stationCount.toLocaleString(currentLanguage)}
                  </span>}
                </div>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      );
      })()}

      {/* Country Dropdown - Portal rendered for unauthenticated users */}
      {isCountryDropdownOpen && !isAuthenticated && (() => {
        return createPortal(
        <div 
          data-country-dropdown
          className="fixed z-50 overflow-hidden rounded-[5px] bg-black shadow-2xl"
          style={countryPanelStyle}
          data-testid="country-dropdown-unauthenticated"
        >
          <div className="flex max-h-[inherit] flex-col overflow-hidden p-[15px] text-sm">
            <div className="relative mb-3 shrink-0">
              <img src="/icons/country-picker-search.svg" alt="" width={18} height={18}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={countrySearchQuery}
                onChange={(e) => setCountrySearchQuery(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onKeyDown={handleCountryKeyDown}
                role="combobox"
                aria-label={t('general_search_countries', 'Search countries')}
                aria-expanded={true}
                aria-controls="header-country-list-unauth"
                aria-activedescendant={activeCountryId ? `header-country-unauth-${activeCountryId}` : undefined}
                aria-autocomplete="list"
                className="h-[38px] w-full rounded-[5px] border-2 border-[#5c5c5c] bg-[#1b1b1b] ps-10 pe-3 text-sm text-white placeholder:text-white/70 transition-colors focus:border-[#8f8f95] focus:outline-none focus:ring-0"
                placeholder={t('general_search_countries', 'Search countries...')}
                autoFocus
              />
            </div>
            <div
              id="header-country-list-unauth"
              role="listbox"
              className="min-h-0 overflow-y-auto overscroll-contain"
                 style={{ 
                   scrollbarWidth: 'none', 
                   msOverflowStyle: 'none',
                   WebkitOverflowScrolling: 'touch'
                 }}>
              <div 
                ref={setCountryItemRef('global')}
                id="header-country-unauth-global"
                role="option"
                aria-selected={activeCountryId === 'global'}
                onMouseEnter={() => setActiveCountryById('global')}
                className={`relative flex cursor-pointer select-none items-center min-h-[38px] gap-3 rounded-[5px] px-2 py-1 hover:bg-[#2A2A2A] ${activeCountryId === 'global' ? countryActiveClass : ''}`}
                onClick={() => {
                  onCountryChange?.("all", true);
                  closeCountryDropdownAndRestoreFocus();
                }}
              >
                <span className="grid w-7 shrink-0 place-items-center">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6 fill-[#FF4199]">
                    <path fillRule="evenodd" d="M12 2.25c-5.385 0-9.75 4.365-9.75 9.75s4.365 9.75 9.75 9.75 9.75-4.365 9.75-9.75S17.385 2.25 12 2.25ZM6.262 6.072a8.25 8.25 0 1010.562-.766 4.5 4.5 0 01-1.318 1.357L14.25 7.5l.165.33a.809.809 0 01-1.086 1.085l-.604-.302a1.125 1.125 0 00-1.298.21l-.132.131c-.439.44-.439 1.152 0 1.591l.296.296c.256.257.622.374.98.314l1.17-.195c.323-.054.654.036.905.245l1.33 1.108c.32.267.46.694.358 1.1a8.7 8.7 0 01-2.288 4.04l-.723.724a1.125 1.125 0 01-1.298.21l-.153-.076a1.125 1.125 0 01-.622-1.006v-1.089c0-.298-.119-.585-.33-.796l-1.347-1.347a1.125 1.125 0 01-.21-1.298L9.75 12l-1.64-1.64a6 6 0 01-1.676-3.257l-.172-1.03Z" clipRule="evenodd" />
                  </svg>
                </span>
                <span className="flex-1 min-w-0 break-words text-white font-medium">{t('nav_global', 'Global')}</span>
              </div>
              {filteredCountries.map((country, index: number) => {
                // Unique per row even when ISO-code fallbacks collide.
                const itemId = `country-${index}-${country.code || country.name}`;
                const isActive = activeCountryId === itemId;
                return (
                <div 
                  key={`unauth-${index}-${country.name}`}
                  ref={setCountryItemRef(itemId)}
                  id={`header-country-unauth-${itemId}`}
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveCountryById(itemId)}
                  className={`relative flex cursor-pointer select-none items-center min-h-[38px] gap-3 rounded-[5px] px-2 py-1 hover:bg-[#2A2A2A] ${isActive ? countryActiveClass : ''}`}
                  onClick={() => {
                    onCountryChange?.(country.name, true);
                    localStorage.setItem('selectedCountry', country.name);
                    localStorage.setItem('countryPreference', 'manual');
                    closeCountryDropdownAndRestoreFocus();
                    // NOTE: No URL navigation - country is just a content filter, not a URL change
                    // User's language preference (URL slug) stays unchanged
                  }}
                  title={country.displayName}
                >
                  <span className="grid w-7 shrink-0 place-items-center">
                    {country.code ? (
                      <img
                        src={countryFlagUrl(country.code)}
                        alt=""
                        width={28}
                        height={20}
                        loading="lazy"
                        decoding="async"
                        className="w-7 h-5 object-cover rounded-[4px]"
                        onError={(e) => {
                          const img = e.target as HTMLImageElement;
                          img.style.display = 'none';
                        }}
                      />
                    ) : (
                      <span className="text-xs font-bold text-white bg-gray-600 px-1.5 py-0.5 rounded shadow-sm">
                        {country.displayName.split(' ').map(word => word.charAt(0)).join('').substring(0, 2).toUpperCase()}
                      </span>
                    )}
                  </span>
                  <span className="flex-1 min-w-0 break-words text-white">{country.displayName}</span>
                  {typeof country.stationCount === 'number' && <span className="shrink-0 text-xs tabular-nums text-[#bcbcc0]">
                    {country.stationCount.toLocaleString(currentLanguage)}
                  </span>}
                </div>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      );
      })()}

      {isNotificationDropdownOpen && notificationUserId && (() => {
        const trigger = lastNotificationTriggerRef.current;
        const rect = trigger?.getBoundingClientRect();
        const width = Math.min(window.innerWidth - 24, 331);
        const preferredLeft = rect && trigger === notificationButtonDesktopRef.current
          ? rect.left - 80
          : (rect?.right ?? window.innerWidth) - width;
        const left = Math.max(12, Math.min(preferredLeft, window.innerWidth - width - 12));
        const top = trigger?.closest('nav')?.getBoundingClientRect().bottom ?? (rect?.bottom ?? 0) + 10;
        return createPortal(
          <div ref={notificationDropdownRef} data-notification-dropdown role="dialog" tabIndex={-1}
            aria-label={t('notifications_title', currentLanguage === 'tr' ? 'Bildirimler' : 'Notifications')}
            className="fixed z-50 flex flex-col overflow-hidden rounded-[4px] border border-[#4d4d4d] bg-black font-ubuntu shadow-xl"
            style={{ width, left, top, maxHeight: `min(380px, calc(100dvh - ${top + 12}px))` }}
            onKeyDown={buildDropdownKeyHandler(notificationDropdownRef, closeNotificationDropdownAndRestoreFocus)}
            data-testid="notification-dropdown">
            <AccountNotifications key={notificationUserId} owner={notificationUserId} onNavigate={closeNotificationDropdownAndRestoreFocus} />
          </div>, document.body,
        );
      })()}

      {/* Mobile Profile Dropdown Portal */}
      {isMobileProfileMenuOpen && mobileProfileButtonRef.current && createPortal(
        <div 
          ref={mobileProfileDropdownRef}
          className="fixed w-56 bg-[#1D1D1D] rounded-lg shadow-xl py-2 border border-[#2D2D2D] focus:outline-none"
          style={{
            top: mobileProfileButtonRef.current.getBoundingClientRect().bottom + 8,
            right: window.innerWidth - mobileProfileButtonRef.current.getBoundingClientRect().right,
            zIndex: 9999
          }}
          role="menu"
          aria-label={t('nav_profile_menu', 'Profile menu')}
          tabIndex={-1}
          onKeyDown={buildDropdownKeyHandler(
            mobileProfileDropdownRef,
            closeMobileProfileMenuAndRestoreFocus
          )}
          data-testid="mobile-profile-dropdown"
        >
          <Link
            href={getLocalizedUrl("/profile/favorites")}
            onClick={() => setIsMobileProfileMenuOpen(false)}
            className="flex items-center px-4 py-3 hover:bg-[#2D2D2D] transition-colors"
          >
            <Heart className="w-5 h-5 mr-3 text-[#FF4199]" />
            <span className="text-white text-sm font-medium">{profileNavLabel('nav_your_favorites', 'favorites')}</span>
          </Link>

          <Link
            href={getLocalizedUrl("/profile/discover")}
            onClick={() => setIsMobileProfileMenuOpen(false)}
            className="flex items-center px-4 py-3 hover:bg-[#2D2D2D] transition-colors"
          >
            <Compass className="w-5 h-5 mr-3 text-[#FF4199]" />
            <span className="text-white text-sm font-medium">{profileNavLabel('user_menu_discover', 'discover')}</span>
          </Link>

          <Link
            href={getLocalizedUrl("/profile/settings")}
            onClick={() => setIsMobileProfileMenuOpen(false)}
            className="flex items-center px-4 py-3 hover:bg-[#2D2D2D] transition-colors"
          >
            <User className="w-5 h-5 mr-3 text-[#FF4199]" />
            <span className="text-white text-sm font-medium">{profileNavLabel('user_menu_profile', 'profile')}</span>
          </Link>

          <Link
            href={getLocalizedUrl("/profile/messages")}
            onClick={() => setIsMobileProfileMenuOpen(false)}
            className="flex items-center px-4 py-3 hover:bg-[#2D2D2D] transition-colors"
          >
            <MessageCircle className="w-5 h-5 mr-3 text-[#FF4199]" />
            <span className="text-white text-sm font-medium">{profileNavLabel('messages', 'messages')}</span>
          </Link>

          <div className="border-t border-[#2D2D2D] my-1"></div>

          <Link
            href={getLocalizedUrl("/feedback")}
            onClick={() => setIsMobileProfileMenuOpen(false)}
            className="flex items-center px-4 py-3 hover:bg-[#2D2D2D] transition-colors"
          >
            <MessageSquareWarning className="w-5 h-5 mr-3 text-[#FF4199]" />
            <span className="text-white text-sm font-medium">{profileNavLabel('feedback', 'feedback')}</span>
          </Link>

          <button
            onClick={() => {
              setIsMobileProfileMenuOpen(false);
              logoutAccount()
                .then(() => { window.location.href = getLocalizedUrl('/'); })
                .catch(() => { toast({ title: t('auth_logout_failed', 'Logout failed. Please try again.'), variant: 'destructive' }); });
            }}
            className="flex items-center w-full px-4 py-3 hover:bg-[#2D2D2D] transition-colors text-left"
          >
            <LogOut className="w-5 h-5 mr-3 text-gray-400" />
            <span className="text-white text-sm font-medium">{profileNavLabel('nav_logout', 'logout')}</span>
          </button>
        </div>,
        document.body
      )}

      {/* Modals — lazy-loaded; Suspense gates the chunk fetch on first open */}

    </>
  );
}
