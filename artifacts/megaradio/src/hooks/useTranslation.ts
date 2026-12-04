import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, createElement, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { useLocation } from 'wouter';
import { getExplicitLanguageFromPath, getSupportedLanguage } from "@workspace/seo-shared/language-preference";
import { CRITICAL_TRANSLATION_KEYS } from "@workspace/seo-shared/critical-translation-keys";
import { getBrowserLanguage, saveBrowserLanguage, syncBrowserLanguageFromUrl } from '@/lib/browser-language';
import { logger } from '@/lib/logger';
import { getMergedTranslationDictionary } from '@/lib/translation-dictionary-cache';
import { authQueryOptions } from '@/lib/auth-query';

// TypeScript declarations for server-preloaded translations
declare global {
  interface Window {
    __INITIAL_LANGUAGE__?: string;
    __INITIAL_TRANSLATIONS__?: Record<string, string>;
    __PRELOADED__?: boolean;
  }
}

// Translation data type
interface Translation {
  key: string;
  language: string;
  value: string;
  isCompleted: boolean;
}

interface TranslationKey {
  _id: string;
  key: string;
  defaultValue: string;
  description: string;
  category: string;
  isPlural: boolean;
}

const TranslationContext = createContext<ReturnType<typeof useTranslationRuntime> | undefined>(undefined);

/** Own the shared dictionary queries once, not once per label/card. */
export function TranslationProvider({ children }: { children: ReactNode }) {
  const value = useTranslationRuntime();
  return createElement(TranslationContext.Provider, { value }, children);
}

export function useTranslation() {
  const value = useContext(TranslationContext);
  if (!value) throw new Error('useTranslation must be used within TranslationProvider');
  return value;
}

