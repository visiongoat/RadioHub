import { Request, Response, NextFunction } from 'express';
import { URL_TRANSLATIONS, normalizeUrlForLanguage, GLOBAL_REVERSE_URL_TRANSLATIONS } from '@workspace/seo-shared/url-translations';
import { SEO_LANGUAGES, COUNTRY_TO_LANGUAGE, ACTIVE_SITEMAP_LANGUAGES, getRetiredLocaleFromPath } from '@workspace/seo-shared/seo-config';
import { getPreferredLanguageCookie } from '@workspace/seo-shared/language-preference';
import { logger } from './utils/logger';
import { performanceCache } from './performance-cache';
import { getCanonicalStationSlug, isSlugExistenceReady } from './seo/slug-existence';
import { AZ_KEY_RE } from './seo/az-station-index';
import { buildLocalizedUrl } from './seo/url-helpers';
import { markSeoTemporarilyUnavailable } from './seo/temporary-unavailable';
import { sendJunkGone } from './seo/send-junk-gone';

/**
 * 301 Redirect Middleware for Translated URL Patterns (single-hop edition)
 *
 * Implements permanent redirects from old URL patterns (e.g., /de/station/xyz)
 * to new translated patterns (e.g., /de/sender/xyz) for all 57 languages, AND
 * collapses every applicable transformation into ONE 301 so we never produce
 * a redirect chain.
 *
 * Previously every transformation (duplicate-slash, ?lang=xx → prefix,
 * lowercase, bare-known-route prefix, cross-language segment normalization,
 * old-English path → translated path) was an `if {…; res.redirect(301); return}`
 * block. A request like `/AF/STATION/mangoradio/` chained through 3 redirects
 * (trailing-slash strip → lowercase → cross-lang) which Semrush flagged as a
 * "redirect chain". This middleware now computes the final canonical path in
 * memory and emits a single 301.
 *
 * Uses database translations (performanceCache) first, then fallback to static
 * translations. The DB call is cached and protected by a 2s timeout so a stalled
 * cache cannot hang the request.
 */

/**
 * Normalize a single URL path segment so it is a fixed point under
 * RFC 3986 §6.2.2.1 ("Percent-Encoding Normalization"):
 *   • ASCII letters A-Z → a-z (case-insensitive matching for our routes)
 *   • Percent-encoded triplets `%xx` → uppercase hex `%XX`
 *
 * Returning a fixed point is the whole reason this exists. If we lowercase
 * the entire segment (including the hex inside `%XX`), conformant HTTP
 * clients re-uppercase the hex on the next request and we 301 forever.
 * See the comment on Step 2 in the middleware below for the full story.
 */
function normalizeSegmentCase(segment: string): string {
  return segment.replace(
    /%[0-9a-fA-F]{2}|[A-Z]/g,
    (m) => (m.length === 1 ? m.toLowerCase() : m.toUpperCase()),
  );
}

function recoverEncodedRouteSegment(segment: string): string | undefined {
  if (!/%25/i.test(segment)) return;
  let decoded = segment;
  for (let depth = 0; depth < 3; depth++) {
    try { decoded = decodeURIComponent(decoded); } catch { return; }
    // Only known route names may be decoded repeatedly, never station slugs,
    // encoded separators, arbitrary input or API/auth payloads.
    if (GLOBAL_REVERSE_URL_TRANSLATIONS.has(decoded)) return decoded;
    if (!decoded.includes('%')) return;
  }
  return undefined;
}

// Old English path segments that need redirects
const OLD_ENGLISH_PATHS = [
  'station',
  'stations',
  'radios',
  'regions',
  'genres',
  'discover',
  'favorites',
  'trending',
  'about',
  'contact',
  'privacy-policy',
  'terms-and-conditions',
  'feedback',
  'profile',
  'settings',
  'notifications',
  'login',
  'signup',
  'forgot-password',
  'change-password',
  'request-station',
  'recommendations',
  'users',
  'pages',
  'applications',
  'album',
  'artist',
  'song',
  'records',
];

