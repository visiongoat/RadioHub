
import { FALLBACK_SEGMENT_TRANSLATIONS } from '@workspace/seo-shared/seo-config';
import { URL_TRANSLATIONS } from '@workspace/seo-shared/url-translations';

// Keep SSR links, breadcrumbs and schema on the same route as the canonical
// even when a locale has only partial database overrides.
export function resolveSeoSegment(segment: string, languageCode: string, translations?: Map<string, string>): string {
  return translations?.get(`${languageCode}:${segment}`)
    || FALLBACK_SEGMENT_TRANSLATIONS[segment]?.[languageCode]
    || URL_TRANSLATIONS[languageCode]?.[segment]
    || segment;
}

/**
 * Build localized URL path using URL translations from the database.
 *
 * @param englishPath    English path (e.g. `/genres/pop` or `/stations`).
 * @param languageCode   Target language code (e.g. `de`, `sq`).
 * @param countryCode    Optional country code prefix override.
 * @param translationMap Map of `${languageCode}:${englishSegment}` → translated segment.
 * @returns Localized URL path (e.g. `/de/genres` or `/sq/zhanret`).
 */
export function buildLocalizedUrl(
  englishPath: string,
  languageCode: string,
  countryCode?: string,
  translationMap?: Map<string, string>,
): string {
  // Editorial slugs remain stable identifiers, including with custom DB route
  // translations. Their 14 variants are distinguished by locale prefix only.
  if (/^\/blog(?:\/|$)/.test(englishPath)) return `/${languageCode}${englishPath}`;
  // UPDATED: All languages (including English) use /{lang}/* format for consistency.
  if (!translationMap) {
    const prefix = countryCode ? `/${countryCode}` : `/${languageCode}`;
    return `${prefix}${englishPath}`;
  }

  const segments = englishPath.split('/').filter(Boolean);

  // Task #127: percent-encode unsafe URL characters in each path segment so
  // localized routes that contain apostrophes / ampersands / spaces (e.g.
  // Dutch `regio's`) emit valid URLs in canonical / hreflang / sitemap output.
  // Without this, Google fetches `/nl/regio's/germany` literally, which the
  // CDN sometimes rewrites or fragments — surfaced in GSC as soft-404s.
  // We encode at the per-segment level so `/` separators are preserved; the
  // result is idempotent for safe characters since they encode to themselves.
  // A station slug lives at the 2nd segment of `/station/*` or `/stations/*`.
  // It is a unique identifier and must NEVER be translated — mirrors the
  // `isStationSlug` skip in hreflang's `generateLanguageUrls`. Without this,
  // a station whose slug coincidentally equals a localized route word (e.g. a
  // station slugged `discover`/`trending`/`genres`) would have its slug
  // translated in the canonical/sitemap but left raw in hreflang, re-creating
  // the very canonical≠hreflang mismatch we're eliminating. See SEO re-audit
  // 2026-06-20, Finding A (slug-collision hardening).
  const isStationPath =
    englishPath.includes('/station/') || englishPath.includes('/stations/');
  const isGenrePath = segments.length === 2 && segments[0] === 'genres';
  const translatedSegments = segments.map((segment, index) => {
    if ((isStationPath || isGenrePath) && index === 1) {
      // Skip translation; still percent-encode unsafe characters.
      return encodeURIComponent(segment).replace(
        /[!*'()]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      );
    }
    const translated = resolveSeoSegment(segment, languageCode, translationMap);
    // `encodeURIComponent` does NOT encode the URL "mark" characters
    // (`!*'()`), but Google's URL parser, our XML escaper, and the CDN
    // all treat apostrophes inconsistently — leaving `regio's` raw in a
    // <loc> double-encodes when it round-trips. Encode those marks
    // explicitly so the final URL only contains safe path characters.
    return encodeURIComponent(translated).replace(
      /[!*'()]/g,
      (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
    );
  });

  const translatedPath =
    translatedSegments.length > 0 ? '/' + translatedSegments.join('/') : '';
  const prefix = countryCode ? `/${countryCode}` : `/${languageCode}`;

  return `${prefix}${translatedPath}`;
}

/**
 * Continents recognized as valid `/regions/<continent>` slugs.
 * Anything else (e.g. `/regions/regio's`, `/regions/foo`) is a Google
 * soft-404 source and must be served as HTTP 404 by the SSR layer.
 *
 * Mirrors the list rendered by the `RegionCountriesPage` React component
 * at `artifacts/megaradio/src/pages/RegionCountriesPage.tsx`.
 */
export const VALID_CONTINENT_SLUGS: ReadonlySet<string> = new Set([
  'africa',
  'asia',
  'europe',
  'north-america',
  'south-america',
  'oceania',
]);

/**
 * Slug-shape regex used for region/country/city slugs. Mirrors the
 * SAFE_GENRE_SLUG_RE gate. Lowercase letters / digits separated by single
 * hyphens. Rejects apostrophes, spaces, percent-encoded garbage, etc.
 */
export const SAFE_REGION_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/i;

/**
 * Decode a URL path segment safely. Falls back to the raw value if the
 * segment is malformed (e.g. a stray `%` byte).
 */
export function decodeSegmentSafe(s: string | undefined): string | undefined {
  if (!s) return undefined;
  try { return decodeURIComponent(s); } catch { return s; }
}

/**
 * Result of route-shape validation for the /regions and /country families.
 * `ok=false` means the SSR layer should emit notFound:true → HTTP 404.
 */
export interface RouteShapeResult {
  /** True when the route-shape is acceptable for SSR. */
  ok: boolean;
  /** Which family the path belongs to. `null` when neither matches. */
  family: 'regions' | 'country' | null;
  /** Diagnostic reason when `ok=false`. Useful for tests + logs. */
  reason?: 'unknown-continent' | 'bad-country-slug' | 'bad-city-slug' | 'extra-segments' | 'empty';
}

export function validateRegionRouteShape(cleanPath: string): RouteShapeResult {
  const isRegionsRoute = cleanPath.startsWith('/regions');
  const isCountryRoute = cleanPath.startsWith('/country');
  if (!isRegionsRoute && !isCountryRoute) {
    return { ok: true, family: null };
  }

  const family: 'regions' | 'country' = isRegionsRoute ? 'regions' : 'country';
  const pathParts = cleanPath.split('/');
  // Index pages `/regions` and `/country` (or trailing slash) — let SSR
  // handle them; they're never soft-404 candidates.
  if (pathParts.length <= 2) return { ok: true, family };

  const slug2 = decodeSegmentSafe(pathParts[2]);
  const slug3 = decodeSegmentSafe(pathParts[3]);
  const maxParts = isRegionsRoute ? 6 : 5; // includes leading empty segment
  const terminalIndex = isRegionsRoute ? 5 : 4;
  if (pathParts.length > maxParts || (pathParts[terminalIndex] && pathParts[terminalIndex] !== 'stations')) {
    return { ok: false, family, reason: 'extra-segments' };
  }
  const city = decodeSegmentSafe(pathParts[isRegionsRoute ? 4 : 3]);
  if (city && !SAFE_REGION_SLUG_RE.test(city)) return { ok: false, family, reason: 'bad-city-slug' };

  if (isRegionsRoute) {
    const continentSlug = (slug2 || '').toLowerCase();
    if (!VALID_CONTINENT_SLUGS.has(continentSlug)) {
      return { ok: false, family, reason: 'unknown-continent' };
    }
    if (slug3 && !SAFE_REGION_SLUG_RE.test(slug3)) {
      return { ok: false, family, reason: 'bad-country-slug' };
    }
    return { ok: true, family };
  }

  // /country/<country>[/<city>]
  if (!slug2 || !SAFE_REGION_SLUG_RE.test(slug2)) {
    return { ok: false, family, reason: 'bad-country-slug' };
  }
  if (slug3 && !SAFE_REGION_SLUG_RE.test(slug3)) {
    return { ok: false, family, reason: 'bad-city-slug' };
  }
  return { ok: true, family };
}

/**
 * Task #127: returns true when `cleanPath` is the EXACT country-level page —
 * i.e. the only place where an empty-results soft-404 promotion is safe.
 *
 *   /regions/<continent>/<country>      → true
 *   /country/<country>                  → true
 *
 *   /regions/<continent>                → false (continent index)
 *   /regions/<continent>/<country>/stations → false (station listing)
 *   /regions/<continent>/<country>/<city>   → false (city page)
 *   /country/<country>/stations             → false (station listing)
 *
 * The SSR pipeline derives `regionName` from `pathParts[pathParts.length-1]`
 * — for any deeper path that segment is NOT the country, so doing a
 * country-name DB lookup at deeper levels would falsely 404 valid pages
 * (e.g. `/regions/europe/germany/stations` would query country="Stations").
 */
export function isExactCountryPagePath(cleanPath: string): boolean {
  const pathParts = cleanPath.split('/');
  if (cleanPath.startsWith('/regions')) {
    return pathParts.length === 4;
  }
  if (cleanPath.startsWith('/country')) {
    return pathParts.length === 3;
  }
  return false;
}
