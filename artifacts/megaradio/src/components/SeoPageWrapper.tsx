import { GameSessionTitle, useSessionHead } from '@/games/session-head';
import { hasGameSessionParams } from '@workspace/seo-shared/game-paths';
import { useLayoutEffect, useMemo, type ComponentProps } from 'react';
import { useQuery } from "@tanstack/react-query";
import { useSeoRouting } from "@/hooks/useSeoRouting";
import { SeoHead } from "@/components/seo/SeoHead";
import { getLanguageFromPath, getRetiredLocaleFromPath } from "@workspace/seo-shared/seo-config";
import { isStationDirectoryData, isStationDirectoryPath } from '@workspace/seo-shared/station-directory';
import { StationDirectoryContext, type SeoPagePayload } from '@/hooks/useStationDirectory';
import { useLocation, useSearch } from "wouter";
import { useHistoryState } from 'wouter/use-browser-location';
import { getStationBreadcrumbParents } from '@/components/RouteBreadcrumbs';
import { useTranslation } from '@/hooks/useTranslation';
import { preserveInitialSsrHead, ServerSeoHeadContext } from "@/utils/ssr-seo-head";
import { clearGenreStationLists, clearPageStructuredData, withoutGenreStationLists } from "@/utils/server-structured-data";
import { getLegacyStationGuideRoute } from '@workspace/seo-shared/legacy-station-guide-routes';
import { isStationNavigationPath, readStationOrigin } from '@/lib/station-navigation';

interface SeoPageWrapperProps {
  children: React.ReactNode;
  pageType?: string;
}

