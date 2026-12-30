import { isSafeStationDetailSlug } from './station-address';
export { isSafeStationDetailSlug };
// SEO Configuration for multilingual support
import { genreDisplayName } from './genreLocalization';
import { buildTemplateDescription } from './station-description-template';
import { getStationPageCopy, getStationInformationCopy, isStationInformationPage } from './station-page-copy';
import { reverseTranslateUrl, resolveRetiredLocalePath, URL_TRANSLATIONS } from './url-translations';
import { buildDirectoryIndexSeo } from './directory-index-seo';
import { normalizePublicStationLogoUrl } from './station-logo-url';
import { buildHomeSeo } from './home-seo-templates';

/**
 * Word-boundary safe truncation for meta descriptions.
 * Sebility / Yandex flag descriptions > 1000 pixels (~150 chars). Default 145 chars
 * keeps us safely under that threshold across Latin & most non-Latin scripts.
 * Cuts at the last space if it falls in the upper 30% of the budget; otherwise hard
 * cuts at maxLen. Trims trailing punctuation/separator characters so we never end
 * with a half word like "Mega Rad" or "60" (the previous substring(0,160) bug).
 */
export function truncateAtWordBoundary(text: string, maxLen: number = 145): string {
  if (!text) return '';
  const trimmed = String(text).trim();
  if (trimmed.length <= maxLen) return trimmed;
  const slice = trimmed.substring(0, maxLen);
  const lastSpace = slice.lastIndexOf(' ');
  const cutAt = lastSpace > maxLen * 0.7 ? lastSpace : maxLen;
  return slice.substring(0, cutAt).replace(/[\s,;:.—–\-]+$/, '');
}

/** Shared presentation limit for HTML, SPA and social cards. Keep stored/admin
 * titles and H1 source text untouched; retain a complete existing brand suffix. */
export function normalizeSeoTitle(raw: unknown, fallback = 'Mega Radio'): string {
  const title = String(raw || '').trim() || fallback;
  if (title.length <= 70) return title;
  const brand = title.match(/\s+\|\s+Mega Radio$/i)?.[0];
  if (brand) return `${truncateAtWordBoundary(title.slice(0, -brand.length), 70 - brand.length)}${brand}`;
  return truncateAtWordBoundary(title, 70);
}

export function normalizeSeoTitleTags<T extends { title?: string; ogTitle?: string; twitterTitle?: string }>(tags: T): T {
  const result = { ...tags };
  for (const key of ['title', 'ogTitle', 'twitterTitle'] as const) {
    if (key in tags) result[key] = normalizeSeoTitle(tags[key], normalizeSeoTitle(tags.title));
  }
  return result;
}

// Lobby heading and navigation use the same label while dictionaries load.
const gameLabels: Record<string, string> = {
  en: 'Games', tr: 'Oyunlar', de: 'Spiele', es: 'Juegos', fr: 'Jeux',
  it: 'Giochi', pt: 'Jogos', ru: 'Игры', ar: 'ألعاب', zh: '游戏',
  ja: 'ゲーム', ko: '게임', hi: 'गेम', he: 'משחקים',
};
export const gamesLabel = (language: string) => gameLabels[language] || gameLabels.en;

export interface SeoLanguage {
  code: string;
  name: string;
  iso: string;
  enabled: boolean;
  isDefault: boolean;
}

// Required translation keys for complete station SEO
// A language must have ALL these keys to be included in station sitemaps
// NOTE: These are the MINIMUM keys currently in the database (v1.0 - 7 keys)
// TODO: Add remaining 8 keys to database, then expand this list progressively
export const REQUIRED_STATION_SEO_KEYS = [
  // Core station metadata (EXISTING in database)
  'default_station_about',      // Base description template
  'from',                        // "from" (location context)
  'genres',                      // "Genres"
  'station_additional_info',     // Closing CTA
  
  // Intent-based keywords (EXISTING in database)
  'live_radio',                  // "live radio"
  'online_radio',                // "online radio"
  'radio_streaming',             // "radio streaming"
] as const;

// Required translation keys for the homepage / browse pages of a language.
// A language must also have ALL of these to qualify for the sitemap. Without
// them, a bare `/sl` or `/da` page renders with English content and trips
// Bing's ContentQuality / NotIndexedAndMayNeedAttention signal.
export const REQUIRED_HOMEPAGE_SEO_KEYS = [
  'hero_worlds_best_radio',          // H1 / page title
  'hero_over_100_countries',         // hero subline (60,000+ stations …)
  'hero_listen_everywhere',          // secondary hero line
  'nav_genres',                      // navigation: genres
  'nav_regions',                     // navigation: regions
  'nav_stations',                    // navigation: all stations
  'popular_genres_title',            // section heading
  'popular_countries_title',         // section heading
] as const;

// Additional SEO keys for progressive enhancement (add to database later)
// When these exist in database for a language, the sitemap will automatically include it
export const OPTIONAL_STATION_SEO_KEYS = [
  'listen_live',                 // "Listen live"
  'free_stream',                 // "Free stream" / "free online"
  'internet_radio',              // "Internet radio"
  'broadcasting_from',           // "Broadcasting from"
  'high_quality_stream',         // "High quality stream"
  'top_rated',                   // "top rated"
  'in_language',                 // "in" (language context)
  'featuring',                   // "Featuring"
] as const;

export const SEO_LANGUAGES: SeoLanguage[] = [
  // Primary languages with translations
  // BCP47 fix (2026-05-08, audit round 7): for languages spoken across many
  // regions we drop the country subtag and emit the bare language code as
  // hreflang. This matches Google's official guidance: "If you don't have
  // a country-specific page, use the language code only" — pinning `en-US`
  // would tell Google our English page is for US users only and exclude
  // GB/IN/AU/CA/etc. from the cluster. Same logic for `es` (LatAm >> ES),
  // `fr` (CA/BE/CH/AF), `de` (AT/CH), `ar` (pan-Arabic), `pt` (BR >> PT).
  { code: 'en', name: 'English', iso: 'en', enabled: true, isDefault: true },
  { code: 'tr', name: 'Türkçe', iso: 'tr-TR', enabled: true, isDefault: false },
  { code: 'es', name: 'Español', iso: 'es', enabled: true, isDefault: false },
  { code: 'fr', name: 'Français', iso: 'fr', enabled: true, isDefault: false },
  { code: 'de', name: 'Deutsch', iso: 'de', enabled: true, isDefault: false },
  { code: 'ar', name: 'العربية', iso: 'ar', enabled: true, isDefault: false },
  
  // Additional European languages
  { code: 'it', name: 'Italiano', iso: 'it-IT', enabled: true, isDefault: false },
  { code: 'pt', name: 'Português', iso: 'pt', enabled: true, isDefault: false },
  { code: 'nl', name: 'Nederlands', iso: 'nl-NL', enabled: true, isDefault: false },
  { code: 'ru', name: 'Русский', iso: 'ru-RU', enabled: true, isDefault: false },
  { code: 'pl', name: 'Polski', iso: 'pl-PL', enabled: true, isDefault: false },
  { code: 'sv', name: 'Svenska', iso: 'sv-SE', enabled: true, isDefault: false },
  { code: 'da', name: 'Dansk', iso: 'da-DK', enabled: true, isDefault: false },
  // Hreflang fix (2026-05-08): Google ignores `no` as a hreflang code
  // (it is not a valid BCP 47 macrolanguage tag for indexing). The URL
  // path stays `/no/` to avoid breaking external backlinks, but the
  // emitted hreflang ISO is `nb-NO` (Norwegian Bokmål) which is the
  // canonical form Google honours.
  { code: 'no', name: 'Norsk', iso: 'nb-NO', enabled: true, isDefault: false },
  { code: 'fi', name: 'Suomi', iso: 'fi-FI', enabled: true, isDefault: false },
  { code: 'el', name: 'Ελληνικά', iso: 'el-GR', enabled: true, isDefault: false },
  { code: 'hu', name: 'Magyar', iso: 'hu-HU', enabled: true, isDefault: false },
  { code: 'cs', name: 'Čeština', iso: 'cs-CZ', enabled: true, isDefault: false },
  { code: 'sk', name: 'Slovenčina', iso: 'sk-SK', enabled: true, isDefault: false },
  { code: 'ro', name: 'Română', iso: 'ro-RO', enabled: true, isDefault: false },
  { code: 'bg', name: 'Български', iso: 'bg-BG', enabled: true, isDefault: false },
  { code: 'hr', name: 'Hrvatski', iso: 'hr-HR', enabled: true, isDefault: false },
  // BCP47 fix: `sr-RS` is ambiguous (Serbian uses both Cyrillic & Latin scripts).
  // Google Search Console merges/loses ambiguous tags. Pin to Cyrillic since
  // the visible language label is in Cyrillic ("Српски").
  { code: 'sr', name: 'Српски', iso: 'sr-Cyrl', enabled: true, isDefault: false },
  { code: 'sl', name: 'Slovenščina', iso: 'sl-SI', enabled: true, isDefault: false },
  { code: 'lv', name: 'Latviešu', iso: 'lv-LV', enabled: true, isDefault: false },
  { code: 'lt', name: 'Lietuvių', iso: 'lt-LT', enabled: true, isDefault: false },
  { code: 'et', name: 'Eesti', iso: 'et-EE', enabled: true, isDefault: false },
  
  // Asian languages
  // BCP47 fix: `zh-CN` is region-specific (mainland China). For a global
  // audience the script subtag `zh-Hans` (Simplified Chinese) is the
  // correct hreflang signal.
  { code: 'zh', name: '中文', iso: 'zh-Hans', enabled: true, isDefault: false },
  { code: 'ja', name: '日本語', iso: 'ja-JP', enabled: true, isDefault: false },
  { code: 'ko', name: '한국어', iso: 'ko-KR', enabled: true, isDefault: false },
  { code: 'hi', name: 'हिन्दी', iso: 'hi-IN', enabled: true, isDefault: false },
  { code: 'th', name: 'ไทย', iso: 'th-TH', enabled: true, isDefault: false },
  { code: 'vi', name: 'Tiếng Việt', iso: 'vi-VN', enabled: true, isDefault: false },
  { code: 'id', name: 'Bahasa Indonesia', iso: 'id-ID', enabled: true, isDefault: false },
  { code: 'ms', name: 'Bahasa Melayu', iso: 'ms-MY', enabled: true, isDefault: false },
  // ISO 639-1 `tl` (Tagalog/Filipino) is the correct hreflang value per
  // Google's hreflang spec which requires ISO 639-1 codes. The URL path
  // stays /tl/ for backlink stability.
  { code: 'tl', name: 'Filipino', iso: 'tl', enabled: true, isDefault: false },
  
  // Other major languages
  { code: 'he', name: 'עברית', iso: 'he-IL', enabled: true, isDefault: false },
  { code: 'fa', name: 'فارسی', iso: 'fa-IR', enabled: true, isDefault: false },
  { code: 'ur', name: 'اردو', iso: 'ur-PK', enabled: true, isDefault: false },
  { code: 'bn', name: 'বাংলা', iso: 'bn-BD', enabled: true, isDefault: false },
  { code: 'ta', name: 'தமிழ்', iso: 'ta-IN', enabled: true, isDefault: false },
  { code: 'te', name: 'తెలుగు', iso: 'te-IN', enabled: true, isDefault: false },
  { code: 'mr', name: 'मराठी', iso: 'mr-IN', enabled: true, isDefault: false },
  { code: 'gu', name: 'ગુજરાતી', iso: 'gu-IN', enabled: true, isDefault: false },
  { code: 'kn', name: 'ಕನ್ನಡ', iso: 'kn-IN', enabled: true, isDefault: false },
  { code: 'ml', name: 'മലയാളം', iso: 'ml-IN', enabled: true, isDefault: false },
  { code: 'pa', name: 'ਪੰਜਾਬੀ', iso: 'pa-IN', enabled: true, isDefault: false },
  { code: 'sw', name: 'Kiswahili', iso: 'sw-KE', enabled: true, isDefault: false },
  { code: 'am', name: 'አማርኛ', iso: 'am-ET', enabled: true, isDefault: false },
  { code: 'zu', name: 'isiZulu', iso: 'zu-ZA', enabled: true, isDefault: false },
  { code: 'af', name: 'Afrikaans', iso: 'af-ZA', enabled: true, isDefault: false },
  
  // Additional languages with DB translations
  { code: 'sq', name: 'Shqip', iso: 'sq-AL', enabled: true, isDefault: false }, // Albanian
  // BCP47 fix: Azerbaijani uses both Latin and Cyrillic scripts; `az-AZ`
  // is ambiguous. The visible label "Azərbaycan" is Latin, so pin script.
  { code: 'az', name: 'Azərbaycan', iso: 'az-Latn', enabled: true, isDefault: false }, // Azerbaijani
  { code: 'hy', name: 'Հայերեն', iso: 'hy-AM', enabled: true, isDefault: false }, // Armenian
  { code: 'so', name: 'Soomaali', iso: 'so-SO', enabled: true, isDefault: false }, // Somali
  { code: 'uk', name: 'Українська', iso: 'uk-UA', enabled: true, isDefault: false }, // Ukrainian
  // BCP47 fix: Bosnian uses both Latin and Cyrillic scripts; pin to Latin
  // since the visible label "Bosanski" is in Latin script (the dominant
  // form in BiH today).
  { code: 'bs', name: 'Bosanski', iso: 'bs-Latn', enabled: true, isDefault: false }, // Bosnian
];

export const DEFAULT_LANGUAGE = SEO_LANGUAGES.find(lang => lang.isDefault)?.code || 'en';

