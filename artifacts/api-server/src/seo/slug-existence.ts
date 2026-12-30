
import { pgCatalog } from '../data/postgres-catalog-store';
import { pgStationSlugRows, pgSeoGenres, pgSlugCountryNames, pgSlugCountryStates } from '../data/postgres-seo-indexing-store';
import {
  COUNTRY_TO_REGION_SLUG,
  canonicalizeCountry,
  countrySlug,
} from '@workspace/seo-shared/country-regions';
import { PrecomputedCitiesService } from '../services/precomputed-cities';
import { logger } from '../utils/logger';
import { isJunkStation, isNumericOnlySlug } from './junk-station-rules';
import { matchesVerifiedLegacyStationTarget, verifiedLegacyStationAliases } from './verified-legacy-station-alias';

/**
 * Mirrors the `generateSlug()` used in PrecomputedCitiesService and the
 * region/country/city route handlers (lowercase, non-alnum → `-`,
 * collapse runs, trim leading/trailing `-`). Keeping this byte-identical
 * is what lets the fallback set match the URL slug a visitor types.
 */
function slugifyCity(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '-')
    .replace(/--+/g, '-')
    .replace(/^-|-$/g, '');
}

let stationSlugs: Set<string> = new Set();
let genreSlugs: Set<string> = new Set();
let countrySlugs: Set<string> = new Set();
let citySlugsByCountry: Map<string, Set<string>> = new Map();
// Alias slug → { canonical slug, junk bit }. Populated by
// `loadSlugExistence` from the same `Station.find(... slugAliases ...)`
// query that fills `stationSlugs`. Used by `urlRedirectMiddleware` to
// collapse the slug-alias 301 INTO the existing single canonicalization
// hop — without this map, an old-slug request would 301 once in the
// middleware (lang/segment fixes) and then 301 a second time in the SSR
// `seo-renderer` after a per-request `Station.findOne({slugAliases})`
// lookup.
//
// `junk` is precomputed via `isJunkStation()` (or the doc's `noIndex`
// flag) so the middleware can SKIP the alias-301 when the canonical
// target is junk — those URLs must serve 410 Gone via the SSR alias
// branch, not 301. Without this gate the middleware would silently
// reverse the SSR's deindex strategy. All slugs lowercased.
interface AliasInfo { canonical: string; junk: boolean; stationId?: unknown; redirectToSlug?: string; }
let stationAliasToCanonical: Map<string, AliasInfo> = new Map();
// Exact destinations safe for the legacy-locale shortcut. This is derived in
// the existing refresh, never by a new request-time catalog query.
let redirectableStationSlugs: Set<string> = new Set();
let ready = false;

export function isSlugExistenceReady(): boolean {
  return ready;
}

export function hasStationSlug(slug: string): boolean {
  return stationSlugs.has(slug);
}

/**
 * Returns the canonical station slug for a given alias slug, or `null`
 * when:
 *   - `aliasSlug` is not a known alias (or IS already the canonical), OR
 *   - the canonical target is junk / `noIndex:true`. In the junk case
 *     the caller must NOT 301 to the canonical (which would consolidate
 *     ranking onto a deindexed URL). Falling through to the SSR
 *     `seo-renderer` alias branch is the correct behavior — that branch
 *     serves 410 Gone for the original alias URL.
 * Lookup is O(1) and runs entirely in-memory.
 */
export function getCanonicalStationSlug(aliasSlug: string): string | null {
  if (!aliasSlug) return null;
  const lower = aliasSlug.toLowerCase();
  const info = stationAliasToCanonical.get(lower);
  if (!info) return null;
  if (info.canonical === aliasSlug.toLowerCase()) return null;
  if (info.junk) return null;
  return info.canonical;
}

/** An existing, non-excluded exact identity or its verified cached alias.
 * Unlike getCanonicalStationSlug, a canonical input returns itself. Numeric
 * noindex pages, explicit redirects and unknown/excluded records stay with SSR
 * so this optimization cannot change their status or infer a replacement. */
export function getRedirectableStationSlug(identifier: string): string | null {
  if (!ready || !identifier) return null;
  const lower = identifier.toLowerCase();
  if (redirectableStationSlugs.has(lower)) return lower;
  const alias = stationAliasToCanonical.get(lower);
  if (!alias || alias.junk || alias.redirectToSlug || !redirectableStationSlugs.has(alias.canonical)) return null;
  return alias.canonical;
}

export function hasGenreSlug(slug: string): boolean {
  return genreSlugs.has(slug);
}

export function hasCountrySlug(slug: string): boolean {
  return countrySlugs.has(slug);
}

/**
 * Returns true when `citySlug` is a known city under `countrySlugValue`.
 * Both slugs must be lowercased URL slugs (no leading slash). Returns
 * false when the country is unknown or has no precomputed city set —
 * callers should also gate on `isSlugExistenceReady()` so a cold start
 * doesn't false-404 valid pages.
 */