const KNOWN_BARE_ROUTES = new Set<string>([
  'blog',
  'radios', 'genres', 'station', 'stations', 'regions', 'discover',
  'favorites', 'trending', 'about', 'contact', 'privacy-policy',
  'terms-and-conditions', 'feedback', 'profile', 'settings', 'notifications',
  'login', 'signup', 'forgot-password', 'change-password', 'request-station',
  'recommendations', 'users', 'pages', 'applications', 'album', 'artist',
  'song', 'records', 'tv',
]);

const BOT_UA_RE = /googlebot|bingbot|yandexbot|baiduspider|duckduckbot|applebot/;

// =====================================================================
// STATION-DETAIL CANONICAL ALIAS MAP
// =====================================================================
// Each language has up to 3 URL synonyms for the station-detail segment:
//   • singular  (station: 'stazione')   ← canonical for /lang/X/slug
//   • plural    (stations: 'stazioni')
//   • radios    (radios: 'radio')
// Without normalization Google sees /it/stazione/X, /it/stazioni/X and
// /it/radio/X as three distinct URLs serving the same page (Semrush flags
// these as "duplicate title" entries). We pick the singular form as the
// canonical detail URL and 301 the other two to it.
//
// Only applied to 3-segment paths (/lang/X/slug). 2-segment paths
// (/lang/X — listing pages) stay as-is because the SPA already routes
// /lang/{radios-translated} as the dedicated listing page in some
// languages.
// =====================================================================
const STATION_DETAIL_ALIASES = new Map<string, { canonical: string; aliases: Set<string> }>();
(function buildStationDetailAliases() {
  for (const [lang, tr] of Object.entries(URL_TRANSLATIONS)) {
    const canonical = tr.station;
    if (!canonical) continue;
    const aliases = new Set<string>();
    if (tr.stations && tr.stations !== canonical) aliases.add(tr.stations);
    if (tr.radios && tr.radios !== canonical) aliases.add(tr.radios);
    if (aliases.size > 0) {
      STATION_DETAIL_ALIASES.set(lang, { canonical, aliases });
    }
  }
  // English is not in URL_TRANSLATIONS (it is the source language) but
  // has the same three-way duplicate (/en/station/X, /en/stations/X,
  // /en/radios/X) — hardcode it.
  STATION_DETAIL_ALIASES.set('en', {
    canonical: 'station',
    aliases: new Set(['stations', 'radios']),
  });
})();

// =====================================================================
// STATION-LIST CANONICAL ALIAS MAP
// =====================================================================
// Listing-page counterpart of the detail-page collapse above.
// Same URL synonyms collapsed at the 2-segment listing level (/lang/{seg}).
//
// 2026-05-15 v11 FLIP: canonical is now URL_TRANSLATIONS[lang].stations
// (was .radios). Reason:
//   - sitemap-main-{lang}.xml emits /lang/{stations-translated} (e.g.
//     /tr/istasyonlar, /de/sender, /es/estaciones — see
//     seo-sitemap-routes.ts line 1189 mainPages = ['/stations', ...]).
//   - The previous canonical (radios slug) caused every sitemap URL to
//     be 301'd to a different URL → "Submitted URL is a redirect" GSC
//     warnings + Google would not index the sitemap entries.
// Now the canonical matches what the sitemap submits, and the radios /
// station / stations synonyms 301 INTO the canonical.
//
// NATURAL-LANGUAGE ALIASES (USER_TYPED_LIST_ALIASES below) cover plurals
// users actually type but that are NOT in URL_TRANSLATIONS — e.g. a
// Turkish user types `/tr/radyolar` (natural plural), not `/tr/radyo`
// (the singular radios slug). Without this map those URLs hit the
// slug-shape 404 gate.
// =====================================================================