// Sitemap Configuration - Progressive multilingual rollout
// Phase 1: High-priority languages (validated performance, high traffic potential)
// Phase 2: Medium-priority languages (expand after Phase 1 validation)
// Phase 3: All 57 languages (full global coverage)
export const SITEMAP_PRIORITY_LANGUAGES = {
  // Universal 14: the languages with COMPLETE translations that are indexable
  // for every station regardless of country (mirrors UNIVERSAL_LANGUAGES in
  // junk-station-rules.ts). These are the only languages we expose to Google.
  // Publishing all 57 produced ~420K URLs where ~412K were "Crawled – currently
  // not indexed" because the extra 43 languages have incomplete translations and
  // their station pages were thin/duplicate. Restricting the sitemap to these 14
  // concentrates crawl budget on pages Google will actually index.
  universal14: ['en', 'es', 'fr', 'de', 'pt', 'it', 'ru', 'ar', 'zh', 'tr', 'ja', 'ko', 'hi', 'he'],

  // Phase 1: Core languages - highest traffic potential (9 languages)
  phase1: ['en', 'tr', 'es', 'de', 'fr', 'ar', 'pt', 'it', 'ru'],

  // Phase 2: Secondary languages - significant markets (12 languages)
  phase2: ['nl', 'pl', 'sv', 'zh', 'ja', 'ko', 'hi', 'id', 'he', 'fa', 'uk', 'ro'],

  // Phase 3: All remaining languages (36 languages) - complete global coverage
  phase3: SEO_LANGUAGES.filter(lang => lang.enabled).map(lang => lang.code),
} as const;

// Active sitemap language cohort (change this to roll out more languages)
export const ACTIVE_SITEMAP_LANGUAGES = SITEMAP_PRIORITY_LANGUAGES.universal14;

// UI publication follows the current 14-language cohort. Keep SEO_LANGUAGES
// intact for historical URL recognition and station broadcast metadata.
export const ACTIVE_UI_LANGUAGES: readonly string[] = ACTIVE_SITEMAP_LANGUAGES;
export const isActiveUiLanguage = (code: string): boolean => ACTIVE_UI_LANGUAGES.includes(code);