export function hasCitySlug(countrySlugValue: string, citySlug: string): boolean {
  const cities = citySlugsByCountry.get(countrySlugValue);
  return cities ? cities.has(citySlug) : false;
}

/**
 * True when we have *any* city data for the given country slug. Used to
 * skip the city existence gate for countries we don't precompute cities
 * for (would otherwise false-404 valid city URLs in those countries).
 */
export function hasCityDataForCountry(countrySlugValue: string): boolean {
  const cities = citySlugsByCountry.get(countrySlugValue);
  return !!cities && cities.size > 0;
}

export async function loadSlugExistence(): Promise<void> {
  try {
    const [stationDocs, genreDocs, countryDocs, distinctStationCountries] = await Promise.all([
      pgStationSlugRows(),
      pgSeoGenres(),
      pgSlugCountryNames(),
      pgCatalog().groupCount('country').then(rows=>rows.map(row=>row._id).filter((value):value is string=>typeof value==='string'&&value.length>0)),
    ]);

    const nextStations = new Set<string>();
    const nextAliasMap = new Map<string, AliasInfo>();
    // Keep multi-owner keys out of both redirect shortcuts until the next
    // complete refresh. They remain known URLs so SSR can check the database.
    const sharedAliases = new Set<string>();
    const nextRedirectableStations = new Set<string>();
    const repairTargets = new Set(verifiedLegacyStationAliases.map(([, target]) => target));
    const nextRepairTargets = new Map<string, AliasInfo>();
    let junkAliasCount = 0;
    type StationLite = {
      stationPageMode?: string;
      _id?: unknown;
      redirectToSlug?: string;
      slug?: string;
      slugAliases?: string[];
      noIndex?: boolean;
      name?: string;
      url?: string;
      lastCheckOk?: boolean;
      lastCheckOkTime?: Date | string | null;
      lastCheckTime?: Date | string | null;
    };
    for (const doc of stationDocs as StationLite[]) {
      const canonical = doc.slug ? doc.slug.toLowerCase() : '';
      if (canonical) nextStations.add(canonical);
      const isJunk = doc.noIndex === true || isJunkStation(doc);
      if (canonical && !isJunk && !doc.redirectToSlug && !isNumericOnlySlug(canonical)) {
        nextRedirectableStations.add(canonical);
      }
      const info = { canonical, junk: isJunk, stationId: doc._id, redirectToSlug: doc.redirectToSlug };
      if (repairTargets.has(canonical)) nextRepairTargets.set(canonical, info);
      if (Array.isArray(doc.slugAliases) && canonical) {
        // Compute junk ONCE per station, not per alias — same canonical
        // target is shared across all of its aliases.
        for (const a of doc.slugAliases) {
          if (!a) continue;
          const aliasLower = a.toLowerCase();
          nextStations.add(aliasLower);
          // Only store entries where the alias actually differs from the
          // canonical — saves memory and short-circuits the no-op case.
          if (aliasLower === canonical || sharedAliases.has(aliasLower)) continue;
          const previous = nextAliasMap.get(aliasLower);
          if (previous) {
            if (previous.canonical !== canonical) {
              sharedAliases.add(aliasLower);
              nextAliasMap.delete(aliasLower);
              if (previous.junk) junkAliasCount--;
            }
            continue;
          }
          nextAliasMap.set(aliasLower, info);
          if (isJunk) junkAliasCount++;
        }
      } else if (Array.isArray(doc.slugAliases)) {
        for (const a of doc.slugAliases) {
          if (a) nextStations.add(a.toLowerCase());
        }
      }
    }

    // A real slug can also survive in a different record's old slugAliases.
    // Exact identity must win, just as it does in PostgreSQL/SSR lookups; e.g.
    // Russian smooth-1 must not redirect to the unrelated Uganda smooth row.
    // Prune only the derived cache after ALL rows are read (order-independent).
    // Do not delete stored aliases or add any database work to the hot path.
    for (const doc of stationDocs as StationLite[]) {
      if (!doc.slug) continue;
      const canonical = doc.slug.toLowerCase();
      if (nextAliasMap.get(canonical)?.junk) junkAliasCount--;
      nextAliasMap.delete(canonical);
    }

    // Resolve the finite historical allowlist only at refresh time. Real current
    // slugs/aliases win; canonical targets and persisted alias targets share the
    // same ID and junk guards. Snapshot targets before adding repairs so these
    // cannot chain, recurse, or create a destination for a missing catalog row.
    const repairs = verifiedLegacyStationAliases.map(([legacy, target]) => ({
      legacy, info: nextRepairTargets.get(target) || nextAliasMap.get(target),
    }));
    for (const { legacy, info } of repairs) {
      if (nextStations.has(legacy) || !info || info.canonical === legacy
          || !matchesVerifiedLegacyStationTarget(legacy, info.stationId, info.redirectToSlug)) continue;
      nextStations.add(legacy);
      nextAliasMap.set(legacy, info);
      if (info.junk) junkAliasCount++;
    }

    const nextGenres = new Set<string>();
    for (const doc of genreDocs as Array<{ slug?: string }>) {
      if (doc.slug) nextGenres.add(doc.slug.toLowerCase());
    }

    const nextCountries = new Set<string>();
    // 1. Static canonical map — covers every country we generate region URLs for.
    for (const name of Object.keys(COUNTRY_TO_REGION_SLUG)) {
      const slug = countrySlug(name);
      if (slug) nextCountries.add(slug);
    }
    for (const doc of countryDocs as Array<{ name?: string }>) {
      if (doc.name) {
        const slug = countrySlug(doc.name);
        if (slug) nextCountries.add(slug);
      }
    }
    // 3. Every distinct station.country (canonicalized via alias map first
    // so e.g. "Türkiye" → "Turkey" → "turkey" matches the URL slug).
    for (const raw of distinctStationCountries) {
      const slug = countrySlug(canonicalizeCountry(raw));
      if (slug) nextCountries.add(slug);
    }

    // Per-country city slug sets — sourced from PrecomputedCitiesService
    // so a city URL is "valid" iff the cities listing actually shows it
    // (the same `generateSlug()` is applied so URL/slug stay in sync).
    const nextCities = new Map<string, Set<string>>();
    const supportedCountries = PrecomputedCitiesService.getSupportedCountries();
    for (const countryName of supportedCountries) {
      try {
        const data = await PrecomputedCitiesService.getCitiesForCountry(countryName);
        if (!data?.cities?.length) continue;
        const set = new Set<string>();
        for (const c of data.cities) {
          if (c.slug) set.add(c.slug.toLowerCase());
        }
        if (set.size > 0) {
          nextCities.set(countrySlug(countryName), set);
        }
      } catch (cityErr: any) {
        logger.log(
          `⚠️ SLUG-EXISTENCE: city precompute failed for ${countryName} (${cityErr?.message || cityErr})`,
        );
      }
    }

    // Task #363: backfill city sets for countries outside the
    // hardcoded `COUNTRY_CITIES` list using distinct station.state
    // values. One aggregation, runs on the existing 6h refresh — no
    // per-request DB cost. Only fills in country slugs we haven't
    // already populated above so the tighter precomputed sets win
    // for the supported countries.
    let fallbackCountries = 0;
    let fallbackCities = 0;
    const fallbackSets = new Map<string, Set<string>>();
    try {
      const stateRows = await pgSlugCountryStates();

      for (const row of stateRows) {
        const cSlug = countrySlug(canonicalizeCountry(row._id.country));
        if (!cSlug) continue;
        // Don't override the precomputed (tight) set for supported
        // countries — those already cover the URLs we render.
        if (nextCities.has(cSlug)) continue;
        const stateSlug = slugifyCity(row._id.state);
        if (!stateSlug) continue;
        let set = fallbackSets.get(cSlug);
        if (!set) {
          set = new Set<string>();
          fallbackSets.set(cSlug, set);
        }
        if (!set.has(stateSlug)) {
          set.add(stateSlug);
          fallbackCities++;
        }
      }
      for (const [cSlug, set] of fallbackSets) {
        if (set.size === 0) continue;
        nextCities.set(cSlug, set);
        fallbackCountries++;
      }
    } catch (fallbackErr: any) {
      logger.log(
        `⚠️ SLUG-EXISTENCE: city fallback aggregation failed (${fallbackErr?.message || fallbackErr})`,
      );
    }

    stationSlugs = nextStations;
    stationAliasToCanonical = nextAliasMap;
    redirectableStationSlugs = nextRedirectableStations;
    genreSlugs = nextGenres;
    countrySlugs = nextCountries;
    citySlugsByCountry = nextCities;
    ready = true;
    const cityTotal = Array.from(nextCities.values()).reduce((n, s) => n + s.size, 0);
    logger.log(
      `🗂️ SLUG-EXISTENCE: loaded ${nextStations.size} station slugs (${nextAliasMap.size} aliases incl. ${junkAliasCount} junk-canonical), ${nextGenres.size} genre slugs, ${nextCountries.size} country slugs, ${cityTotal} city slugs across ${nextCities.size} countries (incl. ${fallbackCities} fallback cities across ${fallbackCountries} countries from station.state)`,
    );
  } catch (err: any) {
    logger.log(`⚠️ SLUG-EXISTENCE: load failed (${err?.message || err}) — keeping previous sets`);
  }
}

/**
 * Start a periodic refresh in the background. Returns the timer handle
 * so callers can clear it during shutdown if they want.
 */
export function startSlugExistenceRefresh(intervalMs = 6 * 60 * 60 * 1000) {
  const timer = setInterval(() => {
    loadSlugExistence().catch(() => {});
  }, intervalMs);
  // Don't keep the event loop alive solely for this refresh.
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}