function StationOriginSeoHead({ historyState, location, structuredData, ...head }: ComponentProps<typeof SeoHead> & {
  historyState: unknown;
  location: string;
}) {
  const { t, localeTranslations } = useTranslation();
  const data = useMemo(() => {
    const parents = getStationBreadcrumbParents(historyState, location, t, localeTranslations);
    if (!structuredData || !parents) return structuredData;
    return {
      ...structuredData,
      page: structuredData.page.map(entity => {
        if (entity['@type'] !== 'BreadcrumbList' || !Array.isArray(entity.itemListElement)) return entity;
        const station = entity.itemListElement.at(-1);
        if (typeof station?.item !== 'string' || !/^https?:\/\//.test(station.item)) return entity;
        return { ...entity, itemListElement: [
          ...parents.map(({ name, path }, index) => ({
            '@type': 'ListItem', position: index + 1, name, item: new URL(path, station.item).href,
          })),
          { ...station, position: parents.length + 1 },
        ] };
      }),
    };
  }, [structuredData, historyState, location, t, localeTranslations]);
  return <SeoHead {...head} structuredData={data} />;
}

// SSR owns the initial head. Catalog pages also need the exact server list;
// other initial pages still skip the duplicate metadata request.
export function SeoPageWrapper({ children, pageType = 'home' }: SeoPageWrapperProps) {
  const { currentLanguage, englishPath } = useSeoRouting();
  const [location] = useLocation();
  const historyState = useHistoryState<unknown>();
  const search = useSearch();
  
  const { inSession, setTitle } = useSessionHead();
  const routePath = (englishPath || '').split(/[?#]/)[0];
  const isStationDetail = /^\/station\/[^/]+\/?$/.test(routePath);
  const isGenrePage = /^\/genres(?:\/|$)/.test(routePath);
  const isDirectory = isStationDirectoryPath(routePath, !getRetiredLocaleFromPath(location));
  const isBlog = /^\/[a-z]{2}\/blog(?:\/|$)/.test(location);
  const isLegacyGuideCandidate = !!getLegacyStationGuideRoute(location);
  const acceptsUnavailable = isLegacyGuideCandidate || (isStationDetail && !isDirectory);
  // Wouter decodes paths/search. Catalog validation and cache identity must
  // retain their original encoding, parameter order and duplicate parameters.
  const fullUrl = (isDirectory || isLegacyGuideCandidate || isStationDetail) && typeof window !== 'undefined'
    ? window.location.pathname + window.location.search
    : `${location}${search ? `?${search}` : ''}`;
  // The head service only needs the private/public distinction, never an invitation token.
  const seoUrl = /^\/games(?:\/|$)/.test(routePath) && hasGameSessionParams(fullUrl)
    ? location + '?session=private' : fullUrl;
  const ssrHeadAlreadyCorrect = preserveInitialSsrHead(fullUrl);
  const hasStationOrigin = isStationNavigationPath(location) && !getRetiredLocaleFromPath(location)
    && !!readStationOrigin(historyState, location);
  // useSeoRouting synchronizes its language state in an effect. Wait for it
  // on locale changes instead of requesting the new URL with the old locale.
  const directoryLanguageReady = !isDirectory || currentLanguage === getLanguageFromPath(location).language;

  // Remove the old page's entities immediately on route change, including
  // failed/aborted navigation requests. Global entities remain applicable.
  // Layout timing ensures a cached current-route head can apply afterwards.
  useLayoutEffect(() => {
    if (!ssrHeadAlreadyCorrect) clearPageStructuredData();
    // Genre hubs and detail lists change with browser filters and pagination.
    // Keep their raw SSR lists, but do not retain a stale list after mounting.
    if (isGenrePage) clearGenreStationLists();
  }, [fullUrl, ssrHeadAlreadyCorrect, isGenrePage]);

  // Fetch SEO data from server using FULL URL with country code.
  // slim=1 omits dictionaries; only exact catalog routes include the bounded DTO.
  const query = useQuery<SeoPagePayload, Error>({
    queryKey: ['/api/seo/page-data', seoUrl, currentLanguage],
    enabled: (isDirectory || isLegacyGuideCandidate || !ssrHeadAlreadyCorrect || hasStationOrigin) && directoryLanguageReady,
    placeholderData: undefined,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/seo/page-data?url=${encodeURIComponent(seoUrl)}&slim=1`, { signal });
      if (!response.ok && !(((isDirectory || isBlog || acceptsUnavailable) && response.status === 404) || (acceptsUnavailable && response.status === 410))) {
        throw new Error(`SEO page data unavailable (${response.status})`);
      }
      const payload: SeoPagePayload = await response.json();
      if (acceptsUnavailable && (response.status === 410 || response.status === 404)) return {
        ...payload, httpStatus: response.status, legacyGuideId: null,
        seoTags: { ...payload.seoTags, title: payload.seoTags?.title || `${response.status} | MegaRadio`, description: payload.seoTags?.description || '',
          noIndex: true, robots: 'noindex, follow', canonical: undefined, hreflangs: [] },
        structuredData: { global: payload.structuredData?.global || [], page: [] },
      };
      if (isDirectory && response.status !== 404 && !isStationDirectoryData(payload?.stationDirectory)) {
        throw new Error('Station directory data unavailable');
      }
      if (isDirectory && response.status === 404 && !payload?.seoTags) {
        throw new Error('Station directory error metadata unavailable');
      }
      if (isBlog && response.status === 404) {
        if (!payload?.seoTags?.noIndex || !payload.seoTags.robots?.includes('noindex')) {
          throw new Error('Blog error metadata unavailable');
        }
        return { ...payload, httpStatus: 404, seoTags: { ...payload.seoTags, canonical: undefined, hreflangs: [] },
          structuredData: { global: payload.structuredData?.global || [], page: [] } };
      }
      return { ...payload, httpStatus: response.status === 404 ? 404 : 200 };
    },
    staleTime: isLegacyGuideCandidate ? 0 : 5 * 60 * 1000,
    ...(isLegacyGuideCandidate ? { refetchOnMount: 'always' as const } : {}),
    ...(isDirectory ? { retry: false } : {}),
  });
  const seoData = query.data;
  const applyCurrentHead = isLegacyGuideCandidate
    ? query.isSuccess && !query.isFetching && !seoData?.redirectTo
    : !ssrHeadAlreadyCorrect || hasStationOrigin || ((isDirectory || isBlog) && seoData?.httpStatus === 404);
  const structuredData = useMemo(() => isGenrePage && seoData?.structuredData
    ? withoutGenreStationLists(seoData.structuredData) : seoData?.structuredData, [seoData?.structuredData, isGenrePage]);
  const clearCanonical = ((isDirectory || isBlog || acceptsUnavailable) && seoData?.httpStatus === 404)
    || (acceptsUnavailable && seoData?.httpStatus === 410);

  return (
    <ServerSeoHeadContext.Provider value={true}>
      <StationDirectoryContext.Provider value={{ active: isDirectory, language: currentLanguage, query }}>
        {/* Never replace a complete SSR head with homepage translation keys or
            the previous route's tags while the current request is pending. */}
        {!inSession && applyCurrentHead && seoData?.seoTags && (hasStationOrigin
          ? <StationOriginSeoHead key={fullUrl} seoData={seoData.seoTags} structuredData={structuredData}
              clearCanonical={clearCanonical} historyState={historyState} location={location} />
          : <SeoHead key={fullUrl} seoData={seoData.seoTags} structuredData={structuredData} clearCanonical={clearCanonical} />)}
        <GameSessionTitle.Provider value={setTitle}>{children}</GameSessionTitle.Provider>
      </StationDirectoryContext.Provider>
    </ServerSeoHeadContext.Provider>
  );
}