/** Historical locale addresses remain readable, but are not new UI editions. */
export function getRetiredLocaleFromPath(pathname: string): string | undefined {
  const code = /^\/([a-z]{2})(?:\/|[?#]|$)/i.exec(pathname)?.[1].toLowerCase();
  if (!code) return undefined;
  // Historical country aliases are bounded by the existing explicit map,
  // never inferred from an arbitrary two-letter prefix (e.g. rs -> sr).
  const locale = SEO_LANGUAGES.some(lang => lang.enabled && lang.code === code) ? code : COUNTRY_TO_LANGUAGE[code];
  return locale && !isActiveUiLanguage(locale) && URL_TRANSLATIONS[locale]
    && SEO_LANGUAGES.some(lang => lang.enabled && lang.code === locale) ? locale : undefined;
}

export const GENRE_STATIONS_PAGE_SIZE = 15;
export const MAX_GENRE_DIRECTORY_PAGE = 1_000_000;

// Sitemap generation configuration
export const SITEMAP_CONFIG = {
  // Chunk sizes (Google limit: 50K URLs per sitemap, 50MB per file)
  maxUrlsPerChunk: 40000,          // Conservative limit to stay well under 50K
  stationsPerChunk: 10000,          // Stations per sitemap file (S-A4 fix 2026-05-08; was 1000)
  imagesPerChunk: 500,              // Image entries per sitemap file

  // Caching strategy — refactored 2026-04-30 (manifest-driven)
  // Index uses SHORT cache so manifest swap propagates within 10min;
  // child sitemaps use longer cache because their content is keyed by
  // manifest version + qualifiedLanguagesHash in the ETag.
  cacheTtlSeconds: 86400,           // legacy / non-manifest paths
  indexCacheTtlSeconds: 600,        // 10 min — sitemap-index.xml
  childCacheTtlSeconds: 3600,       // 1h   — sitemap-stations/genres/main-{lang}*.xml
  childStaleWhileRevalidateSec: 300,// stale-while-revalidate for children
  enableEtagCaching: true,          // Enable 304 Not Modified responses

  // Performance limits
  maxGenerationTimeMs: 30000,       // 30 seconds max per sitemap
  enableLazyGeneration: true,       // Generate on-demand instead of pre-generating
  
  // Language rollout
  enableMultilingualSitemaps: true, // Enable separate sitemaps per language
  languageCohort: ACTIVE_SITEMAP_LANGUAGES,
} as const;

// Helper function to get language from country code or language code
export function getLanguageFromCode(code: string): string {
  // First check if it's a direct language code
  if (SEO_LANGUAGES.find(lang => lang.code === code)) {
    return code;
  }
  
  // Then check if it's a country code that maps to a language
  return COUNTRY_TO_LANGUAGE[code] || DEFAULT_LANGUAGE;
}

// Helper function to get language from country name
// Takes country name (e.g., "Turkey", "France") and returns language code (e.g., "tr", "fr")
// Uses two-step lookup: country name -> ISO code -> language code
export function getLanguageForCountry(countryName: string): string {
  // Handle default/fallback cases
  if (!countryName || countryName === 'all') {
    return DEFAULT_LANGUAGE;
  }
  
  // Step 1: Look up country name in COUNTRY_TO_CODE to get ISO code
  const countryCode = COUNTRY_TO_CODE[countryName];
  
  if (!countryCode) {
    // If country name not found, default to English
    return DEFAULT_LANGUAGE;
  }
  
  // Step 2: Look up ISO code in COUNTRY_TO_LANGUAGE to get language code
  return COUNTRY_TO_LANGUAGE[countryCode] || DEFAULT_LANGUAGE;
}

// Country code to language mapping for URL routing
// CRITICAL: This mapping is checked FIRST before language codes to prevent conflicts
// Example: 'af' is both Afghanistan (country) and Afrikaans (language)
export const COUNTRY_TO_LANGUAGE: { [key: string]: string } = {
  // Countries without translations (explicit English mapping)
  'af': 'en',  // Afghanistan -> English
  'ad': 'en',  // Andorra -> English
  'ao': 'en',  // Angola -> English
  'ai': 'en',  // Anguilla -> English
  'aq': 'en',  // Antarctica -> English
  
  // European countries with supported translations
  'tr': 'tr',  // Turkey -> Turkish
  'fr': 'fr',  // France -> French
  'de': 'de',  // Germany -> German
  'at': 'de',  // Austria -> German
  'ch': 'de',  // Switzerland -> German (primary language)
  'li': 'de',  // Liechtenstein -> German
  'es': 'es',  // Spain -> Spanish
  'it': 'it',  // Italy -> Italian
  'pt': 'pt',  // Portugal -> Portuguese
  'br': 'pt',  // Brazil -> Portuguese
  'nl': 'nl',  // Netherlands -> Dutch
  'be': 'nl',  // Belgium -> Dutch (primary, though also French)
  'ru': 'ru',  // Russia -> Russian
  'pl': 'pl',  // Poland -> Polish
  'se': 'sv',  // Sweden -> Swedish
  'no': 'no',  // Norway -> Norwegian
  'fi': 'fi',  // Finland -> Finnish
  'gr': 'el',  // Greece -> Greek
  'hu': 'hu',  // Hungary -> Hungarian
  'sk': 'sk',  // Slovakia -> Slovak
  'ro': 'ro',  // Romania -> Romanian
  'bg': 'bg',  // Bulgaria -> Bulgarian
  'hr': 'hr',  // Croatia -> Croatian
  'rs': 'sr',  // Serbia -> Serbian
  'si': 'sl',  // Slovenia -> Slovenian
  'ba': 'bs',  // Bosnia and Herzegovina -> Bosnian
  'al': 'sq',  // Albania -> Albanian
  'am': 'hy',  // Armenia -> Armenian
  'az': 'az',  // Azerbaijan -> Azerbaijani
  'ua': 'uk',  // Ukraine -> Ukrainian
  'lv': 'en',  // Latvia -> English
  'lt': 'en',  // Lithuania -> English
  'ee': 'en',  // Estonia -> English
  'by': 'en',  // Belarus -> English
  'md': 'en',  // Moldova -> English
  'kg': 'en',  // Kyrgyzstan -> English
  'kz': 'en',  // Kazakhstan -> English
  'tm': 'en',  // Turkmenistan -> English
  'uz': 'en',  // Uzbekistan -> English
  'is': 'en',  // Iceland -> English
  'lu': 'en',  // Luxembourg -> English
  'mt': 'en',  // Malta -> English
  'cy': 'en',  // Cyprus -> English
  'cz': 'en',  // Czech Republic -> English
  'dk': 'en',  // Denmark -> English
  'ge': 'en',  // Georgia -> English
  'me': 'en',  // Montenegro -> English
  'mk': 'en',  // North Macedonia -> English
  'xk': 'en',  // Kosovo -> English
  
  // Asian countries
  'cn': 'zh',  // China -> Chinese
  'jp': 'ja',  // Japan -> Japanese
  'kr': 'ko',  // South Korea -> Korean
  'in': 'hi',  // India -> Hindi
  'th': 'th',  // Thailand -> Thai
  'id': 'id',  // Indonesia -> Indonesian
  'my': 'ms',  // Malaysia -> Malay
  'sg': 'en',  // Singapore -> English (primary official language)
  'ph': 'en',  // Philippines -> English
  'vn': 'en',  // Vietnam -> English
  'pk': 'en',  // Pakistan -> English
  'bd': 'en',  // Bangladesh -> English
  'kh': 'en',  // Cambodia -> English
  'la': 'en',  // Laos -> English
  'mm': 'en',  // Myanmar -> English
  'bn': 'en',  // Brunei -> English
  'hk': 'en',  // Hong Kong -> English
  'mo': 'en',  // Macau -> English
  'tw': 'en',  // Taiwan -> English
  'mv': 'en',  // Maldives -> English
  'np': 'en',  // Nepal -> English
  'lk': 'en',  // Sri Lanka -> English
  
  // Middle East & Africa
  'il': 'he',  // Israel -> Hebrew
  'ir': 'fa',  // Iran -> Persian
  'ke': 'en',  // Kenya -> English
  'et': 'en',  // Ethiopia -> English
  'za': 'en',  // South Africa -> English
  'ng': 'en',  // Nigeria -> English
  'gh': 'en',  // Ghana -> English
  'tz': 'en',  // Tanzania -> English
  'ug': 'en',  // Uganda -> English
  'rw': 'en',  // Rwanda -> English
  
  // Arabic-speaking countries (all ISO 3166-1 alpha-2 codes)
  'ae': 'ar',  // United Arab Emirates -> Arabic
  'bh': 'ar',  // Bahrain -> Arabic
  'dj': 'ar',  // Djibouti -> Arabic
  'dz': 'ar',  // Algeria -> Arabic
  'eg': 'ar',  // Egypt -> Arabic
  'iq': 'ar',  // Iraq -> Arabic
  'jo': 'ar',  // Jordan -> Arabic
  'kw': 'ar',  // Kuwait -> Arabic
  'lb': 'ar',  // Lebanon -> Arabic
  'ly': 'ar',  // Libya -> Arabic
  'mr': 'ar',  // Mauritania -> Arabic
  'om': 'ar',  // Oman -> Arabic
  'qa': 'ar',  // Qatar -> Arabic
  'sa': 'ar',  // Saudi Arabia -> Arabic
  'sd': 'ar',  // Sudan -> Arabic
  'sy': 'ar',  // Syria -> Arabic
  'td': 'ar',  // Chad -> Arabic
  'tn': 'ar',  // Tunisia -> Arabic
  'ye': 'ar',  // Yemen -> Arabic
  'ma': 'ar',  // Morocco -> Arabic
  
  'so': 'so',  // Somalia -> Somali
  
  // Americas
  'us': 'en',  // United States -> English
  'ca': 'en',  // Canada -> English
  'mx': 'en',  // Mexico -> English
  'ar': 'en',  // Argentina -> English
  'cl': 'en',  // Chile -> English
  'co': 'en',  // Colombia -> English
  've': 'en',  // Venezuela -> English
  'pe': 'en',  // Peru -> English
  'ec': 'en',  // Ecuador -> English
  'uy': 'en',  // Uruguay -> English
  'py': 'en',  // Paraguay -> English
  'bo': 'en',  // Bolivia -> English
  'cr': 'en',  // Costa Rica -> English
  'gt': 'en',  // Guatemala -> English
  'pa': 'en',  // Panama -> English
  'ni': 'en',  // Nicaragua -> English
  'hn': 'en',  // Honduras -> English
  'sv': 'en',  // El Salvador -> English
  'bz': 'en',  // Belize -> English
  'jm': 'en',  // Jamaica -> English
  'cu': 'en',  // Cuba -> English
  'do': 'en',  // Dominican Republic -> English
  'ht': 'en',  // Haiti -> English
  'tt': 'en',  // Trinidad And Tobago -> English
  'bb': 'en',  // Barbados -> English
  'gd': 'en',  // Grenada -> English
  'gl': 'en',  // Greenland -> English
  'gb': 'en',  // United Kingdom -> English
  'ie': 'en',  // Ireland -> English
  
  // Pacific & Others
  'au': 'en',  // Australia -> English
  'nz': 'en',  // New Zealand -> English
  'fj': 'en',  // Fiji -> English
  'pg': 'en',  // Papua New Guinea -> English
  'sb': 'en',  // Solomon Islands -> English
  'vu': 'en',  // Vanuatu -> English
  'ki': 'en',  // Kiribati -> English
  'ws': 'en',  // Samoa -> English
  'to': 'en',  // Tonga -> English
  'pw': 'en',  // Palau -> English
  'mh': 'en',  // Marshall Islands -> English
  'fm': 'en',  // Micronesia -> English
  'nr': 'en',  // Nauru -> English
  'tu': 'en',  // Tuvalu -> English
  
  // Special territories - Additional countries not in main list
  'ax': 'en',  // Aland Islands -> English
  'sm': 'en',  // San Marino -> English
  'va': 'en',  // The Holy See -> English
  'mc': 'en',  // Monaco -> English
  'gy': 'en',  // Guyana -> English
  'gf': 'en',  // French Guiana -> English
  'aw': 'en',  // Aruba -> English
  'bm': 'en',  // Bermuda -> English
  'bq': 'en',  // Bonaire -> English
  'ky': 'en',  // The Cayman Islands -> English
  'cx': 'en',  // Christmas Island -> English
  'cc': 'en',  // The Cocos Keeling Islands -> English
  'ck': 'en',  // The Cook Islands -> English
  'cw': 'en',  // Curacao -> English
  'fk': 'en',  // The Falkland Islands -> English
  'fo': 'en',  // The Faroe Islands -> English
  'pf': 'en',  // French Polynesia -> English
  'tf': 'en',  // The French Southern Territories -> English
  'gg': 'en',  // Guernsey -> English
  'gp': 'en',  // Guadeloupe -> English
  'gu': 'en',  // Guam -> English
  'im': 'en',  // Isle Of Man -> English
  'je': 'en',  // Jersey -> English
  'mq': 'en',  // Martinique -> English
  'yt': 'en',  // Mayotte -> English
  'ms': 'en',  // Montserrat -> English
  'nc': 'en',  // New Caledonia -> English
  'nu': 'en',  // Niue -> English
  'nf': 'en',  // Norfolk Island -> English
  'mp': 'en',  // Northern Mariana Islands -> English
  'pn': 'en',  // Pitcairn Islands -> English
  'pr': 'en',  // Puerto Rico -> English
  're': 'en',  // Reunion -> English
  'bl': 'en',  // Saint Barthelemy -> English
  'sh': 'en',  // Saint Helena -> English
  'pm': 'en',  // Saint Pierre And Miquelon -> English
  'sx': 'en',  // Sint Maarten -> English
  'gs': 'en',  // South Georgia -> English
  'tc': 'en',  // Turks And Caicos Islands -> English
  'vi': 'en',  // US Virgin Islands -> English
  'vg': 'en',  // British Virgin Islands -> English
  'wf': 'en',  // Wallis And Futuna -> English
  
  // All other country codes default to English
};

// Country code to country name mapping for API filtering
// Complete mapping for all 221 countries using ISO 3166-1 alpha-2 codes
export const CODE_TO_COUNTRY: { [key: string]: string } = {
  // Africa
  'dz': 'Algeria', 'ao': 'Angola', 'bj': 'Benin', 'bw': 'Botswana', 'bf': 'Burkina Faso',
  'bi': 'Burundi', 'cv': 'Cabo Verde', 'cm': 'Cameroon', 'cf': 'Central African Republic',
  'td': 'Chad', 'km': 'Comoros', 'cg': 'Congo', 'ci': 'Côte d\'Ivoire', 'cd': 'Democratic Republic of the Congo',
  'dj': 'Djibouti', 'eg': 'Egypt', 'gq': 'Equatorial Guinea', 'er': 'Eritrea', 'et': 'Ethiopia',
  'ga': 'Gabon', 'gh': 'Ghana', 'gn': 'Guinea', 'gw': 'Guinea Bissau', 'ke': 'Kenya',
  'ls': 'Lesotho', 'lr': 'Liberia', 'ly': 'Libya', 'mg': 'Madagascar', 'mw': 'Malawi',
  'ml': 'Mali', 'mr': 'Mauritania', 'mu': 'Mauritius', 'ma': 'Morocco', 'mz': 'Mozambique',
  'na': 'Namibia', 'ne': 'Niger', 'ng': 'Nigeria', 'rw': 'Rwanda', 'st': 'Sao Tome And Principe',
  'sn': 'Senegal', 'sc': 'Seychelles', 'sl': 'Sierra Leone', 'so': 'Somalia', 'za': 'South Africa',
  'ss': 'South Sudan', 'sd': 'Sudan', 'sz': 'Eswatini', 'tz': 'Tanzania', 'tg': 'Togo',
  'tn': 'Tunisia', 'ug': 'Uganda', 'zm': 'Zambia', 'zw': 'Zimbabwe',

  // Americas
  'ag': 'Antigua And Barbuda', 'ar': 'Argentina', 'bs': 'The Bahamas', 'bb': 'Barbados',
  'bz': 'Belize', 'bo': 'Bolivia', 'br': 'Brazil', 'ca': 'Canada', 'cl': 'Chile',
  'co': 'Colombia', 'cr': 'Costa Rica', 'cu': 'Cuba', 'do': 'Dominican Republic', 'ec': 'Ecuador',
  'sv': 'El Salvador', 'gd': 'Grenada', 'gt': 'Guatemala', 'gy': 'Guyana', 'ht': 'Haiti',
  'hn': 'Honduras', 'jm': 'Jamaica', 'mx': 'Mexico', 'ni': 'Nicaragua', 'pa': 'Panama',
  'py': 'Paraguay', 'pe': 'Peru', 'tt': 'Trinidad And Tobago', 'us': 'United States', 'uy': 'Uruguay',
  've': 'Venezuela',

  // Asia-Pacific
  'af': 'Afghanistan', 'bd': 'Bangladesh', 'bn': 'Brunei Darussalam', 'kh': 'Cambodia', 'cn': 'China',
  'hk': 'Hong Kong', 'in': 'India', 'id': 'Indonesia', 'jp': 'Japan', 'kz': 'Kazakhstan',
  'kg': 'Kyrgyzstan', 'la': 'The Lao Peoples Democratic Republic', 'mo': 'Macao', 'my': 'Malaysia',
  'mv': 'Maldives', 'mm': 'Myanmar', 'np': 'Nepal', 'pk': 'Pakistan', 'ph': 'The Philippines',
  'kr': 'The Republic Of Korea', 'sg': 'Singapore', 'lk': 'Sri Lanka', 'tw': 'Taiwan, Republic Of China',
  'th': 'Thailand', 'tj': 'Tajikistan', 'tm': 'Turkmenistan', 'uz': 'Uzbekistan', 'vn': 'Vietnam',

  // Europe
  'al': 'Albania', 'ad': 'Andorra', 'am': 'Armenia', 'at': 'Austria', 'az': 'Azerbaijan',
  'by': 'Belarus', 'be': 'Belgium', 'ba': 'Bosnia And Herzegovina', 'bg': 'Bulgaria', 'hr': 'Croatia',
  'cy': 'Cyprus', 'cz': 'Czechia', 'dk': 'Denmark', 'ee': 'Estonia', 'fi': 'Finland',
  'fr': 'France', 'ge': 'Georgia', 'de': 'Germany', 'gr': 'Greece', 'hu': 'Hungary',
  'is': 'Iceland', 'ie': 'Ireland', 'it': 'Italy', 'lv': 'Latvia', 'li': 'Liechtenstein',
  'lt': 'Lithuania', 'lu': 'Luxembourg', 'mk': 'Republic Of North Macedonia', 'mt': 'Malta',
  'md': 'The Republic Of Moldova', 'me': 'Montenegro', 'nl': 'The Netherlands', 'no': 'Norway',
  'pl': 'Poland', 'pt': 'Portugal', 'ro': 'Romania', 'ru': 'The Russian Federation', 'sk': 'Slovakia',
  'si': 'Slovenia', 'es': 'Spain', 'se': 'Sweden', 'ch': 'Switzerland', 'tr': 'Türkiye',
  'ua': 'Ukraine', 'gb': 'The United Kingdom Of Great Britain And Northern Ireland',

  // Middle East
  'bh': 'Bahrain', 'ir': 'Islamic Republic Of Iran', 'iq': 'Iraq', 'il': 'Israel', 'jo': 'Jordan',
  'kw': 'Kuwait', 'lb': 'Lebanon', 'om': 'Oman', 'qa': 'Qatar', 'sa': 'Saudi Arabia',
  'sy': 'Syrian Arab Republic', 'ae': 'The United Arab Emirates', 'ye': 'Yemen',

  // Oceania
  'au': 'Australia', 'fj': 'Fiji', 'ki': 'Kiribati', 'mh': 'Marshall Islands', 'fm': 'Micronesia',
  'nr': 'Nauru', 'nz': 'New Zealand', 'pw': 'Palau', 'pg': 'Papua New Guinea', 'sb': 'Solomon Islands',
  'to': 'Tonga', 'tu': 'Tuvalu', 'vu': 'Vanuatu', 'ws': 'Samoa',

  // Special territories and dependencies
  'ax': 'Aland Islands', 'ai': 'Anguilla', 'aq': 'Antarctica', 'aw': 'Aruba', 'bm': 'Bermuda',
  'bq': 'Bonaire', 'ky': 'The Cayman Islands', 'cx': 'Christmas Island', 'cc': 'The Cocos Keeling Islands',
  'ck': 'The Cook Islands', 'cw': 'Curacao', 'fk': 'The Falkland Islands Malvinas', 'fo': 'The Faroe Islands',
  'gf': 'French Guiana', 'pf': 'French Polynesia', 'tf': 'The French Southern Territories', 'gg': 'Guernsey',
  'gl': 'Greenland', 'gp': 'Guadeloupe', 'gu': 'Guam', 'im': 'Isle Of Man', 'je': 'Jersey',
  'mq': 'Martinique', 'yt': 'Mayotte', 'ms': 'Montserrat', 'nc': 'New Caledonia', 'nu': 'Niue',
  'nf': 'Norfolk Island', 'mp': 'Northern Mariana Islands', 'pn': 'Pitcairn Islands', 'pr': 'Puerto Rico',
  're': 'Reunion', 'bl': 'Saint Barthelemy', 'sh': 'Saint Helena, Ascension And Tristan Da Cunha',
  'kn': 'Saint Kitts And Nevis', 'lc': 'Saint Lucia', 'mf': 'Saint Martin', 'pm': 'Saint Pierre And Miquelon',
  'vc': 'Saint Vincent And The Grenadines', 'sx': 'Sint Maarten', 'gs': 'South Georgia And The South Sandwich Islands',
  'tl': 'Timor Leste', 'tc': 'Turks And Caicos Islands', 'vi': 'US Virgin Islands', 'vg': 'British Virgin Islands',
  'wf': 'Wallis And Futuna',

  // Special cases
  'va': 'The Holy See', 'xk': 'Kosovo',
};

// Helper function to get country name from country code
export function getCountryFromCode(code: string): string | null {
  return CODE_TO_COUNTRY[code] || null;
}

// Native country names for each language (for AI-generated content and titles)
export const NATIVE_COUNTRY_NAMES: Record<string, Record<string, string>> = {
  'tr': { // Turkish
    'Germany': 'Almanya', 'Austria': 'Avusturya', 'Switzerland': 'İsviçre', 'France': 'Fransa',
    'Spain': 'İspanya', 'Italy': 'İtalya', 'Netherlands': 'Hollanda', 'Belgium': 'Belçika',
    'Poland': 'Polonya', 'Sweden': 'İsveç', 'Norway': 'Norveç', 'Denmark': 'Danimarka',
    'Finland': 'Finlandiya', 'Greece': 'Yunanistan', 'Hungary': 'Macaristan', 'Czech Republic': 'Çek Cumhuriyeti',
    'Slovakia': 'Slovakya', 'Romania': 'Romanya', 'Bulgaria': 'Bulgaristan', 'Croatia': 'Hırvatistan',
    'Serbia': 'Sırbistan', 'Slovenia': 'Slovenya', 'Portugal': 'Portekiz', 'Russia': 'Rusya',
    'Ukraine': 'Ukrayna', 'United Kingdom': 'Birleşik Krallık', 'Ireland': 'İrlanda', 'United States': 'Amerika Birleşik Devletleri',
    'Canada': 'Kanada', 'Mexico': 'Meksika', 'Brazil': 'Brezilya', 'Argentina': 'Arjantin',
    'Chile': 'Şili', 'Colombia': 'Kolombiya', 'Peru': 'Peru', 'Venezuela': 'Venezuela',
    'China': 'Çin', 'Japan': 'Japonya', 'South Korea': 'Güney Kore', 'India': 'Hindistan',
    'Thailand': 'Tayland', 'Vietnam': 'Vietnam', 'Indonesia': 'Endonezya', 'Malaysia': 'Malezya',
    'Philippines': 'Filipinler', 'Australia': 'Avustralya', 'New Zealand': 'Yeni Zelanda', 'Israel': 'İsrail',
    'Egypt': 'Mısır', 'Saudi Arabia': 'Suudi Arabistan', 'United Arab Emirates': 'Birleşik Arap Emirlikleri',
    'Lebanon': 'Lübnan', 'Jordan': 'Ürdün', 'Pakistan': 'Pakistan', 'Bangladesh': 'Bangladeş', 'Iran': 'İran'
  },
  'de': { // German
    'Germany': 'Deutschland', 'Austria': 'Österreich', 'Switzerland': 'Schweiz', 'France': 'Frankreich',
    'Spain': 'Spanien', 'Italy': 'Italien', 'Netherlands': 'Niederlande', 'Belgium': 'Belgien',
    'Poland': 'Polen', 'Sweden': 'Schweden', 'Norway': 'Norwegen', 'Denmark': 'Dänemark',
    'Finland': 'Finnland', 'Greece': 'Griechenland', 'Hungary': 'Ungarn', 'Czech Republic': 'Tschechien',
    'Slovakia': 'Slowakei', 'Romania': 'Rumänien', 'Bulgaria': 'Bulgarien', 'Croatia': 'Kroatien',
    'Serbia': 'Serbien', 'Slovenia': 'Slowenien', 'Portugal': 'Portugal', 'Russia': 'Russland',
    'Ukraine': 'Ukraine', 'United Kingdom': 'Vereinigtes Königreich', 'Ireland': 'Irland', 'United States': 'Vereinigte Staaten',
    'Canada': 'Kanada', 'Mexico': 'Mexiko', 'Brazil': 'Brasilien', 'Argentina': 'Argentinien',
    'Chile': 'Chile', 'Colombia': 'Kolumbien', 'Peru': 'Peru', 'Venezuela': 'Venezuela',
    'China': 'China', 'Japan': 'Japan', 'South Korea': 'Südkorea', 'India': 'Indien',
    'Thailand': 'Thailand', 'Vietnam': 'Vietnam', 'Indonesia': 'Indonesien', 'Malaysia': 'Malaysia',
    'Philippines': 'Philippinen', 'Australia': 'Australien', 'New Zealand': 'Neuseeland', 'Israel': 'Israel',
    'Egypt': 'Ägypten', 'Saudi Arabia': 'Saudi-Arabien', 'United Arab Emirates': 'Vereinigte Arabische Emirate',
    'Lebanon': 'Libanon', 'Jordan': 'Jordanien', 'Pakistan': 'Pakistan', 'Bangladesh': 'Bangladesch', 'Iran': 'Iran'
  },
  'fr': { // French
    'Germany': 'Allemagne', 'Austria': 'Autriche', 'Switzerland': 'Suisse', 'France': 'France',
    'Spain': 'Espagne', 'Italy': 'Italie', 'Netherlands': 'Pays-Bas', 'Belgium': 'Belgique',
    'Poland': 'Pologne', 'Sweden': 'Suède', 'Norway': 'Norvège', 'Denmark': 'Danemark',
    'Finland': 'Finlande', 'Greece': 'Grèce', 'Hungary': 'Hongrie', 'Czech Republic': 'République tchèque',
    'Slovakia': 'Slovaquie', 'Romania': 'Roumanie', 'Bulgaria': 'Bulgarie', 'Croatia': 'Croatie',
    'Serbia': 'Serbie', 'Slovenia': 'Slovénie', 'Portugal': 'Portugal', 'Russia': 'Russie',
    'Ukraine': 'Ukraine', 'United Kingdom': 'Royaume-Uni', 'Ireland': 'Irlande', 'United States': 'États-Unis',
    'Canada': 'Canada', 'Mexico': 'Mexique', 'Brazil': 'Brésil', 'Argentina': 'Argentine',
    'Chile': 'Chili', 'Colombia': 'Colombie', 'Peru': 'Pérou', 'Venezuela': 'Venezuela',
    'China': 'Chine', 'Japan': 'Japon', 'South Korea': 'Corée du Sud', 'India': 'Inde',
    'Thailand': 'Thaïlande', 'Vietnam': 'Vietnam', 'Indonesia': 'Indonésie', 'Malaysia': 'Malaisie',
    'Philippines': 'Philippines', 'Australia': 'Australie', 'New Zealand': 'Nouvelle-Zélande', 'Israel': 'Israël',
    'Egypt': 'Égypte', 'Saudi Arabia': 'Arabie saoudite', 'United Arab Emirates': 'Émirats arabes unis',
    'Lebanon': 'Liban', 'Jordan': 'Jordanie', 'Pakistan': 'Pakistan', 'Bangladesh': 'Bangladesh', 'Iran': 'Iran'
  },
  'es': { // Spanish
    'Germany': 'Alemania', 'Austria': 'Austria', 'Switzerland': 'Suiza', 'France': 'Francia',
    'Spain': 'España', 'Italy': 'Italia', 'Netherlands': 'Países Bajos', 'Belgium': 'Bélgica',
    'Poland': 'Polonia', 'Sweden': 'Suecia', 'Norway': 'Noruega', 'Denmark': 'Dinamarca',
    'Finland': 'Finlandia', 'Greece': 'Grecia', 'Hungary': 'Hungría', 'Czech Republic': 'República Checa',
    'Slovakia': 'Eslovaquia', 'Romania': 'Rumania', 'Bulgaria': 'Bulgaria', 'Croatia': 'Croacia',
    'Serbia': 'Serbia', 'Slovenia': 'Eslovenia', 'Portugal': 'Portugal', 'Russia': 'Rusia',
    'Ukraine': 'Ucrania', 'United Kingdom': 'Reino Unido', 'Ireland': 'Irlanda', 'United States': 'Estados Unidos',
    'Canada': 'Canadá', 'Mexico': 'México', 'Brazil': 'Brasil', 'Argentina': 'Argentina',
    'Chile': 'Chile', 'Colombia': 'Colombia', 'Peru': 'Perú', 'Venezuela': 'Venezuela',
    'China': 'China', 'Japan': 'Japón', 'South Korea': 'Corea del Sur', 'India': 'India',
    'Thailand': 'Tailandia', 'Vietnam': 'Vietnam', 'Indonesia': 'Indonesia', 'Malaysia': 'Malasia',
    'Philippines': 'Filipinas', 'Australia': 'Australia', 'New Zealand': 'Nueva Zelanda', 'Israel': 'Israel',
    'Egypt': 'Egipto', 'Saudi Arabia': 'Arabia Saudita', 'United Arab Emirates': 'Emiratos Árabes Unidos',
    'Lebanon': 'Líbano', 'Jordan': 'Jordania', 'Pakistan': 'Pakistán', 'Bangladesh': 'bangladés', 'Iran': 'Irán'
  },
  'it': { // Italian
    'Germany': 'Germania', 'Austria': 'Austria', 'Switzerland': 'Svizzera', 'France': 'Francia',
    'Spain': 'Spagna', 'Italy': 'Italia', 'Netherlands': 'Paesi Bassi', 'Belgium': 'Belgio',
    'Poland': 'Polonia', 'Sweden': 'Svezia', 'Norway': 'Norvegia', 'Denmark': 'Danimarca',
    'Finland': 'Finlandia', 'Greece': 'Grecia', 'Hungary': 'Ungheria', 'Czech Republic': 'Repubblica Ceca',
    'Slovakia': 'Slovacchia', 'Romania': 'Romania', 'Bulgaria': 'Bulgaria', 'Croatia': 'Croazia',
    'Serbia': 'Serbia', 'Slovenia': 'Slovenia', 'Portugal': 'Portogallo', 'Russia': 'Russia',
    'Ukraine': 'Ucraina', 'United Kingdom': 'Regno Unito', 'Ireland': 'Irlanda', 'United States': 'Stati Uniti',
    'Canada': 'Canada', 'Mexico': 'Messico', 'Brazil': 'Brasile', 'Argentina': 'Argentina',
    'Chile': 'Cile', 'Colombia': 'Colombia', 'Peru': 'Perù', 'Venezuela': 'Venezuela',
    'China': 'Cina', 'Japan': 'Giappone', 'South Korea': 'Corea del Sud', 'India': 'India',
    'Thailand': 'Tailandia', 'Vietnam': 'Vietnam', 'Indonesia': 'Indonesia', 'Malaysia': 'Malesia',
    'Philippines': 'Filippine', 'Australia': 'Australia', 'New Zealand': 'Nuova Zelanda', 'Israel': 'Israele',
    'Egypt': 'Egitto', 'Saudi Arabia': 'Arabia Saudita', 'United Arab Emirates': 'Emirati Arabi Uniti',
    'Lebanon': 'Libano', 'Jordan': 'Giordania', 'Pakistan': 'Pakistan', 'Bangladesh': 'Bangladesh', 'Iran': 'Iran'
  },
  'pt': { // Portuguese
    'Germany': 'Alemanha', 'Austria': 'Áustria', 'Switzerland': 'Suíça', 'France': 'França',
    'Spain': 'Espanha', 'Italy': 'Itália', 'Netherlands': 'Países Baixos', 'Belgium': 'Bélgica',
    'Poland': 'Polônia', 'Sweden': 'Suécia', 'Norway': 'Noruega', 'Denmark': 'Dinamarca',
    'Finland': 'Finlândia', 'Greece': 'Grécia', 'Hungary': 'Hungria', 'Czech Republic': 'República Tcheca',
    'Slovakia': 'Eslováquia', 'Romania': 'Romênia', 'Bulgaria': 'Bulgária', 'Croatia': 'Croácia',
    'Serbia': 'Sérvia', 'Slovenia': 'Eslovênia', 'Portugal': 'Portugal', 'Russia': 'Rússia',
    'Ukraine': 'Ucrânia', 'United Kingdom': 'Reino Unido', 'Ireland': 'Irlanda', 'United States': 'Estados Unidos',
    'Canada': 'Canadá', 'Mexico': 'México', 'Brazil': 'Brasil', 'Argentina': 'Argentina',
    'Chile': 'Chile', 'Colombia': 'Colômbia', 'Peru': 'Peru', 'Venezuela': 'Venezuela',
    'China': 'China', 'Japan': 'Japão', 'South Korea': 'Coreia do Sul', 'India': 'Índia',
    'Thailand': 'Tailândia', 'Vietnam': 'Vietnã', 'Indonesia': 'Indonésia', 'Malaysia': 'Malásia',
    'Philippines': 'Filipinas', 'Australia': 'Austrália', 'New Zealand': 'Nova Zelândia', 'Israel': 'Israel',
    'Egypt': 'Egito', 'Saudi Arabia': 'Arábia Saudita', 'United Arab Emirates': 'Emirados Árabes Unidos',
    'Lebanon': 'Líbano', 'Jordan': 'Jordânia', 'Pakistan': 'Paquistão', 'Bangladesh': 'Bangladesh', 'Iran': 'Irã'
  },
  'ru': { // Russian
    'Germany': 'Германия', 'Austria': 'Австрия', 'Switzerland': 'Швейцария', 'France': 'Франция',
    'Spain': 'Испания', 'Italy': 'Италия', 'Netherlands': 'Нидерланды', 'Belgium': 'Бельгия',
    'Poland': 'Польша', 'Sweden': 'Швеция', 'Norway': 'Норвегия', 'Denmark': 'Дания',
    'Finland': 'Финляндия', 'Greece': 'Греция', 'Hungary': 'Венгрия', 'Czech Republic': 'Чехия',
    'Slovakia': 'Словакия', 'Romania': 'Румыния', 'Bulgaria': 'Болгария', 'Croatia': 'Хорватия',
    'Serbia': 'Сербия', 'Slovenia': 'Словения', 'Portugal': 'Португалия', 'Russia': 'Россия',
    'Ukraine': 'Украина', 'United Kingdom': 'Великобритания', 'Ireland': 'Ирландия', 'United States': 'Соединённые Штаты',
    'Canada': 'Канада', 'Mexico': 'Мексика', 'Brazil': 'Бразилия', 'Argentina': 'Аргентина',
    'Chile': 'Чили', 'Colombia': 'Колумбия', 'Peru': 'Перу', 'Venezuela': 'Венесуэла',
    'China': 'Китай', 'Japan': 'Япония', 'South Korea': 'Южная Корея', 'India': 'Индия',
    'Thailand': 'Таиланд', 'Vietnam': 'Вьетнам', 'Indonesia': 'Индонезия', 'Malaysia': 'Малайзия',
    'Philippines': 'Филиппины', 'Australia': 'Австралия', 'New Zealand': 'Новая Зеландия', 'Israel': 'Израиль',
    'Egypt': 'Египет', 'Saudi Arabia': 'Саудовская Аравия', 'United Arab Emirates': 'Объединённые Арабские Эмираты',
    'Lebanon': 'Ливан', 'Jordan': 'Иордания', 'Pakistan': 'Пакистан', 'Bangladesh': 'Бангладеш', 'Iran': 'Иран'
  },
  'ar': { // Arabic
    'Germany': 'ألمانيا', 'Austria': 'النمسا', 'Switzerland': 'سويسرا', 'France': 'فرنسا',
    'Spain': 'إسبانيا', 'Italy': 'إيطاليا', 'Netherlands': 'هولندا', 'Belgium': 'بلجيكا',
    'Poland': 'بولندا', 'Sweden': 'السويد', 'Norway': 'النرويج', 'Denmark': 'الدنمارك',
    'Finland': 'فنلندا', 'Greece': 'اليونان', 'Hungary': 'المجر', 'Czech Republic': 'التشيك',
    'Slovakia': 'سلوفاكيا', 'Romania': 'رومانيا', 'Bulgaria': 'بلغاريا', 'Croatia': 'كرواتيا',
    'Serbia': 'صربيا', 'Slovenia': 'سلوفينيا', 'Portugal': 'البرتغال', 'Russia': 'روسيا',
    'Ukraine': 'أوكرانيا', 'United Kingdom': 'المملكة المتحدة', 'Ireland': 'أيرلندا', 'United States': 'الولايات المتحدة',
    'Canada': 'كندا', 'Mexico': 'المكسيك', 'Brazil': 'البرازيل', 'Argentina': 'الأرجنتين',
    'Chile': 'تشيلي', 'Colombia': 'كولومبيا', 'Peru': 'بيرو', 'Venezuela': 'فنزويلا',
    'China': 'الصين', 'Japan': 'اليابان', 'South Korea': 'كوريا الجنوبية', 'India': 'الهند',
    'Thailand': 'تايلاند', 'Vietnam': 'فيتنام', 'Indonesia': 'إندونيسيا', 'Malaysia': 'ماليزيا',
    'Philippines': 'الفلبين', 'Australia': 'أستراليا', 'New Zealand': 'نيوزيلندا', 'Israel': 'إسرائيل',
    'Egypt': 'مصر', 'Saudi Arabia': 'المملكة العربية السعودية', 'United Arab Emirates': 'الإمارات العربية المتحدة',
    'Lebanon': 'لبنان', 'Jordan': 'الأردن', 'Pakistan': 'باكستان', 'Bangladesh': 'بنغلاديش', 'Iran': 'إيران'
  }
};

const localizedCountryDisplayNames = new Map<string, Intl.DisplayNames>();

// Assigned ISO 3166-1 alpha-2 codes. Intl also names pseudo/retired regions,
// so it may localize an accepted identity but must never validate one.
// https://www.iso.org/iso-3166-country-codes.html
export const ISO_3166_ALPHA2_CODES: readonly string[] = Object.freeze((
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ ' +
  'BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
  'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ ' +
  'DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
  'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY ' +
  'HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
  'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY ' +
  'MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ ' +
  'NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY ' +
  'QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ ' +
  'TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ ' +
  'VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
).split(' '));
const assignedCountryCodes = new Set(ISO_3166_ALPHA2_CODES);
// Existing catalogue compatibility only; XK is not an assigned ISO code.
const catalogueCountryCodeExceptions = new Set(['XK']);

function getCountryDisplayName(code: string, language: string): string | undefined {
  if (!/^[a-z]{2}$/i.test(code) || /^(xx|zz)$/i.test(code)) return undefined;
  try {
    let names = localizedCountryDisplayNames.get(language);
    if (!names) {
      names = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' });
      localizedCountryDisplayNames.set(language, names);
    }
    const name = names.of(code.toUpperCase());
    return name && name !== code.toUpperCase() ? name : undefined;
  } catch { return undefined; }
}

function getKnownCountryCode(value: unknown): string | undefined {
  const code = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return assignedCountryCodes.has(code.toUpperCase()) || catalogueCountryCodeExceptions.has(code.toUpperCase())
    ? code : undefined;
}

// The provider's verbose country names do not always match our translation
// keys. Prefer its validated ISO identity for generated localized display;
// English source wording and name-only callers retain their existing fallback.
export function getNativeCountryName(englishCountryName: string, language: string, countryCode?: unknown): string {
  const code = typeof countryCode === 'string' ? countryCode.trim().toLowerCase() : '';
  if (language !== 'en' && getKnownCountryCode(code) &&
      SEO_LANGUAGES.some(locale => locale.code === language)) {
    const localized = getCountryDisplayName(code, language);
    if (localized) return localized;
  }
  if (!NATIVE_COUNTRY_NAMES[language]) {
    return englishCountryName; // Fallback to English if language not in mapping
  }
  return NATIVE_COUNTRY_NAMES[language][englishCountryName] || englishCountryName;
}

/** Shared country acceptance policy for queries, visible copy and schema. */
export function getStationCountryIdentity(station: { country?: unknown; countryCode?: unknown }): { name: string; code?: string } | undefined {
  const country = typeof station.country === 'string' ? station.country.trim() : '';
  // Worldwide is a deliberate catalogue scope, not a missing country to infer.
  if (/^(all|global|worldwide)$/i.test(country)) return undefined;
  const rawName = /^(unknown|undefined|null|none|n\/a|xx|zz|--)$/i.test(country) ? '' : country;
  const namedCode = Object.entries(COUNTRY_TO_CODE).find(([name]) => name.toLowerCase() === rawName.toLowerCase())?.[1]
    || Object.entries(CODE_TO_COUNTRY).find(([, name]) => name.toLowerCase() === rawName.toLowerCase())?.[0];
  const code = getKnownCountryCode(station.countryCode) || getKnownCountryCode(rawName) || getKnownCountryCode(namedCode);
  const canonical = code ? CODE_TO_COUNTRY[code]
    || Object.entries(COUNTRY_TO_CODE).find(([, candidate]) => candidate === code)?.[0]
    || getCountryDisplayName(code, 'en') : undefined;
  // Keep compatible provider/English aliases as stable API identities.
  const compatibleName = rawName && !/^[a-z]{2}$/i.test(rawName)
    && (!code || namedCode === code || rawName.toLowerCase() === getCountryDisplayName(code, 'en')?.toLowerCase());
  const name = compatibleName ? rawName : canonical;
  return name ? { name, ...(code ? { code: code.toUpperCase() } : {}) } : undefined;
}

/** Stable API identity, never a localized display label. */
export function getStationCountryQuery(station: { country?: unknown; countryCode?: unknown }): string {
  return getStationCountryIdentity(station)?.name || '';
}

/** Country text for public presentation; missing/sentinel countries stay absent. */
export function getStationCountryName(station: { country?: unknown; countryCode?: unknown }, language: string): string {
  const country = getStationCountryIdentity(station);
  return country ? getNativeCountryName(country.name, language, country.code) : '';
}

// Reverse mapping: Country name to country code for automatic redirection
// Includes common language variations and native names for major countries
export const COUNTRY_TO_CODE: { [key: string]: string } = {
  'United States': 'us',
  'The United States Of America': 'us',
  'United Kingdom': 'gb',
  'Turkey': 'tr',
  'Türkiye': 'tr',  // Native Turkish name
  'Germany': 'de',
  'Deutschland': 'de',  // Native German name
  'Austria': 'at',
  'Switzerland': 'ch',
  'Liechtenstein': 'li',
  'France': 'fr',
  'Spain': 'es',
  'España': 'es',  // Native Spanish name
  'Italy': 'it',
  'Italia': 'it',  // Native Italian name
  'Portugal': 'pt',
  'Brazil': 'br',
  'Brasil': 'br',  // Native Portuguese name
  'Netherlands': 'nl',
  'Belgium': 'be',
  'Russia': 'ru',
  'Poland': 'pl',
  'Sweden': 'se',
  'Denmark': 'dk',
  'Norway': 'no',
  'Finland': 'fi',
  'Greece': 'gr',
  'Hungary': 'hu',
  'Czech Republic': 'cz',
  'Czechia': 'cz',  // Modern alternative name
  'Slovakia': 'sk',
  'Romania': 'ro',
  'Bulgaria': 'bg',
  'Croatia': 'hr',
  'Serbia': 'rs',
  'Slovenia': 'si',
  'Latvia': 'lv',
  'Lithuania': 'lt',
  'Estonia': 'ee',
  'China': 'cn',
  'Japan': 'jp',
  'South Korea': 'kr',
  'India': 'in',
  'Thailand': 'th',
  'Vietnam': 'vn',
  'Indonesia': 'id',
  'Malaysia': 'my',
  'Philippines': 'ph',
  'Israel': 'il',
  'Iran': 'ir',
  'Pakistan': 'pk',
  'Bangladesh': 'bd',
  'Kenya': 'ke',
  'Ethiopia': 'et',
  'South Africa': 'za',
  'Australia': 'au',
  'Canada': 'ca',
  'Mexico': 'mx',
  'Argentina': 'ar',
  'Chile': 'cl',
  'Colombia': 'co',
  'Peru': 'pe',
  'Venezuela': 've',
  'Bolivarian Republic Of Venezuela': 've',
  'Ecuador': 'ec',
  'Bolivia': 'bo',
  'Uruguay': 'uy',
  'Paraguay': 'py',
  'Costa Rica': 'cr',
  'Panama': 'pa',
  'Guatemala': 'gt',
  'Cuba': 'cu',
  'Dominican Republic': 'do',
  'Puerto Rico': 'pr',
  'Honduras': 'hn',
  'El Salvador': 'sv',
  'Nicaragua': 'ni',
  'Nigeria': 'ng',
  'Ghana': 'gh',
  'Senegal': 'sn',
  'Mali': 'ml',
  'Burkina Faso': 'bf',
  'Burundi': 'bi',
  "Cote d'Ivoire": 'ci',
  'Coted Ivoire': 'ci',
  'Cameroon': 'cm',
  'Rwanda': 'rw',
  'Botswana': 'bw',
  'Namibia': 'na',
  'Zimbabwe': 'zw',
  'Zambia': 'zm',
  'Malawi': 'mw',
  'Mozambique': 'mz',
  'Madagascar': 'mg',
  'Mauritius': 'mu',
  'Tanzania': 'tz',
  'Uganda': 'ug',
  'Aland Islands': 'ax',
  'Grenada': 'gd',
  'Greenland': 'gl',
  'Saudi Arabia': 'sa',
  'Bhutan': 'bt',
  'Bosnia And Herzegovina': 'ba',
  'Montenegro': 'me',
  'North Macedonia': 'mk',
  
  // Arabic-speaking countries (ISO 3166-1 alpha-2 codes)
  'United Arab Emirates': 'ae',
  'Bahrain': 'bh',
  'Djibouti': 'dj',
  'Algeria': 'dz',
  'Egypt': 'eg',
  'Iraq': 'iq',
  'Jordan': 'jo',
  'Kuwait': 'kw',
  'Lebanon': 'lb',
  'Libya': 'ly',
  'Mauritania': 'mr',
  'Morocco': 'ma',
  'Oman': 'om',
  'Qatar': 'qa',
  'Sudan': 'sd',
  'Syria': 'sy',
  'Chad': 'td',
  'Tunisia': 'tn',
  'Yemen': 'ye',
  'Afghanistan': 'af',
  'Albania': 'al',
  'Ireland': 'ie',
  'Luxembourg': 'lu',
  'Iceland': 'is',
  'Malta': 'mt',
  'Cyprus': 'cy',
  'Ukraine': 'ua',
  'Belarus': 'by',
  'Moldova': 'md',
  'Georgia': 'ge',
  'Armenia': 'am',
  'Azerbaijan': 'az',
  'Kazakhstan': 'kz',
  'Uzbekistan': 'uz',
  'Turkmenistan': 'tm',
  'Kyrgyzstan': 'kg',
  'Tajikistan': 'tj',
  'Mongolia': 'mn',
  'Nepal': 'np',
  'Sri Lanka': 'lk',
  'Myanmar': 'mm',
  'Cambodia': 'kh',
  'Laos': 'la',
  'Singapore': 'sg',
  'Brunei': 'bn',
  'Taiwan': 'tw',
  'Hong Kong': 'hk',
  'Macao': 'mo',
  'North Korea': 'kp',
  'New Zealand': 'nz',
  'Papua New Guinea': 'pg',
  'Fiji': 'fj',
  'Vanuatu': 'vu',
  'Solomon Islands': 'sb',
  'Samoa': 'ws',
  'Tonga': 'to',
  'Kiribati': 'ki',
  'Tuvalu': 'tv',
  'Nauru': 'nr',
  'Palau': 'pw',
  'Marshall Islands': 'mh',
  'Micronesia': 'fm'
};

// Helper function to get country code from country name
export function getCountryCodeFromName(countryName: string): string | null {
  return COUNTRY_TO_CODE[countryName] || null;
}

// Complete reverse mapping: Handles all 232 API countries + aliases
export function getCountryCodeFromApiName(countryName: string): string {
  // First try the alias mapping (handles "Germany", "Türkiye", "Turkey", etc.)
  if (COUNTRY_TO_CODE[countryName]) {
    return COUNTRY_TO_CODE[countryName];
  }
  
  // Then search CODE_TO_COUNTRY for exact match (covers all 232 API country names)
  for (const [code, name] of Object.entries(CODE_TO_COUNTRY)) {
    if (name === countryName) {
      return code;
    }
  }
  
  // Fallback: use first two letters
  return countryName.substring(0, 2).toLowerCase();
}

// Module-level cache for database country-language mappings (server-side only)
let databaseMappingsCache: Map<string, string> | null = null;

// Function to set database mappings (called from server-side performance cache)
export function setDatabaseCountryLanguageMappings(mappings: Map<string, string>) {
  databaseMappingsCache = mappings;
}

// Helper to get user's preferred language from localStorage (client-side only)
function getStoredPreferredLanguage(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem('preferredLanguage');
  } catch {
    return null;
  }
}

// Localized paths are decoded by reverseTranslateUrl. English skips translation,
// but still needs the same one-pass decoding for exact Unicode station identities.
function decodeEnglishPath(pathname: string): string {
  return pathname.split('/').map(segment => {
    try {
      const decoded = decodeURIComponent(segment);
      // cleanPath is still a path string, not an array of identity components.
      // Never let decoding introduce delimiters, controls or dot-navigation.
      if (/[\\/?#\u0000-\u001f\u007f-\u009f]/.test(decoded) || decoded === '.' || decoded === '..') {
        return segment;
      }
      return decoded;
    } catch {
      // Keep malformed escapes intact so they cannot throw or become another slug.
      return segment;
    }
  }).join('/');
}

export function getLanguageFromPath(pathname: string): { language: string; cleanPath: string } {
  const pathSegments = pathname.split('/').filter(Boolean);
  const firstSegment = pathSegments[0];
  
  // CRITICAL: Normalize to lowercase for consistent lookup
  const normalizedFirstSegment = firstSegment?.toLowerCase();
  const retiredLocale = getRetiredLocaleFromPath(pathname);
  if (retiredLocale) {
    return { language: 'en', cleanPath: resolveRetiredLocalePath('/' + pathSegments.slice(1).join('/'), retiredLocale) };
  }
  
  // CRITICAL FIX: Check LANGUAGE codes FIRST (priority over country codes)
  // This ensures /ar → Arabic, /de → German, /tr → Turkish work correctly
  // Previously checked country codes first which caused /ar to map to Argentina → English
  if (normalizedFirstSegment && normalizedFirstSegment.length === 2) {
    // PRIORITY 1: Check if it's a valid LANGUAGE code in SEO_LANGUAGES
    const isValidLanguage = SEO_LANGUAGES.find(lang => lang.code === normalizedFirstSegment && lang.enabled);
    
    if (isValidLanguage) {
      // It's a language code! Handle it as language, not country
      const pathWithoutLang = '/' + pathSegments.slice(1).join('/');
      const englishPath = normalizedFirstSegment !== 'en'
        ? reverseTranslateUrl(pathWithoutLang, normalizedFirstSegment)
        : decodeEnglishPath(pathWithoutLang);
      
      return {
        language: normalizedFirstSegment,
        cleanPath: englishPath || '/'
      };
    }
    
    // PRIORITY 2: Check database mappings (admin-configured country mappings)
    let mappedLanguage = databaseMappingsCache?.get(normalizedFirstSegment);
    
    // PRIORITY 3: Fall back to hardcoded COUNTRY_TO_LANGUAGE mapping
    if (!mappedLanguage) {
      mappedLanguage = COUNTRY_TO_LANGUAGE[normalizedFirstSegment];
    }
    
    // CRITICAL DEBUG: Log if country code lookup fails
    if (typeof window !== 'undefined' && !mappedLanguage) {
      console.error(`❌ getLanguageFromPath: Country code lookup FAILED for '${normalizedFirstSegment}'`, {
        pathname,
        firstSegment: normalizedFirstSegment,
        countryToLanguageKeys: Object.keys(COUNTRY_TO_LANGUAGE).slice(0, 20),
        hasAt: 'at' in COUNTRY_TO_LANGUAGE,
        atValue: COUNTRY_TO_LANGUAGE['at']
      });
    }
    
    if (mappedLanguage) {
      // Get the path without country code
      const pathWithoutCountry = '/' + pathSegments.slice(1).join('/');
      
      // CRITICAL FIX: Language/Country separation
      // Detect language from PATH TRANSLATION, not from country code
      // Example: /de/radyolar → path 'radyolar' is Turkish → language = 'tr'
      // Example: /de/sendestädte → path 'sendestädte' is German → language = 'de'
      let actualLanguage = mappedLanguage;
      let englishPath = pathWithoutCountry;
      
      // Try to detect language from path by checking which language's translation matches
      const enabledLanguages = SEO_LANGUAGES.filter(lang => lang.enabled);
      let detectedFromPath = false;
      
      for (const lang of enabledLanguages) {
        if (lang.code === 'en') continue; // Skip English, it's the base
        
        const testEnglishPath = reverseTranslateUrl(pathWithoutCountry, lang.code);
        // If reverse translation produces a DIFFERENT path, this language matches
        if (testEnglishPath !== pathWithoutCountry) {
          actualLanguage = lang.code;
          englishPath = testEnglishPath;
          detectedFromPath = true;
          
          break;
        }
      }
      
      // If no translation found, use stored preference or fallback
      if (!detectedFromPath) {
        // Explicit language URLs above are pure: every card, header and SEO
        // consumer parses them. Only legacy country aliases need synchronous
        // storage access; never read localStorage on the normal render path.
        const storedPreference = getStoredPreferredLanguage();
        if (pathWithoutCountry === '/') {
          // Root path (e.g., /de/) - use stored preference or country's language
          actualLanguage = storedPreference || mappedLanguage;
          englishPath = '/';
        } else {
          // Path is in English (no translation match) - use stored preference or English
          actualLanguage = storedPreference || 'en';
          englishPath = pathWithoutCountry;
        }
      }
      
      return {
        language: actualLanguage,
        cleanPath: englishPath
      };
    }
    
    // If it's a 2-letter code but not in country mapping, check if it's a language code
    const language = SEO_LANGUAGES.find(lang => lang.code === firstSegment);
    
    if (language) {
      // Get the path without language prefix
      const pathWithoutLang = '/' + pathSegments.slice(1).join('/');
      
      // CRITICAL FIX: Reverse-translate the URL back to English for routing
      // Example: /tr/sizin-icin → /recommendations
      const englishPath = language.code !== 'en' 
        ? reverseTranslateUrl(pathWithoutLang, language.code)
        : decodeEnglishPath(pathWithoutLang);
      
      return {
        language: language.code,
        cleanPath: englishPath
      };
    }
    
    // If it's a country code but no translation available, use English but preserve the country context
    return {
      language: DEFAULT_LANGUAGE,
      cleanPath: '/' + pathSegments.slice(1).join('/')
    };
  }
  
  return {
    language: DEFAULT_LANGUAGE,
    cleanPath: pathname
  };
}

/**
 * Generate language alternate URLs for hreflang tags (Google SEO requirement)
 * 
 * BIDIRECTIONAL LINKING IMPLEMENTATION:
 * This function ensures bidirectional hreflang linking, which is required by Google.
 * 
 * How bidirectional linking works:
 * 1. Every page in every language calls this function with the SAME cleanPath (English base path)
 * 2. Each call generates links to ALL other language versions
 * 3. This creates automatic bidirectional links:
 *    - English /genres page → links to /tr/turler, /de/genres, /es/generos, etc.
 *    - Turkish /tr/turler page → links to /genres (en), /de/genres, /es/generos, etc.
 *    - German /de/genres page → links to /genres (en), /tr/turler, /es/generos, etc.
 * 
 * Example for /genres page:
 * - EN page (https://example.com/genres) includes:
 *   <link rel="alternate" hreflang="en" href="https://example.com/en/genres">
 *   <link rel="alternate" hreflang="tr" href="https://example.com/tr/turler">
 *   <link rel="alternate" hreflang="de" href="https://example.com/de/genres">
 *   <link rel="alternate" hreflang="x-default" href="https://example.com/en/genres">
 * 
 * - TR page (https://example.com/tr/turler) includes THE SAME hreflang tags:
 *   <link rel="alternate" hreflang="en" href="https://example.com/en/genres">
 *   <link rel="alternate" hreflang="tr" href="https://example.com/tr/turler">
 *   <link rel="alternate" hreflang="de" href="https://example.com/de/genres">
 *   <link rel="alternate" hreflang="x-default" href="https://example.com/en/genres">
 * 
 * This bidirectional linking is verified by:
 * - All pages for the same content share the same cleanPath
 * - All pages generate the complete set of hreflang links
 * - x-default always points to the canonical English version
 * 
 * @param cleanPath - The English canonical path (e.g., "/genres", "/station/abc")
 * @param currentDomain - The domain for absolute URLs (e.g., "https://example.com")
 * @param currentLanguage - The language of the current page (used for context, not filtering)
 * @param translationMap - Optional URL translation map for localized paths (e.g., "tr:genres" -> "turler")
 * @returns Array of hreflang objects with lang code, URL, and hreflang attribute value
 */
// Fallback translations for common route segments across all languages
// CRITICAL: All values MUST use ONLY Latin characters for SEO-safe URLs
// Used when database translations are not available
// Exported so the canonical builder (`buildLocalizedUrl` in
// artifacts/api-server/src/seo/url-helpers.ts) can apply the EXACT same
// fallback chain as hreflang generation below. Keeping a single shared
// table is what prevents canonical ≠ hreflang divergence (which makes
// Google discard the whole hreflang cluster). See SEO audit 2026-06,
// Finding A.
// Localized "logo" word for image alt text (station grid / detail logos).
// Most Latin-script languages keep the loanword 'logo'; non-Latin scripts
// use their native term. Covers the 14 universal langs (+ English default).
// See SEO re-audit 2026-06-20, Finding D (image alt localization).
export const LOCALIZED_LOGO_WORD: Record<string, string> = {
  'en': 'logo',
  'es': 'logo',
  'fr': 'logo',
  'de': 'logo',
  'pt': 'logo',
  'it': 'logo',
  'tr': 'logo',
  'ru': 'логотип',
  'ar': 'شعار',
  'zh': '标志',
  'ja': 'ロゴ',
  'ko': '로고',
  'hi': 'लोगो',
  'he': 'לוגו',
};

// Localized "flag" word for country flag image alt text. Covers the 14
// universal langs (+ English default). See SEO re-audit 2026-06-20, Finding D.
export const LOCALIZED_FLAG_WORD: Record<string, string> = {
  'en': 'flag',
  'tr': 'bayrağı',
  'es': 'bandera',
  'fr': 'drapeau',
  'de': 'Flagge',
  'pt': 'bandeira',
  'it': 'bandiera',
  'ru': 'флаг',
  'ar': 'علم',
  'zh': '国旗',
  'ja': '国旗',
  'ko': '국기',
  'hi': 'झंडा',
  'he': 'דגל',
};

// Localized "radio station" phrase for image titles/captions in the station
// sitemap. Covers the 14 universal langs (+ English default).
// See SEO re-audit 2026-06-20, Finding D.
export const LOCALIZED_RADIO_STATION_WORD: Record<string, string> = {
  'en': 'radio station',
  'es': 'estación de radio',
  'fr': 'station de radio',
  'de': 'Radiosender',
  'pt': 'estação de rádio',
  'it': 'stazione radio',
  'tr': 'radyo istasyonu',
  'ru': 'радиостанция',
  'ar': 'محطة إذاعية',
  'zh': '广播电台',
  'ja': 'ラジオ局',
  'ko': '라디오 방송국',
  'hi': 'रेडियो स्टेशन',
  'he': 'תחנת רדיו',
};

export const FALLBACK_SEGMENT_TRANSLATIONS: Record<string, Record<string, string>> = {
  'station': {
    'af': 'stasie',
    'am': 'ጣቢያ',
    'ar': 'mahta',
    'az': 'stansiya',
    'bg': 'stantsiya',
    'bn': 'স্টেশন',
    'cs': 'stanice',
    'da': 'station',
    'de': 'sender',
    'el': 'σταθμος',
    'es': 'estacion',
    'et': 'jaam',
    'fa': 'station',
    'fi': 'asema',
    'fr': 'station',
    'gu': 'સ્ટેશન',
    'he': 'tachana',
    'hi': 'station',
    'hr': 'stanica',
    'hu': 'radio',
    'hy': 'ստացիա',
    'id': 'stasiun',
    'it': 'stazione',
    'ja': 'ステーション',
    'kn': 'ನಿಲ್ದಾಣ',
    'ko': '스테이션',
    'lt': 'stotis',
    'lv': 'stacija',
    'ml': 'nilayam',
    'mr': 'steshan',
    'ms': 'stesen',
    'nl': 'station',
    'no': 'stasjon',
    'pa': 'steshan',
    'pl': 'stacja',
    'pt': 'estacao',
    'ro': 'statie',
    'ru': 'stantsiya',
    'sk': 'stanica',
    'sl': 'postaja',
    'so': 'station',
    'sq': 'stacion',
    'sr': 'stanica',
    'sv': 'station',
    'sw': 'stesheni',
    'ta': 'நிலையம்',
    'te': 'steshan',
    'th': 'สถานี',
    'tl': 'istasyon',
    'tr': 'istasyon',
    'uk': 'станція',
    'ur': 'اسٹیشن',
    'vi': 'dai',
    'zh': '电台',
    'zh-CN': '电台',
    'zu': 'isiteshi',
  },
  'stations': {
    'af': 'stasies',
    'am': 'ጣቢያዎች',
    'ar': 'mahtat',
    'az': 'stansiyalar',
    'bg': 'stantsii',
    'bn': 'স্টেশনসমূহ',
    'cs': 'stanice',
    'da': 'stationer',
    'de': 'sender',
    'el': 'σταθμοι',
    'es': 'estaciones',
    'et': 'jaamad',
    'fa': 'stations',
    'fi': 'asemat',
    'fr': 'stations',
    'gu': 'સ્ટેશનો',
    'he': 'tachanot',
    'hi': 'stations',
    'hr': 'stanice',
    'hu': 'radios',
    'hy': 'ստացիաներ',
    'id': 'stasiun',
    'it': 'stazioni',
    'ja': 'ステーション',
    'kn': 'ನಿಲ್ದಾಣಗಳು',
    'ko': '스테이션',
    'lt': 'stotys',
    'lv': 'stacijas',
    'ml': 'nilayangal',
    'mr': 'steshane',
    'ms': 'stesen',
    'nl': 'stations',
    'no': 'stasjoner',
    'pa': 'steshan',
    'pl': 'stacje',
    'pt': 'estacoes',
    'ro': 'staties',
    'ru': 'stantsii',
    'sk': 'stanice',
    'sl': 'postaje',
    'so': 'stations',
    'sq': 'stacione',
    'sr': 'stanice',
    'sv': 'stationer',
    'sw': 'stesheni',
    'ta': 'நிலைகள்',
    'te': 'steshanlu',
    'th': 'สถานี',
    'tl': 'mga-istasyon',
    'tr': 'istasyonlar',
    'uk': 'станції',
    'ur': 'اسٹیشنز',
    'vi': 'cac-dai',
    'zh': '电台',
    'zh-CN': '电台',
    'zu': 'iziteshi',
  },
};


export function generateLanguageUrls(
  cleanPath: string, 
  currentDomain: string = '', 
  currentLanguage: string = DEFAULT_LANGUAGE,
  translationMap?: Map<string, string>,
  currentUrl?: string,  // CRITICAL: Add current URL for self-referential hreflang
  // CRITICAL SEO P0: Explicit allow-list of language codes that may appear in
  // the hreflang output. Pass for station pages so we only advertise the
  // languages that are actually indexable for that station (eligible ∩
  // qualified). Pass `[]` for junk/noIndex pages to suppress ALL alternates
  // (Google: do not expose alternates for noindex pages).
  // `undefined` preserves legacy behaviour (emit every enabled language).
  allowedLanguages?: string[] | ReadonlyArray<string> | null,
): Array<{ lang: string; url: string; hreflang: string }> {
  // German/Chinese/Japanese/Korean use the same segment for the catalog
  // and station detail. Reverse translation may therefore return `stations`.
  // A non-A-Z leaf is still a detail page: build its alternates from the
  // singular route without changing its opaque slug or catalog/A-Z paths.
  const pluralLeaf = cleanPath.match(/^\/stations\/([^/]+)\/?$/);
  if (pluralLeaf && !/^(?:[a-z]|0-9)$/i.test(pluralLeaf[1])) {
    cleanPath = `/station/${pluralLeaf[1]}`;
  }

  // Normalise the allow-list. `null` and `undefined` both mean "no filter",
  // but an empty ARRAY is a meaningful signal of "emit zero alternates".
  const allowlistProvided =
    allowedLanguages !== undefined && allowedLanguages !== null;
  const allowSet = allowlistProvided
    ? new Set(allowedLanguages!.map((l) => l.toLowerCase()))
    : null;

  // If an explicit empty allow-list is passed, short-circuit — a noindex/junk
  // page must not surface ANY hreflang alternates (including x-default).
  if (allowlistProvided && allowSet!.size === 0) {
    return [];
  }

  const seenHreflangs = new Set<string>();
  const seenUrls = new Set<string>();
  const validUrls: Array<{ lang: string; url: string; hreflang: string }> = [];

  // CRITICAL SEO FIX: Build self-referential hreflang entry first
  // Every page must have a hreflang link pointing to itself
  // UPDATED: All languages (including English) use /{lang}/* pattern
  const currentLangConfig = SEO_LANGUAGES.find(l => l.code === currentLanguage);
  const selfReferentialUrl = currentUrl || `${currentDomain}/${currentLanguage}${cleanPath}`;
  
  const hreflangs = SEO_LANGUAGES
    .filter(lang => lang.enabled)
    .filter(lang => !allowSet || allowSet.has(lang.code.toLowerCase()))
    .map(lang => {
      let url: string;
      
      // CRITICAL: If this is the current language, use the exact current URL (self-referential)
      if (lang.code === currentLanguage && currentUrl) {
        url = currentUrl;
      } else if (lang.isDefault) {
        // UPDATED: English also uses /en prefix for consistency
        // All languages follow /{lang}/* pattern
        // Architect P0 fix: strip trailing-slash so /en/ never appears (canonical
        // is /en slashless and Search Console reports "Page with redirect" if
        // x-default disagrees).
        const enPath = cleanPath === '/' || cleanPath === '' ? '' : cleanPath.replace(/\/+$/, '');
        url = `${currentDomain}/en${enPath}`;
      } else {
        // Build translation map key: "languageCode:segment"
        // For a path like "/station/abc", we look for "tr:station" for Turkish
        // CRITICAL FIX: Don't translate station slugs - only translate route segments
        const pathSegments = cleanPath.split('/').filter(Boolean);
        const translatedSegments = pathSegments.map((segment, index) => {
          // Check if this is a station/station ID segment
          const isStationPath = cleanPath.includes('/station/') || cleanPath.includes('/stations/');
          const isGenrePath = pathSegments.length === 2 && pathSegments[0] === 'genres';
          const isIdentitySlug = (isStationPath || isGenrePath) && index === 1;
          
          // Station and genre slugs are identities, not translated route labels.
          if (isIdentitySlug) {
            return segment;
          }
          
          // Try database translation first, then fallback to built-in translations
          let translated: string | undefined;
          
          // Try database translation map
          if (translationMap && translationMap.size > 0) {
            const key = `${lang.code}:${segment}`;
            translated = translationMap.get(key);
          }
          
          // Fall back to built-in translations if not found in database
          if (!translated && FALLBACK_SEGMENT_TRANSLATIONS[segment]) {
            translated = FALLBACK_SEGMENT_TRANSLATIONS[segment][lang.code];
          }

          // Final static fallback: the full URL_TRANSLATIONS table (same source the
          // sitemap and inbound routing use) so canonical/hreflang localize EVERY
          // route segment (genres, regions, country, ...) identically to the sitemap
          // even when the DB UrlTranslation collection lacks the row. Without this,
          // canonical emits raw English while the sitemap emits the localized form,
          // discarding the hreflang cluster. See SEO re-audit 2026-06-20, Finding A.
          if (!translated && URL_TRANSLATIONS[lang.code]) {
            translated = URL_TRANSLATIONS[lang.code][segment];
          }

          return translated || segment;
        });
        
        const translatedPath = translatedSegments.length > 0 
          ? '/' + translatedSegments.join('/') 
          : '';
        
        url = `${currentDomain}/${lang.code}${translatedPath}`;
      }
      
      // Emit the BCP47 tag exactly as configured in SEO_LANGUAGES.iso.
      // Per Google's hreflang guidance:
      //   - bare language codes (`en`, `es`, `fr`, `de`, `ar`, `pt`) for
      //     globally-spoken languages so we don't exclude regional variants;
      //   - region subtag (`tr-TR`, `it-IT`, …) for mono-country languages;
      //   - script subtag (`zh-Hans`, `sr-Cyrl`, `az-Latn`, `bs-Latn`) for
      //     dual-script languages so GSC doesn't merge variants;
      //   - `nb-NO` for Norwegian (Google rejects bare `no`);
      //   - `fil` for Filipino (Google's preferred tag, not `tl`).
      // The `iso` value is the source of truth — never substitute `lang.code`
      // here unless `iso` is genuinely missing.
      const hreflang = lang.iso || lang.code;

      return {
        lang: lang.code,
        url,
        hreflang
      };
    })
    .filter(item => {
      // Remove duplicates by URL and hreflang
      if (seenUrls.has(item.url) || seenHreflangs.has(item.hreflang)) {
        return false;
      }
      
      seenUrls.add(item.url);
      seenHreflangs.add(item.hreflang);
      return true;
    });
  
  // Every locale must publish the same alternate cluster. x-default selects
  // a fallback for unmatched languages; it is NOT a canonical directive.
  // Reuse an already-qualified URL so this never introduces an ineligible
  // English variant or disagrees with a self-referential URL.
  // https://developers.google.com/search/docs/specialty/international/localized-versions
  const fallback = hreflangs.find((entry) => entry.lang === 'en') || hreflangs[0];
  if (fallback) {
    return hreflangs.concat([
      { lang: 'x-default', url: fallback.url, hreflang: 'x-default' },
    ]);
  }
  return hreflangs;
}

export interface SeoMetaTags {
  title: string;
  description: string;
  keywords?: string;
  ogTitle?: string;
  ogDescription?: string;
  ogImage?: string;
  ogImageAlt?: string;
  articlePublishedTime?: string;
  articleModifiedTime?: string;
  ogUrl?: string;
  ogType?: string;
  ogSiteName?: string;
  ogLocale?: string;
  ogLocaleAlternates?: string[];
  /**
   * Structured noindex flag. `robots` carries the rendered directive string;
   * this flag lets downstream layers (hreflang suppression, X-Robots-Tag
   * mirroring in index-web, cache guards) branch without string-parsing it.
   * Keep the two in sync whenever robots is set to a noindex value.
   */
  noIndex?: boolean;
  twitterTitle?: string;
  twitterDescription?: string;
  twitterImage?: string;
  twitterImageAlt?: string;
  canonical?: string;
  robots?: string;
  language?: string;
  domain?: string;
  hreflangs?: Array<{ lang: string; url: string; hreflang: string }>;
}

// The provider's state field may be a region, city, placeholder or a URL.
// Only expose a short place label, never infer a location from the visitor.
function stationPlace(station: any, language: string) {
  const country = getStationCountryName(station, language);
  const local = typeof station.state === 'string' ? station.state.trim().replace(/\s+/g,' ') : '';
  if (!country || !/^[\p{L}][\p{L}\p{M} .’'-]{1,34}$/u.test(local)
      || /^(unknown|worldwide|global|national|none|null|undefined|online|internet|n\.?a\.?|xx|zz)$/i.test(local)
      || /\.\S/.test(local) || [country, station.country, station.countryCode, station.name]
        .some(value => String(value).trim().toLowerCase() === local.toLowerCase())) return country;
  return local + ', ' + country;
}

// Helper function to generate localized station title with unique formatting per language
export function generateLocalizedStationTitle(station: any, language: string, translations: Record<string, string>): string {
  if (isStationInformationPage(station)) return getStationInformationCopy(language, station.name).title;
  const stationName = String(station.name || '').trim().replace(/\s+/g, ' ');

  // Use native country name based on language
  const nativeCountry = stationPlace(station, language);
  
  // Catalogue country is a qualifier, not a claim about broadcast origin.
  const countryPart = nativeCountry ? ` (${nativeCountry})` : '';
  
  // Use DB key 'seo_listen_live_online' for "Listen Live" text, with a
  // per-language hardcoded fallback. The DB keys are not guaranteed-seeded, so without this map the
  // CTA stayed the literal English 'Listen Live' in all 14 universal langs.
  // See SEO re-audit 2026-06-20, Finding C.
  const listenLiveFallbacks: Record<string, string> = {
    'en': 'Listen Live',
    'tr': 'Canlı Dinle',
    'es': 'Escuchar en Vivo',
    'fr': 'Écouter en Direct',
    'de': 'Live Hören',
    'pt': 'Ouça ao Vivo',
    'it': 'Ascolta in Diretta',
    'ru': 'Слушать в Прямом Эфире',
    'ar': 'استمع مباشرة',
    'zh': '在线收听',
    'ja': 'ライブ視聴',
    'ko': '실시간 청취',
    'hi': 'लाइव सुनें',
    'he': 'האזנה חיה',
  };
  const listenLiveText = translations['seo_listen_live_online'] || translations['listen_live'] || listenLiveFallbacks[language] || 'Listen Live';
  
  // Use database translation for the page title format, fallback to default
  const pageTitle = translations['radio_playing_page.title'] || '{station_name}{country_part} — {listen_live}';
  
  // Substitute once. Names may contain dollar signs or literal braces.
  const values: Record<string, string> = { station_name: stationName, country_part: countryPart, listen_live: listenLiveText };
  return pageTitle.replace(/{(station_name|country_part|listen_live)}/gi, (_, key) => values[key.toLowerCase()]);
}

// Preserve the full local editorial description for social cards. Never
// synthesize a sentence out of translated fragments with English defaults.
export function getLocalizedStationDescription(station: any, language: string, translations: Record<string, string>): string {
  if (isStationInformationPage(station)) return stationInformationDescription(station, language);
  const entry = station.descriptions?.[language];
  const full = cleanStoredStationFullDescription(typeof entry === 'string'
    ? cleanStoredStationMetaDescription(entry) : entry?.full);
  if (full && !hasImportDebris(full) && !englishCopy(station, language, full)) return full;
  if (language === 'en' && !cleanStoredStationMetaDescription(entry?.meta)) {
    return buildTemplateDescription({ ...station, country: getStationCountryName(station, language) }).full;
  }
  return getStationMetaDescription(station, language, translations);
}

// The renderer limits social copy to 160 characters. If the article is
// longer, use the same local summary as search instead of cutting the body.
function stationCardDescription(station: any, language: string, translations: Record<string, string>) {
  const copy = getLocalizedStationDescription(station, language, translations);
  return copy.length <= 160 ? cleanStationSummaryTail(copy) : getStationMetaDescription(station, language, translations);
}

// Some imported summaries already end mid-sentence. Drop a short
// unfinished tail after substantial copy, never a stand-alone label, a
// frequency, or the end of a complete sentence. Editorial overrides are
// applied separately by the renderer and never flow through this helper.
function cleanStationSummaryTail(text: string): string {
  if (text.length < 48 || text.length > 160) return text;
  const tail = /([.!?؟।])\s+[\p{Lu}\p{Lo}][\p{L}\p{M}’'-]*(?:\s+[\p{L}\p{M}’'-]+){0,2}$/u.exec(text);
  if (!tail || tail.index < 40 || tail[0].length > 32) return text;
  return text.slice(0, tail.index + 1);
}

// A complete opening sentence is preferable to a fragment from the next
// sentence. Avoid splitting decimals, initials or CJK punctuation.
function stationExcerpt(full: string) {
  if (full.length <= 145) return full;
  const ends = /[。！？।]|[.!?؟](?=\s|$)/gu;
  let end = 0;
  for (const match of full.slice(0, 146).matchAll(ends)) {
    if (match.index < 145) end = match.index + 1;
  }
  if (end >= 35 || (end >= 12 && /[。！？]/u.test(full[end - 1]))) return full.slice(0, end);
  // A body with no complete opening sentence is unsuitable as a card.
  // Let the caller use a factual station summary instead.
  return '';
}

function cleanStoredStationMetaDescription(value: unknown): string {
  return typeof value === 'string' ? value
    .replace(/^\s*\[TRANSLATED\s+META[^\]]*\]\s*/i, '')
    .replace(/^\s*\[SEO\s+META[^\]]*\]\s*/i, '')
    .replace(/^\s*\[[^\]]*META[^\]]*\]\s*/i, '')
    .trim() : '';
}

