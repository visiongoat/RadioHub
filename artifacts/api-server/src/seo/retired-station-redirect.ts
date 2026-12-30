import { getLanguageFromPath, getRetiredLocaleFromPath } from '@workspace/seo-shared/seo-config';
import { isSafeStationDetailSlug } from '@workspace/seo-shared/station-address';
import type { StaticPageData } from '../seo-renderer';

/**
 * Consolidate exact copies only. Never infer a country from the language or
 * redirect an ambiguous historical alias, a one-letter index, or a stale ID.
 * Keep the renderer available to the metadata API for legacy clients.
 */
export function retiredStationRedirect(path: string, page?: StaticPageData): string | undefined {
  if (!getRetiredLocaleFromPath(path) || page?.language !== 'en') return;
  const data = page.pageData;
  const station = data?.station;
  if (data?.pageType !== 'station' || !station?._id || station.redirectToSlug || station.noIndex
      || data.stationDbError || data.stationIsJunk || data.notFound || data.httpNotFound || data.redirectTo
      || page.seoTags?.noIndex || !/^index\b/i.test(page.seoTags?.robots ?? '')) return;
  const slug = station.slug;
  if (!isSafeStationDetailSlug(slug) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
      || /^[a-f0-9]{24}$/.test(slug)) return;
  const expected = `/station/${slug}`;
  const source = page.verifiedRetiredSource;
  if (!isSafeStationDetailSlug(source) || !/^(?:[a-z0-9]+(?:-[a-z0-9]+)*|-[0-9]+)$/.test(source)
      || /^[a-f0-9]{24}$/.test(source)) return;
  if (page.cleanPath !== expected || getLanguageFromPath(path).cleanPath.replace(/\/$/, '') !== `/station/${source}`) return;
  const destination = `/en${expected}`;
  return page.seoTags.canonical === `https://themegaradio.com${destination}` ? destination : undefined;
}