// User-typed plurals / Cyrillic equivalents that aren't in URL_TRANSLATIONS
// but that real visitors type by hand. All entries 301 to the canonical
// listing URL for that language.
const USER_TYPED_LIST_ALIASES: Record<string, string[]> = {
  tr: ['radyolar', 'radyoları', 'radyolari'], // Turkish plural of radyo
  az: ['radiolar', 'radiolari'],              // Azerbaijani plural
  ro: ['radiouri', 'radioul'],                 // Romanian plural & def
  bg: ['радио', 'радиостанции'],               // Bulgarian Cyrillic
  ru: ['радио', 'радиостанции'],               // Russian Cyrillic
  sr: ['радио', 'радио-станице'],              // Serbian Cyrillic
  uk: ['радіостанції'],                         // Ukrainian extra
  he: ['רדיו', 'תחנות-רדיו'],                  // Hebrew natural
  hi: ['रेडियो', 'रेडियो-स्टेशन'],              // Hindi Devanagari
  fa: ['رادیو', 'ایستگاه-رادیو'],              // Persian
  ja: ['ラジオ局', 'ラジオステーション'],        // Japanese variants
  ko: ['라디오방송', '라디오-스테이션'],         // Korean variants
  zh: ['广播', '广播电台', '电台广播'],         // Chinese variants
  th: ['สถานีวิทยุ', 'วิทยุออนไลน์'],          // Thai variants
  ar: ['راديو', 'محطات-إذاعية'],               // Arabic
  nl: ['radios'],                              // Dutch English fallback
  pl: ['radio'],                               // Polish singular fallback
  sk: ['radia'],                               // Slovak plural fallback
};

const STATION_LIST_ALIASES = new Map<string, { canonical: string; aliases: Set<string> }>();
(function buildStationListAliases() {
  for (const [lang, tr] of Object.entries(URL_TRANSLATIONS)) {
    const canonical = tr.stations;
    if (!canonical) continue;
    const aliases = new Set<string>();
    if (tr.station && tr.station !== canonical) aliases.add(tr.station);
    if (tr.radios && tr.radios !== canonical) aliases.add(tr.radios);
    for (const extra of USER_TYPED_LIST_ALIASES[lang] || []) {
      if (extra && extra !== canonical) aliases.add(extra);
    }
    if (aliases.size > 0) {
      STATION_LIST_ALIASES.set(lang, { canonical, aliases });
    }
  }
  STATION_LIST_ALIASES.set('en', {
    canonical: 'stations',
    aliases: new Set(['station', 'radios', 'radio']),
  });
})();

function detectLanguageFromRequest(req: Request): string {
  // Country filters/IP geolocation are not language preferences. Express's
  // language negotiation respects regional tags, quality weights and q=0.
  const saved = getPreferredLanguageCookie(req.headers.cookie || '');
  if (saved) return saved;
  return req.acceptsLanguages(...ACTIVE_SITEMAP_LANGUAGES) || 'en';
}