function cleanStoredStationFullDescription(value: unknown): string {
  return typeof value === 'string' ? value
    .replace(/^\s*\[TRANSLATED\s+FULL\s+DESCRIPTION\]\s*/i, '')
    .replace(/^\s*\[FULL\s+DESCRIPTION[^\]]*\]\s*/i, '')
    .trim() : '';
}

// Suppress import instructions, technical stream labels and known sales
// boilerplate in head tags only. Never edit the catalogue or a reviewed page.
function hasImportDebris(text: string) {
  // Legacy imports sometimes inserted a literal missing-value token or
  // stopped at a dangling separator. Fall back to the station's own facts.
  if (/\b(?:undefined|null|nan)\b|(?:unknown|unspecified|undisclosed) (?:location|country)|bilinmeyen (?:bir )?(?:konum|ülke)|unbekannten? (?:ort|land)|[—–|]\s*$|nihai adresinizdir|geniş bir ses yelpazesini takdir|çeşitli genel içerik|diverse mix of general content/iu.test(text)) return true;
  return /(?:^\[[^\]]{0,85}(?:DESCRIPTION|TRANSLATED|SEO META|chars|characters)[^\]]*\]|<[^>]+>|\{\{|https?:\/\/|\|\s*(?:mp3|aac|ogg|flac)\b|yüksek ses kalitesi için doğru adres|çeşitliliği ve ses kalitesini yaşayın|en iyi radyo istasyonu[.!]|high-quality sound and exciting content)/iu.test(text);
}