function useTranslationRuntime() {
  // The provider must observe navigation itself; child renders no longer drive
  // a separate URL/preference effect for every translation consumer.
  const [pathname] = useLocation();
  // URL language wins even over stale SSR bootstrap data. Only `/` consults
  // saved preferences and the device language; IP country never selects UI text.
  const [language, setLanguageState] = useState(() =>
    typeof window !== 'undefined' ? getBrowserLanguage() : 'en');

  const queryClient = useQueryClient();

  // Keep client-side navigation aligned with the same URL-first policy.
  useEffect(() => {
    const nextLanguage = getBrowserLanguage();
    if (nextLanguage !== language) setLanguageState(nextLanguage);
    const explicitLanguage = getExplicitLanguageFromPath(window.location.pathname);
    if (explicitLanguage) syncBrowserLanguageFromUrl(explicitLanguage);
  }, [language, pathname]);

  const hasPreloadedTranslations = typeof window !== 'undefined' && 
    window.__INITIAL_TRANSLATIONS__ && 
    Object.keys(window.__INITIAL_TRANSLATIONS__).length > 0 &&
    window.__INITIAL_LANGUAGE__ === language;
  
  // 🚀 LAZY LOADING: Fetch CRITICAL translations first (~100-120 keys, ~100-150ms)
  const { data: criticalTranslations } = useQuery<Record<string, string>>({
    queryKey: ["/api/translations", language, "critical"],
    enabled: !!language && !hasPreloadedTranslations, // Skip if server-preloaded
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes cache
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  // 🚀 LAZY LOADING: Fetch FULL translations in background (~850ms but non-blocking)
  // Only fetch after critical translations are ready (200ms delay to prioritize critical)
  const { data: fullTranslations, isLoading: fullTranslationsLoading } = useQuery<Record<string, string>>({
    queryKey: ["/api/translations", language],
    enabled: !!language && (!!hasPreloadedTranslations || !!criticalTranslations),
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes cache
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  // Merge critical + full translations (critical loaded first, full merges in)
  // SSR contains only the critical subset, not the complete dictionary. Keep
  // its first-paint strings, then allow the current full/admin dictionary to win.
  const translations = getMergedTranslationDictionary(
    hasPreloadedTranslations ? window.__INITIAL_TRANSLATIONS__ : undefined,
    criticalTranslations,
    fullTranslations,
  );

  // Loading indicator: true if using server-preloaded OR if critical translations not yet loaded
  const isLoading = !hasPreloadedTranslations && !criticalTranslations;

  // Refetch function for compatibility
  const refetch = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["/api/translations", language] });
  }, [queryClient, language]);
  

  // Translation loading state tracking

  // All locales use the query freshness policy above. Invalidating Turkish on
  // every hook mount made each station card/logo refetch the shared dictionary.
  // Explicit refresh remains available through refetch() and admin updates.

  // Fetch English translations as fallback for unsupported languages
  const { data: englishTranslations } = useQuery<Record<string, string>>({
    queryKey: ["/api/translations", "en"],
    enabled: language !== 'en', // Only fetch if current language is not English
    staleTime: 30 * 60 * 1000, // 30 minutes cache
    gcTime: 60 * 60 * 1000, // 1 hour cache
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  // Fetch current user to check admin status
  const { data: currentUser } = useQuery(authQueryOptions);

  // Only fetch admin translation keys if user is authenticated and admin
  const { data: translationKeys } = useQuery<TranslationKey[]>({
    queryKey: ["/api/admin/translation-keys"],
    staleTime: 60 * 60 * 1000, // 1 hour - longer cache to prevent duplicates
    gcTime: 2 * 60 * 60 * 1000, // 2 hours - keep in memory longer
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    retry: 1, // Reduce retries for performance
    enabled: !!(currentUser && (currentUser as any).user && (currentUser as any).user.isAdmin) // Only fetch if user is admin
  });

  // Global auth translation fallbacks - always available
  const GLOBAL_AUTH_FALLBACKS = useMemo<Record<string, string>>(() => ({
    // Modal headers and descriptions
    'auth_welcome_back': 'Welcome Back',
    'auth_welcome_back_description': 'Sign in to your account to access favorites and more',
    'auth_create_account': 'Create Account',
    'auth_create_account_description': 'Create a new account to save your favorite stations',
    
    // Form buttons and actions
    'auth_login': 'Login',
    'auth_sign_up': 'Sign Up',
    'auth_login_button': 'Login',
    'auth_signup_button': 'Create Account',
    'auth_logging_in': 'Logging in...',
    'auth_signing_up': 'Creating Account...',
    
    // Form fields and labels
    'auth_email_label': 'Email Address',
    'auth_email_placeholder': 'Enter your email',
    'auth_password': 'Password',
    'auth_password_placeholder': 'Enter your password',
    'auth_confirm_password': 'Confirm Password',
    'auth_confirm_password_placeholder': 'Confirm your password',
    'auth_full_name': 'Full Name',
    'auth_full_name_placeholder': 'Enter your full name',
    
    // Social login
    'auth_continue_with': 'Continue with',
    'auth_continue_google': 'Continue with Google',
    'auth_continue_facebook': 'Continue with Facebook',
    'auth_continue_apple': 'Continue with Apple',
    'auth_or': 'or',
    
    // Navigation links
    'auth_no_account': "Don't have an account?",
    'auth_sign_up_here': 'Sign up here',
    'auth_have_account': 'Already have an account?',
    'auth_login_here': 'Login here',
    
    // Toast messages
    'auth_welcome_back_toast': 'Welcome back!',
    'auth_account_created': 'Account Created!',
    'auth_login_failed': 'Login Failed',
    'auth_signup_failed': 'Signup Failed',
    'auth_social_connecting': 'Connecting',
    'auth_social_error': 'Authentication Error',
    
    // Legacy login page keys
    'auth_login_header': 'Login',
    'auth_manage_profile': 'Manage Your Profile',
    'auth_enjoy_listening': 'Enjoy',
    'auth_listening': 'Listening',
    'auth_forgot_password': 'Forgot Password?',
    
    // Legacy signup page keys
    'auth_signup_header': 'Create Account',
    'auth_username_optional': 'Username (optional)',
    'auth_username_placeholder': 'Username',
    'auth_already_have_account': 'Already have an account?',
    
    // Common validation and errors
    'auth_email_required': 'Email is required',
    'auth_password_required': 'Password is required',
    'auth_invalid_credentials': 'Invalid email or password',
    'auth_network_error': 'Network error. Please try again.',
    
    // Additional form labels
    'auth_full_name_label': 'Full Name',
    'auth_username_label': 'Username',
    'auth_choose_unique_username': 'Choose a unique username',
    'auth_enter_email': 'Enter your email address',
    'auth_password_label': 'Password',
    'auth_enter_password': 'Create a strong password',
    'auth_continue_with_email': 'Or continue with email',
    
    // Request Station Modal
    'modal_request_station_title': 'Request a Station',
    'modal_request_station_description': "Can't find your favorite station? Request it and we'll add it to our database!",
    'modal_station_name_placeholder': 'Station Name',
    'modal_station_url_placeholder': 'Station URL',
    'modal_select_country': 'Select Country',
    'modal_description_placeholder': 'Description (optional)',
    'modal_cancel_button': 'Cancel',
    'modal_submit_button': 'Submit Request',
    'modal_sending': 'Sending...',
    'modal_success': 'Success',
    'request_station_success': 'We got your request, thank you!',
    'modal_error': 'Error',
    'modal_error_try_again': 'Something went wrong. Please try again.',
    
    // Add Your Station Modal
    'modal_add_station_title': 'Add Your Station',
    'modal_station_name_label': 'Station Name',
    'modal_station_url_label': 'Station URL',
    'modal_country_label': 'Country',
    'modal_description_label': 'Description',
    
    // Recommendations Page
    'for_you_subtitle': 'Personalized stations based on your taste',
    'mood_selector': 'How are you feeling?',
    'mood_description': 'Select your mood to get better recommendations',
    'mood_all': 'All Moods',
    'mood_energetic': 'Energetic',
    'mood_relaxed': 'Relaxed',
    'mood_focused': 'Focused',
    'mood_nostalgic': 'Nostalgic',
    'mood_party': 'Party',
    'mood_chill': 'Chill',
    'your_music_profile': 'Your Music Profile',
    'profile_description': 'Based on your listening history',
    'avg_listen_time': 'Average Listen Time',
    'stations_played': 'Stations Played',
    'profile_strength': 'Profile Strength',
    'total_sessions': 'Total Sessions',
    'preferred_genres': 'Your Preferred Genres',
    'preferred_countries': 'Your Preferred Countries',
    'personalized_for_you': 'Personalized for You',
    'personalized_description': 'Based on your listening patterns and preferences',
    'trending_now': 'Trending Now',
    'trending_description': 'Popular stations everyone is talking about',
    'fresh_discoveries': 'Fresh Discoveries',
    'fresh_description': 'New and exciting stations to explore',
    'stations_for_mood': 'stations for mood',
    'stations_ml_powered': 'stations (ML-powered)',
    'stations_diverse_mix': 'stations (diverse mix)',
    'error_fetch_personalized_stations': 'Failed to fetch personalized stations',
    'error_fetch_trending_stations': 'Failed to fetch trending stations',
    'debug_personalized_stations_fetched': 'Personalized stations fetched:',
    'debug_personalized_fallback_fetched': 'Personalized fallback stations fetched:',
    'debug_trending_stations_fetched': 'Trending stations fetched:',
    'debug_discovery_stations_fetched': 'Discovery stations fetched:',
    'debug_discovery_strategy_failed': 'Discovery strategy failed:',
    
    // Homepage translations
    'homepage_see_all': 'See All',
    'homepage_community_favorites': 'Community Favorites',
    'homepage_genres': 'Genres',
    'homepage_popular_stations': 'Popular Stations',
    'homepage_stations_near_you': 'Stations Near You',
    'homepage_personalized_recommendations': 'Personalized Recommendations',
    
    // LCP OPTIMIZATION: Hero section text for instant rendering
    'hero_over_100_countries': 'Over 100 countries',
    'hero_worlds_best_radio': 'The world\'s best radio applications',
    'hero_listen_everywhere': 'Listen everywhere anytime free',
    'hero_search_placeholder': 'Search for radio stations...',
    
    // 404 Page translations
    '404_page_not_found': 'Page Not Found',
    '404_description': 'The page you are looking for does not exist.',
    '404_help_text': 'Use the search below or browse our popular content to find what you need.',
    'search_stations': 'Search Stations',
    'search_placeholder': 'Search for radio stations...',
    'homepage': 'Homepage',
    'homepage_description': 'Discover thousands of radio stations from around the world',
    'go_home': 'Go Home',
    'popular_stations': 'Popular Stations',
    'popular_stations_description': 'Most listened radio stations worldwide',
    'browse_popular': 'Browse Popular',
    'music_genres': 'Music Genres',
    'genres_description': 'Find stations by your favorite music style',
    'explore_genres': 'Explore Genres',
    'try_these_popular_stations': 'Try These Popular Stations',
    'popular_genres': 'Popular Genres',
    'stations': 'stations',
    'still_need_help': 'Still Need Help?',
    'report_broken_link_description': 'Let us know about broken links or missing content',
    'report_broken_link': 'Report Broken Link',
    'contact_us': 'Contact Us',
    
    'tv_login_title': 'Connect Your TV',
    'tv_login_required_title': 'Login Required',
    'tv_login_required_description': 'Please log in to your Mega Radio account first, then come back here to connect your TV.',
    'tv_go_to_login': 'Go to Login',
    'tv_enter_code_title': 'Enter the Code Shown on Your TV',
    'tv_enter_code_description': 'Open Mega Radio on your TV and enter the 6-digit code displayed on the screen.',
    'tv_code_placeholder': 'Enter 6-digit code',
    'tv_activating': 'Connecting to your TV...',
    'tv_activation_success': 'TV Connected Successfully!',
    'tv_activation_failed': 'Connection failed. Please try again.',
    'tv_network_error': 'Network error. Please check your connection.',
    'tv_how_it_works': 'How It Works',
    'tv_step1_description': 'Open the Mega Radio app on your Samsung TV or LG TV.',
    'tv_step2_description': 'A 6-digit code will appear on your TV screen. Enter that code above.',
    'tv_step3_description': 'Your TV will automatically connect to your account. You can then cast radio stations from your phone or computer.',
    'tv_supported_devices': 'Supported devices: Samsung Smart TV (Tizen), LG Smart TV (webOS). Your TV stays connected to your account permanently — no need to reconnect.',
    'tv_step_web': 'Web / Mobile',
    'tv_step_tv': 'TV',
    'tv_login_qr_or_code': 'Scan the QR code with your phone, or enter this code manually:',
    'tv_login_scan_qr': 'Scan with your phone',
    'or': 'OR',
  }), []);

  // Translation function with proper priority handling
  const t = useCallback((key: string, fallback?: string, params?: Record<string, string>): string => {
    let translatedText = '';
    
    // PRIORITY 1: Check current language translations (skip if has "Homepage" prefix bug or corrupted placeholder values)
    if (translations && translations[key] && 
        !translations[key].startsWith('Homepage ') && 
        !['Title', 'Subtitle', 'titel', 'subtitel'].includes(translations[key])) {
      translatedText = translations[key];
    }

    // PRIORITY 2: If current language is not English and no translation found, try English (skip if has "Homepage" prefix bug or corrupted placeholder values)
    if (!translatedText && language !== 'en' && englishTranslations && englishTranslations[key] && 
        !englishTranslations[key].startsWith('Homepage ') && 
        !['Title', 'Subtitle', 'titel', 'subtitel'].includes(englishTranslations[key])) {
      translatedText = englishTranslations[key];
    }

    // PRIORITY 3: Global fallback for all keys (hardcoded fallbacks)
    if (!translatedText && GLOBAL_AUTH_FALLBACKS[key]) {
      translatedText = GLOBAL_AUTH_FALLBACKS[key];
    }

    // PRIORITY 4: Try to find in translation keys for default value
    if (!translatedText && translationKeys) {
      const translationKey = translationKeys.find(tk => tk.key === key);
      if (translationKey && translationKey.defaultValue) {
        translatedText = translationKey.defaultValue;
      }
    }

    // PRIORITY 5: Use fallback parameter or English translation (NEVER show key names!)
    if (!translatedText) {
      // Use fallback if provided, otherwise use English translation, NEVER the key name
      translatedText = fallback || englishTranslations?.[key] || key.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    }

    // Substitute parameters if provided (case-insensitive matching)
    if (params && translatedText) {
      Object.entries(params).forEach(([paramKey, paramValue]) => {
        // Match {paramKey} in any case: {country}, {COUNTRY}, {Country} all match
        const placeholder = new RegExp(`\\{${paramKey}\\}`, 'gi');
        translatedText = translatedText.replace(placeholder, paramValue);
      });
    }

    return translatedText;
  }, [translations, englishTranslations, translationKeys, language, GLOBAL_AUTH_FALLBACKS]);

  // Change language function with instant switching (use cache first, then background update)
  const setLanguage = useCallback(async (newLanguage: string) => {
    if (getSupportedLanguage(newLanguage) !== newLanguage) return;
    setLanguageState(newLanguage);
    saveBrowserLanguage(newLanguage);
    
    // Check if translation already exists in cache for instant switch
    const cachedTranslations = queryClient.getQueryData(["/api/translations", newLanguage]);
    
    if (!cachedTranslations) {
      // If not cached, prefetch it immediately for future instant switches
      queryClient.prefetchQuery({
        queryKey: ["/api/translations", newLanguage],
        queryFn: async () => {
          const response = await fetch(`/api/translations/${newLanguage}`);
          if (!response.ok) throw new Error('Failed to fetch translations');
          return response.json();
        },
        staleTime: 30 * 60 * 1000,
        gcTime: 60 * 60 * 1000,
      });
    }
    
    // Force immediate refetch if needed, but don't block UI
    setTimeout(() => {
      queryClient.fetchQuery({
        queryKey: ["/api/translations", newLanguage],
      });
    }, 100);
  }, [queryClient]);

  // Add a listener for URL changes to trigger language switching
  useEffect(() => {
    const handlePopstate = () => {
      const nextLanguage = getBrowserLanguage();
      setLanguageState(nextLanguage);
      const explicitLanguage = getExplicitLanguageFromPath(window.location.pathname);
      if (explicitLanguage) syncBrowserLanguageFromUrl(explicitLanguage);
    };

    // Listen for URL changes (back/forward buttons)
    window.addEventListener('popstate', handlePopstate);
    
    return () => window.removeEventListener('popstate', handlePopstate);
  }, [language]);

  // Force re-render when language changes
  useEffect(() => {
    // Language changed, translations will be refetched automatically
  }, [language, translations]);

  return useMemo(() => ({
    t,
    // Current-locale data only; explicit localized fallbacks must not inherit
    // the global translator's English fallback dictionary.
    localeTranslations: translations,
    language,
    setLanguage,
    isLoading,
    refetch,
    translationCount: translations?.length || 0,
    availableLanguages: ['en', 'de', 'es', 'fr', 'tr', 'ar'] // Available languages with translations
  }), [t, translations, language, setLanguage, isLoading, refetch]);
}