export async function urlRedirectMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const urlPath = req.path;
  if (/^\/pay\/?$/.test(urlPath)) return next();
  // Editor language belongs to the selected template, not the public
  // document language. Do not translate admin deep links on reload.
  if (urlPath === '/admin' || urlPath.startsWith('/admin/')) return next();

  // Skip static assets, API routes, and special paths
  if (
    urlPath.startsWith('/api/') ||
    urlPath.startsWith('/src/') ||
    urlPath.startsWith('/node_modules/') ||
    urlPath.startsWith('/@') ||
    urlPath.startsWith('/assets/') ||
    urlPath.startsWith('/public/') ||
    urlPath.includes('.') // Skip files with extensions
  ) {
    return next();
  }

  // Resolve known retired editions as English in SSR and the client, without
  // changing their address or applying warm-cache station alias shortcuts.
  if ((req.method === 'GET' || req.method === 'HEAD') && getRetiredLocaleFromPath(urlPath)) return next();

  const originalUrl = req.originalUrl;
  const origQIdx = originalUrl.indexOf('?');
  const originalQueryString = origQIdx >= 0 ? originalUrl.substring(origQIdx) : '';

  let cachedDbTranslations: Map<string, string> | null = null;
  const getDbTranslations = async (): Promise<Map<string, string>> => {
    if (cachedDbTranslations !== null) return cachedDbTranslations;
    try {
      cachedDbTranslations = await Promise.race([
        performanceCache.getUrlTranslations(),
        new Promise<Map<string, string>>((_, reject) =>
          setTimeout(() => reject(new Error('translation-cache-timeout')), 2000),
        ),
      ]);
    } catch {
      cachedDbTranslations = new Map();
    }
    return cachedDbTranslations;
  };

  // ===============================================================
  // SINGLE-PASS CANONICALIZATION
  // Build the final canonical (path, queryString) by applying every
  // applicable transform to in-memory copies. At the end, if anything
  // changed we emit ONE 301 to the final destination.
  // ===============================================================

  // Working copies
  let segments = urlPath.split('/').filter(Boolean);
  let queryString = originalQueryString;

  // ---- Step 1: ?lang=xx → /xx/<path>, strip lang param ----
  // Done before lowercase so we can detect & strip an existing
  // lang/country prefix in any case.
  const langQuery = typeof req.query.lang === 'string' ? req.query.lang.toLowerCase() : '';
  if (langQuery && /^[a-z]{2}$/.test(langQuery) &&
      SEO_LANGUAGES.some(l => l.code === langQuery && l.enabled)) {
    const first = segments[0]?.toLowerCase();
    const isLangPrefix = first && first.length === 2 &&
      (SEO_LANGUAGES.some(l => l.code === first) || COUNTRY_TO_LANGUAGE[first]);
    if (isLangPrefix) segments.shift();
    segments.unshift(langQuery);

    if (origQIdx >= 0) {
      const params = new URLSearchParams(originalUrl.slice(origQIdx + 1));
      params.delete('lang');
      const remaining = params.toString();
      queryString = remaining ? '?' + remaining : '';
    }
  }

  let recoveredRouteEncoding = false;
  if ((req.method === 'GET' || req.method === 'HEAD') && segments.length >= 2
      && SEO_LANGUAGES.some(language => language.enabled && language.code === segments[0].toLowerCase())) {
    const recovered = recoverEncodedRouteSegment(segments[1]);
    if (recovered) {
      segments[1] = recovered;
      recoveredRouteEncoding = true;
    }
  }

  // ---- Step 2: lowercase ASCII letters per segment, normalize percent-hex to UPPER ----
  // /EN/Stations and /en/Stations both canonicalize to /en/stations.
  // Slug-case mismatches (/tr/istasyon/ABC) are normalized here too.
  //
  // 2026-05-15 BUGFIX (Semrush "7,694 redirect loops"):
  //   Previously this called `segments[i].toLowerCase()` on percent-encoded
  //   segments such as `pogoji-in-do%C4%8Dila`. That lowercased the
  //   percent-hex (`%C4%8D` → `%c4%8d`) and emitted a 301. Conformant HTTP
  //   clients (Semrush, Googlebot, etc.) re-normalize percent-encoded
  //   triplets to UPPERCASE hex per RFC 3986 §6.2.2.1 before re-requesting,
  //   producing `%C4%8D` again — the server 301'd back to lowercase, and
  //   the client uppercased again, ad infinitum. Result: every URL with a
  //   non-ASCII slug (Cyrillic, Arabic, Thai, Korean, CJK, Slovenian č,
  //   Czech í, etc.) was a permanent redirect ping-pong = 7+ loop in the
  //   crawl report and 0 link equity flowing through.
  //
  //   Fix: only lowercase ASCII A-Z; uppercase any %xx triplets so we
  //   match the client's RFC 3986 normalization. The path is now a
  //   fixed point — no client can produce a different normalized form.
  for (let i = 0; i < segments.length; i++) {
    const normalized = normalizeSegmentCase(segments[i]);
    if (normalized !== segments[i]) segments[i] = normalized;
  }

  // ---- Step 3: only root negotiates language; localized URLs stay stable. ----
  if (segments.length === 0) {
    // Neither a user's preference nor the bot branch may be cached for another
    // visitor. Keep the existing deterministic bot destination.
    res.setHeader('Cache-Control', 'private, no-store');
    res.vary('Cookie');
    res.vary('Accept-Language');
    res.vary('User-Agent');
    const userAgent = (req.headers['user-agent'] || '').toLowerCase();
    if (BOT_UA_RE.test(userAgent)) {
      logger.log(`🔀 SEO 301: / → /en (bot canonical)`);
      res.redirect(301, `/en${queryString}`);
      return;
    }
    const detectedLang = detectLanguageFromRequest(req);
    logger.log(`🔀 SEO 302: / → /${detectedLang} (preferred language)`);
    res.redirect(302, `/${detectedLang}${queryString}`);
    return;
  }

  const firstSegment = segments[0];
  const isLanguageCode = SEO_LANGUAGES.some(lang => lang.code === firstSegment);
  const isCountryCode = firstSegment.length === 2 && !!COUNTRY_TO_LANGUAGE[firstSegment];

  // ---- Step 4: bare known route → /en/{translated}/{rest} ----
  // CRITICAL: 301 destination MUST be deterministic (not geo-dependent).
  // Browsers and CDNs cache 301s permanently; sending German users to
  // /de/sender and English users to /en/radios for the same /stations URL
  // would poison cross-user cache. Bare known routes ALWAYS go to /en/...,
  // and the user-facing language switcher handles preferred language
  // afterward (with a cookie). Only the root `/` negotiates language because it
  // has no path content to canonicalize.
  if (!isLanguageCode && !isCountryCode && KNOWN_BARE_ROUTES.has(firstSegment)) {
    const db = await getDbTranslations();
    const translated = db.get(`en:${firstSegment}`)
      || URL_TRANSLATIONS.en?.[firstSegment]
      || firstSegment;
    segments[0] = translated;
    segments.unshift('en');
    // /en/{englishTranslation}/... is already canonical — no further
    // cross-lang or old-EN-path transformations apply (English URL
    // segments are themselves the canonical English form).
  } else if ((isLanguageCode || isCountryCode) && segments.length >= 2) {
    // ---- Step 5: cross-lang OR old-EN-path normalization on segments[1] ----
    // These two are mutually exclusive (a segment cannot be both a
    // foreign-language URL token AND an unmapped English URL token).
    const lang = isLanguageCode ? firstSegment : COUNTRY_TO_LANGUAGE[firstSegment];
    const secondSegment = segments[1];

    // 5a. Cross-language: /de/istasyon/x → /de/sender/x
    const globalMapping = GLOBAL_REVERSE_URL_TRANSLATIONS.get(secondSegment);
    if (globalMapping) {
      const { english: englishSegment } = globalMapping;
      const db = await getDbTranslations();
      const correctTranslation = db.get(`${lang}:${englishSegment}`)
        || URL_TRANSLATIONS[lang]?.[englishSegment]
        || englishSegment;
      if (secondSegment !== correctTranslation) {
        segments[1] = correctTranslation;
      }
    } else if (OLD_ENGLISH_PATHS.includes(secondSegment)) {
      // 5b. Old English path in a non-English URL: /tr/station/x → /tr/istasyon/x
      const db = await getDbTranslations();
      const translatedPath = db.get(`${lang}:${secondSegment}`)
        || URL_TRANSLATIONS[lang]?.[secondSegment];
      if (translatedPath && translatedPath !== secondSegment) {
        segments[1] = translatedPath;
      }
    }

    // ---- Step 6: station-detail synonym collapse ----
    // After steps 5a/5b have normalized to the language's translation,
    // some languages still have multiple synonyms for the detail segment
    // (e.g. Italian stazione/stazioni/radio). Collapse to the canonical
    // singular so /it/stazioni/X, /it/radio/X, /it/stations/X all reach
    // /it/stazione/X in this single pass.
    // Only applies to 3+ segment paths (detail pages with a slug).
    if (segments.length === 3 && AZ_KEY_RE.test(segments[2])) {
      // A-Z index exemption (Task #11, 2026-07-03): /lang/{station-word}/{a-z|0-9}
      // is the letter-index LISTING page, not a station-detail URL. Its
      // canonical middle segment is the LIST form (plural — same segment the
      // sitemap emits for /stations), so /en/station/a, /en/radios/a and
      // /tr/istasyon/m all 301 to /en/stations/a, /tr/istasyonlar/m instead
      // of being collapsed onto the detail singular (which would render a
      // station-not-found page for the "slug" `a`).
      const listInfo = STATION_LIST_ALIASES.get(lang);
      const db = await getDbTranslations();
      const listAliases = new Set<string>(listInfo?.aliases);
      for (const key of ['station', 'stations', 'radios']) {
        listAliases.add(key);
        const seeded = URL_TRANSLATIONS[lang]?.[key];
        const configured = db.get(`${lang}:${key}`);
        if (seeded) listAliases.add(seeded);
        if (configured) listAliases.add(configured);
      }
      if (listAliases.has(secondSegment) || listAliases.has(segments[1])) {
        // Match the sitemap and base-list branch below. In Arabic, step 5
        // resolves seed mahtat via radios to DB radiohat, which the seed-only
        // alias set did not recognize: every advertised A-Z URL became a
        // noindex SPA shell instead of the native station directory.
        segments[1] = db.get(`${lang}:stations`) || URL_TRANSLATIONS[lang]?.stations || 'stations';
      }
    } else if (segments.length >= 3) {
      const aliasInfo = STATION_DETAIL_ALIASES.get(lang);
      if (aliasInfo && aliasInfo.aliases.has(segments[1])) {
        segments[1] = aliasInfo.canonical;
      }
    }

    // ---- Step 7: station-list synonym collapse ----
    // The sitemap/SSR catalog uses `stations`, not the first global reverse
    // match for a synonym. Arabic's static `radios` and `stations` both map to
    // mahtat, but its DB `radios` is radiohat: step 5 alone used to redirect the
    // valid catalog to an unrecognized SPA shell. Keep DB aliases reachable
    // while selecting the DB `stations` canonical, exactly like the sitemap.
    else if (segments.length === 2) {
      const db = await getDbTranslations();
      const listInfo = STATION_LIST_ALIASES.get(lang);
      const listAliases = new Set<string>(listInfo?.aliases);
      for (const key of ['station', 'stations', 'radios']) {
        listAliases.add(key);
        const seeded = URL_TRANSLATIONS[lang]?.[key];
        const configured = db.get(`${lang}:${key}`);
        if (seeded) listAliases.add(seeded);
        if (configured) listAliases.add(configured);
      }
      if (listAliases.has(secondSegment) || listAliases.has(segments[1])) {
        segments[1] = db.get(`${lang}:stations`) || URL_TRANSLATIONS[lang]?.stations || 'stations';
      }
    }
  }

  // ---- Step 8: slug-alias collapse (folds the SSR slug-alias 301
  //              into this same hop so old-slug URLs no longer chain
  //              middleware-301 → seo-renderer-301). ----
  // Only applies to 3-segment station-detail paths AFTER step 6 has
  // canonicalized segments[1] to the language's "station" form. The
  // alias map is populated by `loadSlugExistence` from the same
  // Station collection scan that powers the slug-shape 404 gate, so
  // there is no extra DB cost on the request path.
  //
  // Architect-fix notes (2026-05-13):
  //   • Language is RECOMPUTED from the post-Step-4 segments[0] so a
  //     bare `/station/<alias>` (which Step 4 just rewrote to
  //     `/en/station/<alias>`) also gets the alias collapse — without
  //     this it stayed a 2-hop chain.
  //   • `getCanonicalStationSlug` returns null when the canonical
  //     target is junk (`isJunkStation()` or `noIndex:true`). For
  //     those aliases we DELIBERATELY do not 301 — the SSR alias
  //     branch will serve 410 Gone for the original URL instead, so
  //     ranking is not consolidated onto a deindexed canonical.
  //   • A short-lived `Cache-Control` header (5 min) is set on this
  //     class of 301 to mirror the SSR alias-301 in `index-web.ts`.
  //     Default browser/CDN heuristic for permanent redirects with no
  //     cache header can pin them indefinitely; if an alias is later
  //     removed or its canonical re-mapped, that pin would route
  //     visitors to the wrong URL until the cache evicts.
  let aliasRedirectApplied = false;
  // Some locales use the same token for station details and the A-Z list.
  // A legacy one-letter alias must never consume a reserved directory key.
  if (segments.length === 3 && !AZ_KEY_RE.test(segments[2]) && isSlugExistenceReady()) {
    const currentFirst = segments[0];
    const currentIsLanguageCode = SEO_LANGUAGES.some((l) => l.code === currentFirst);
    const currentIsCountryCode =
      currentFirst.length === 2 && !!COUNTRY_TO_LANGUAGE[currentFirst];
    const lang = currentIsLanguageCode
      ? currentFirst
      : (currentIsCountryCode ? COUNTRY_TO_LANGUAGE[currentFirst] : null);
    if (lang) {
      const canonicalDetailSeg =
        STATION_DETAIL_ALIASES.get(lang)?.canonical
        || URL_TRANSLATIONS[lang]?.station
        || (lang === 'en' ? 'station' : null);
      if (canonicalDetailSeg && segments[1] === canonicalDetailSeg) {
        const canonicalSlug = getCanonicalStationSlug(segments[2]);
        if (canonicalSlug) {
          segments[2] = canonicalSlug;
          aliasRedirectApplied = true;
        }
      }
    }
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && segments.length === 2) {
    const [prefix, route] = segments;
    const language = SEO_LANGUAGES.some(locale => locale.code === prefix) ? prefix : COUNTRY_TO_LANGUAGE[prefix];
    if (language) {
      const configured = (await getDbTranslations()).get(`${language}:request-station`);
      if ([configured, URL_TRANSLATIONS[language]?.['request-station'], 'request-station'].includes(route)) {
        const params = new URLSearchParams(queryString);
        params.set('request-station', '1');
        segments = [prefix];
        queryString = `?${params}`;
        recoveredRouteEncoding = false;
      }
    }
  }

  // ---- Final: compare and emit ONE 301 if anything changed ----
  if (recoveredRouteEncoding) segments[1] = encodeURIComponent(segments[1]);
  const newPath = '/' + segments.join('/');

  // Resolve legacy ID and untranslated /station/ links before issuing a
  // permanent route change. Never point a stale link at a known 410.
  const legacyDetail = /^\/[a-z]{2}\/station\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/i.test(urlPath)
    && !AZ_KEY_RE.test(segments[2]) && !/^[0-9a-f]{24}$/i.test(segments[2]) && !aliasRedirectApplied;
  if ((req.method === 'GET' || req.method === 'HEAD') && newPath !== urlPath
      && segments.length === 3 && (legacyDetail || /^[0-9a-f]{24}$/.test(segments[2]))
      && SEO_LANGUAGES.some(language => language.enabled && language.code === segments[0])) {
    const language = segments[0];
    const db = await getDbTranslations();
    const detail = db.get(`${language}:station`) || URL_TRANSLATIONS[language]?.station || 'station';
    const aliases = STATION_DETAIL_ALIASES.get(language);
    let route: string | undefined;
    try { route = decodeURIComponent(segments[1]); } catch { /* Leave malformed paths to the existing handler. */ }
    if (route && (route === detail || route === aliases?.canonical || aliases?.aliases.has(route))) {
      const normalizedStationPath = buildLocalizedUrl(`/station/${segments[2]}`, language, undefined, db);
      try {
        const { SeoRenderer } = await import('./seo-renderer');
        const data = await new SeoRenderer().renderStaticPage(normalizedStationPath, 'https://themegaradio.com');
        if (data.pageData?.stationDbError) throw new Error('station-identity-unavailable');
        if (legacyDetail && (data.pageData?.stationIsJunk ||
            (data.pageData?.pageType === 'station' && data.pageData?.notFound))) {
          sendJunkGone(res);
          return;
        }
        const destination = data.pageData?.redirectTo;
        if (typeof destination === 'string' && destination.startsWith('/') && !destination.startsWith('//')
            && !/[\\?#\r\n]/.test(destination) && destination !== normalizedStationPath
            && !data.seoTags?.noIndex && !data.pageData?.notFound && !data.pageData?.stationIsJunk) {
          res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
          res.redirect(301, destination + queryString);
          return;
        }
      } catch (error) {
        // A lookup/qualification failure must not become a cached permanent
        // destination. The renderer already bounds concurrency and read time.
        logger.warn('Legacy station redirect temporarily unavailable', error);
        markSeoTemporarilyUnavailable(res);
        res.type('text/plain').send('Temporarily unavailable. Please try again shortly.');
        return;
      }
    }
  }
  if (newPath === urlPath && queryString === originalQueryString) {
    return next();
  }

  const target = newPath + queryString;
  if (aliasRedirectApplied || recoveredRouteEncoding) {
    res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
  }
  logger.log(`🔀 SEO 301: ${originalUrl} → ${target} (single-hop canonicalization${aliasRedirectApplied ? ' + slug-alias' : ''})`);
  res.redirect(301, target);
}