function englishCopy(station: any, language: string, value: string) {
  if (language === 'en' || !value || isStationIdentityOnly(value,station.name)) return false;
  const en = station.descriptions?.en;
  const same = (v: string) => v.replace(/\s+/g,' ').toLowerCase();
  return [cleanStoredStationMetaDescription(en?.meta), cleanStoredStationFullDescription(typeof en === 'string' ? en : en?.full)]
    .some(source => !!source && same(source) === same(value));
}

// A name/brand can legitimately be identical in every language. Do not
// interpret those identity-only values as an untranslated English sentence.
function isStationIdentityOnly(value: string, stationName: unknown): boolean {
  const normalize = (text: string) => text.toLowerCase().replace(/[\p{P}\p{S}\s]/gu, '');
  const normalized = normalize(value);
  const name = typeof stationName === 'string' ? normalize(stationName) : '';
  const brand = 'megaradio';
  return Boolean(normalized) && [name, brand, name + brand, brand + name].includes(normalized);
}

/** Preserve a complete stored summary. The former 160-character cut could
 * remove the end of a sentence. Keep existing limits for generated cards,
 * templates, unrelated pages and malformed imports beyond the editor limit. */
export function formatPageDescription(value: string, storedMeta?: unknown): string {
  const text = value.trim();
  return typeof storedMeta === 'string' && text === cleanStoredStationMetaDescription(storedMeta)
    && text.length <= 1000 ? text : truncateAtWordBoundary(text, 160);
}

// An information-only page may have a reviewed history or programme summary.
// Keep the unavailable notice and playback restrictions independent of that text.
function stationInformationDescription(station: any, language: string): string {
  const saved = cleanStoredStationMetaDescription(station.descriptions?.[language]?.meta);
  const claimsPlayback = /\b(?:live|listen|tune\s*in|on air|playing now|play now|click to play|stream now|streaming now|(?:stream|streaming|playback)\s+(?:is\s+)?(?:available|online))\b/i;
  if (language === 'en' && saved && saved.length <= 1000 && !hasImportDebris(saved) && !claimsPlayback.test(saved)) {
    return saved;
  }
  return getStationInformationCopy(language, station.name).description;
}

export function getStationMetaDescription(station: any, language: string, translations: Record<string, string>): string {
  return resolveStationMetaDescription(station, language, translations).text;
}

// The editor reports the exact branch used by SSR without writing computed text back to the catalogue.
export function resolveStationMetaDescription(station: any, language: string, translations: Record<string, string>) {
  if (isStationInformationPage(station)) return {
    text: stationInformationDescription(station, language), source: 'information',
  };
  const entry = station.descriptions?.[language];
  const meta = cleanStoredStationMetaDescription(entry?.meta);
  const full = cleanStoredStationFullDescription(typeof entry === 'string'
    ? cleanStoredStationMetaDescription(entry) : entry?.full);
  if (meta && !hasImportDebris(meta) && !englishCopy(station, language, meta)) {
    return { text: meta, source: 'meta' };
  }
  if (full && !hasImportDebris(full) && !englishCopy(station, language, full) &&
      !isStationIdentityOnly(full, station.name)) {
    const excerpt = stationExcerpt(full);
    if (excerpt) return { text: cleanStationSummaryTail(excerpt), source: 'full' };
  }
  if (meta || full) {
    const place = stationPlace(station, language);
    const identity = String(station.name || '').trim() + (place ? ' (' + place + ')' : '');
    const intro = getStationPageCopy(language).intro.replace('{station_name}', () => identity);
    const labels = new Set<string>();
    for (const raw of String(station.tags || '').split(',').slice(0, 8)) {
      const slug = raw.trim().toLowerCase();
      if (!/^[a-z0-9-]{2,28}$/.test(slug)) continue;
      const label = genreDisplayName({slug}, language);
      if (label && label !== slug) labels.add(label);
      if (labels.size >= 2) break;
    }
    const genres = [...labels].join(' · ');
    return { text: genres ? intro + ' ' + genres : intro, source: 'fallback' };
  }
  const country = getStationCountryName(station, language);
  if (language === 'en') {
    const meta = buildTemplateDescription({ ...station, country }).meta;
    if (meta) return { text: meta, source: 'fallback' };
  }

  // Never reuse an empty trending-list message or pad a missing description
  // with unrelated English marketing copy. Only a station template fits here.
  const nameToken = /\{station_name\}|\$\{station\.name\}|\{station\}/gi;
  const localTemplate = translations.default_station_about?.trim();
  // Older auto-seeded copy ends with a network-wide '120+ countries'
  // claim. Use the localized station intro with its country instead.
  const useTemplate = localTemplate && !/120\s*\+/.test(localTemplate) && localTemplate.match(nameToken);
  const template = useTemplate ? localTemplate : getStationPageCopy(language).intro;
  const name = String(station.name || '').trim();
  const identity = country && !useTemplate ? name + ' (' + country + ')' : name;
  return { text: truncateAtWordBoundary(template.replace(nameToken, () => identity), 145), source: 'fallback' };
}

// Helper function to check if a language has complete SEO translations for stations
// Used by sitemap generators to determine which languages to include
export function hasCompleteSeoTranslations(translations: Record<string, string>): boolean {
  // Strict v3: a language only qualifies for the sitemap when EVERY required
  // station-SEO translation key is present and non-empty. This prevents Bing /
  // Google from receiving bare /sl, /da, etc. with no localized content,
  // which previously triggered NotIndexedAndMayNeedAttention/ContentQuality.
  if (!translations) return false;
  const allKeys = [...REQUIRED_STATION_SEO_KEYS, ...REQUIRED_HOMEPAGE_SEO_KEYS];
  return allKeys.every(
    (key) => typeof translations[key] === 'string' && translations[key].trim().length > 0,
  );
}

// Helper function to generate ENHANCED localized keywords with SEO best practices
export function generateLocalizedKeywords(station: any, language: string, translations: Record<string, string>): string {
  const keywords: string[] = [];
  
  // Core identifier: Station name
  keywords.push(station.name);
  
  // Location-based keywords (city, country)
  if (station.country) {
    keywords.push(station.country);
    keywords.push(`${station.country} radio`);
    
    // Add "Country + genre radio" for long-tail searches
    if (station.tags) {
      const primaryGenre = station.tags.split(',')[0]?.trim();
      if (primaryGenre) {
        keywords.push(`${station.country} ${primaryGenre} radio`);
      }
    }
  }
  
  // Genre keywords
  if (station.tags) {
    const genres = station.tags.split(',').slice(0, 5).map((g: string) => g.trim());
    keywords.push(...genres);
  }
  
  // Intent-based keywords (translated)
  const listenLive = translations['listen_live'] || 'listen live';
  const freeStream = translations['free_stream'] || 'free stream';
  const liveRadio = translations['live_radio'] || 'live radio';
  const onlineRadio = translations['online_radio'] || 'online radio';
  const internetRadio = translations['internet_radio'] || 'internet radio';
  
  keywords.push(
    `${station.name} ${listenLive}`,
    `${station.name} ${freeStream}`,
    liveRadio,
    onlineRadio,
    internetRadio
  );
  
  // Format/Technical keywords
  if (station.codec) {
    keywords.push(`${station.name} ${station.codec}`);
  }
  
  if (station.bitrate && station.bitrate > 0) {
    const qualityText = translations['high_quality_stream'] || 'high quality';
    keywords.push(`${station.bitrate}kbps`, qualityText);
  }
  
  // Language-specific keywords
  if (station.language && station.language !== 'unknown') {
    keywords.push(`${station.language} radio`);
  }
  
  // Deduplicate and limit to 18 keywords (SEO best practice)
  const uniqueKeywords = Array.from(new Set(keywords)).slice(0, 18);
  
  return uniqueKeywords.join(', ');
}

export function generateSeoTags(
  page: string,
  language: string,
  translations: Record<string, string>,
  cleanPath: string,
  currentDomain: string = '',
  stationData?: any,
  originalPath?: string,  // Add original path to preserve country codes in canonical
  translatedPath?: string,  // Translated path from database for canonical URL
  translationMap?: Map<string, string>  // Translation map for hreflang URLs
): SeoMetaTags {
  const home = buildHomeSeo(language, translations);
  const genreIndexSeo = buildDirectoryIndexSeo('genres', language, translations);
  const regionIndexSeo = buildDirectoryIndexSeo('regions', language, translations);
  const seoData: Record<string, SeoMetaTags> = {
    home: {
      title: home.title,
      description: home.description,
      keywords: translations.meta_keywords?.trim() || '',
      ogTitle: home.title,
      ogDescription: home.description,
      ogType: 'website',
      twitterTitle: home.title,
      twitterDescription: home.description,
    },
    genres: {
      title: genreIndexSeo.title,
      description: genreIndexSeo.description,
      keywords: 'radio genres, music genres, pop radio, rock radio, jazz radio, classical radio, news radio, talk radio',
      ogType: 'website',
      ogTitle: genreIndexSeo.title,
      ogDescription: genreIndexSeo.description,
      twitterTitle: genreIndexSeo.title,
      twitterDescription: genreIndexSeo.description
    },
    stations: {
      title: translations.stations_page_title?.trim() || 'All Radio Stations | Mega Radio',
      description: translations.stations_page_description?.trim() || 'Browse radio stations by country and genre and listen live on Mega Radio.',
      keywords: 'radio stations, online radio directory, live radio, international radio, local radio stations',
      ogType: 'website',
      twitterTitle: translations.stations_page_title?.trim() || 'All Radio Stations | Mega Radio',
      twitterDescription: translations.stations_page_description?.trim() || 'Browse radio stations by country and genre and listen live on Mega Radio.'
    },
    regions: {
      title: regionIndexSeo.title,
      description: regionIndexSeo.description,
      keywords: 'regional radio, world radio stations, international broadcasting, regional stations',
      ogType: 'website',
      ogTitle: regionIndexSeo.title,
      ogDescription: regionIndexSeo.description,
      twitterTitle: regionIndexSeo.title,
      twitterDescription: regionIndexSeo.description
    },
    station: {
      // Dynamic station page SEO with language-specific content for uniqueness
      title: stationData ? 
        generateLocalizedStationTitle(stationData, language, translations) :
        'Listen Live Radio Station - Mega Radio',
      description: stationData ? 
        getStationMetaDescription(stationData, language, translations) :
        'Listen to live radio stations online with Mega Radio.',
      keywords: stationData ? 
        generateLocalizedKeywords(stationData, language, translations) :
        'live radio station, online radio, radio streaming',
      ogTitle: stationData ? 
        generateLocalizedStationTitle(stationData, language, translations) :
        'Listen Live Radio Station - Mega Radio',
      ogDescription: isStationInformationPage(stationData) ? stationInformationDescription(stationData, language) : stationData ?
        stationCardDescription(stationData, language, translations) :
        'Listen to live radio stations online with Mega Radio.',
      ogImage: stationData?.logoAssets?.webp512 || stationData?.logoAssets?.webp256 || stationData?.favicon || undefined,
      ogType: 'music.radio_station',
      twitterTitle: stationData ? 
        generateLocalizedStationTitle(stationData, language, translations) :
        'Listen Live Radio Station',
      twitterDescription: stationData ? 
        getStationMetaDescription(stationData, language, translations) :
        'Listen to live radio stations online with Mega Radio.'
    }
  };

  const pageSeo = seoData[page] || {
    title: translations.general_page_title?.trim() || home.title,
    description: translations.general_page_description?.trim() || home.description,
    keywords: '',
    ogType: 'website'
  };

  // Prioritize translated path from database for canonical URL
  // This ensures canonical URLs use localized paths like /sq/zhanret instead of /sq/genres
  // CRITICAL: ALL languages (including default English) use /{lang} prefix — matches sitemap & hreflang.
  // Previously the default-English homepage was rewritten to "/" which caused Google Search Console
  // "Alternate page with proper canonical tag" because:
  //   - sitemap-main-en.xml lists https://themegaradio.com/en
  //   - hreflang en = https://themegaradio.com/en
  //   - canonical pointed to https://themegaradio.com/  (mismatch → duplicate signal)
  //   - https://themegaradio.com/ 302-redirects back to /en (circular)
  // Fix: prefix-all strategy is enforced — /en is self-canonical.
  let canonicalPath = translatedPath || originalPath || `/${language}${cleanPath}`;
  if (originalPath && getRetiredLocaleFromPath(originalPath)) {
    const idPath = /^\/stations?\/[0-9a-f]{24}$/i.test(cleanPath);
    const path = page === 'station' && isSafeStationDetailSlug(stationData?.slug) && !idPath
      ? `/station/${encodeURIComponent(stationData.slug)}` : cleanPath;
    canonicalPath = translatedPath || `/en${path === '/' ? '' : path}`;
  }

  // Defensive: if canonicalPath ended up as bare "/" (e.g. caller passed cleanPath="/"
  // and translatedPath/originalPath were empty), force the language prefix.
  if (canonicalPath === '/' || canonicalPath === '') {
    canonicalPath = `/${language}`;
  }
  
  // CRITICAL SEO FIX: Always strip query parameters and hash fragments from canonical URLs
  // This prevents duplicate content issues (e.g., /page and /page?tab=popular should have same canonical)
  canonicalPath = canonicalPath.split('?')[0].split('#')[0];

  // Strip trailing slash (except root "/") to match the server's trailing-slash redirect
  // and avoid canonical→redirect chains that confuse Google.
  if (canonicalPath.length > 1 && canonicalPath.endsWith('/')) {
    canonicalPath = canonicalPath.replace(/\/+$/, '');
  }
  
  // Generate canonical URL
  const canonicalUrl = `${currentDomain}${canonicalPath}`;
  
  // Generate og:locale from SEO_LANGUAGES. Hreflang allows bare language
  // codes ("en", "es") for "any region speaking this language", but Facebook's
  // OG protocol *requires* `language_TERRITORY` (e.g. `en_US`). After the
  // round-7 BCP47 cleanup, several iso entries lost their region subtag
  // (en, es, fr, de, ar, pt, fil) — for OG we backfill a sensible default
  // territory so the og:locale stays valid. Script-only tags (zh-Hans,
  // sr-Cyrl, az-Latn, bs-Latn) also need a territory rather than a script.
  const OG_LOCALE_FALLBACK: Record<string, string> = {
    en: 'en_US',
    es: 'es_ES',
    fr: 'fr_FR',
    de: 'de_DE',
    ar: 'ar_AR',
    pt: 'pt_BR', // Brazil is the largest Portuguese-speaking market
    fil: 'fil_PH',
    'zh-Hans': 'zh_CN',
    'sr-Cyrl': 'sr_RS',
    'az-Latn': 'az_AZ',
    'bs-Latn': 'bs_BA',
    'nb-NO': 'nb_NO',
  };
  const toOgLocale = (iso: string): string =>
    OG_LOCALE_FALLBACK[iso] ?? iso.replace('-', '_');

  const currentLangConfig = SEO_LANGUAGES.find(l => l.code === language);
  const ogLocale = currentLangConfig ? toOgLocale(currentLangConfig.iso) : 'en_US';

  // Generate og:locale:alternate tags for all other enabled languages (Facebook/social media)
  // This tells social media platforms about all language versions of the same content
  // Using dynamic locale generation ensures all 56 languages are covered
  const ogLocaleAlternates = SEO_LANGUAGES
    .filter(lang => lang.enabled && lang.code !== language)
    .map(lang => toOgLocale(lang.iso));
  
  // Ensure images have absolute URLs for social sharing
  const makeAbsoluteUrl = (url?: string): string | undefined => {
    if (!url) return undefined;
    url = normalizePublicStationLogoUrl(url);
    if (url.startsWith('http')) return url;
    return `${currentDomain}${url.startsWith('/') ? '' : '/'}${url}`;
  };
  
  const ogImageAbsolute = makeAbsoluteUrl(pageSeo.ogImage) || `${currentDomain}/images/logo-icon.webp`;
  const twitterImageAbsolute = makeAbsoluteUrl(pageSeo.twitterImage) || ogImageAbsolute;
  
  return {
    ...pageSeo,
    language,
    domain: currentDomain.replace('https://', '').replace('http://', ''),
    canonical: canonicalUrl,
    // Open Graph required properties
    ogUrl: canonicalUrl,
    ogImage: ogImageAbsolute,
    ogSiteName: 'Mega Radio',
    ogLocale,
    ogLocaleAlternates,
    // Twitter Card properties (ensure absolute URLs)
    twitterImage: twitterImageAbsolute,
    // Standard properties
    hreflangs: generateLanguageUrls(cleanPath, currentDomain, language, translationMap, canonicalUrl),
    robots: 'index, follow'
  };
}
