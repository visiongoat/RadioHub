import {
  BLOG_IDS,
  BLOG_LOCALES,
  type BlogId,
  type BlogLocale,
  type CoreBlogId,
} from "./types";
import { MARKET_BLOG_MANIFEST } from "./market-manifest";
export { MARKET_BLOG_MANIFEST } from "./market-manifest";
export { BLOG_IDS, BLOG_LOCALES } from "./types";
export type { BlogId, BlogLocale, CoreBlogId } from "./types";

// Change only when editorial content changes, never on a request or catalog sync.
export const BLOG_PUBLISHED = "2026-09-25T00:00:00+02:00";
export const BLOG_UPDATED = "2026-09-25T00:00:00+02:00";
export const BLOG_REVISION = "blog-empty-2026-12-30";
export const BLOG_REVIEWED = "2026-11-05T19:55:00+01:00";
export const BLOG_REVISED_CORE_IDS: readonly CoreBlogId[] = [
  "listen-to-radio-online",
  "internet-radio-explained",
  "radio-app-iphone-android",
  "radio-data-usage",
  "news-talk-radio-guide",
  "80s-90s-radio-guide",
];
export const BLOG_REVISED_MARKET_IDS: readonly BlogId[] = [
  "npr-local-station-stream",
  "bbc-radio-outside-uk",
  "premier-league-radio-commentary-uk",
  "orf-sound-sendung-nachhoeren",
  "deutschlandfunk-kultur-nova-unterschied",
];
// Keep the former slugs reserved for HTTP 410. New IDs have to be
// registered in the catalog and have content in their supported locales.
const withdrawn = new Set<string>([
  "80s-90s-radio-guide",
  "9-plaetze-9-schaetze-2026-radio-oesterreich",
  "a-voz-do-brasil-horario-replay",
  "akashvani-hindi-bulletin-archive",
  "ballon-dor-2026-radio-ergebnisse",
  "bbc-radio-outside-uk",
  "blues-radio-guide",
  "cantonese-opera-radio-excerpts",
  "changement-heure-hiver-2026-radio-reveil",
  "children-radio-serial-stories",
  "classical-radio-concert-notes",
  "community-fm-simulcast",
  "conciertos-radio-3-archivo",
  "country-radio-guide",
  "dab-plus-sender-fehlen",
  "deutschlandfunk-kultur-nova-unterschied",
  "dfb-pokal-2026-27-live-radio",
  "dj-set-tracklists-remixes",
  "fip-tape-direct-differences",
  "france-bleu-ici-radio-locale",
  "gimel-editorial-song-selection",
  "gulf-tarab-radio-sessions",
  "hindi-radio-drama-discovery",
  "internet-radio-explained",
  "isoradio-traffico-diretta-podcast",
  "jazz-radio-guide",
  "kbs-radio-song-search",
  "kral-fm-canli-dinle-sorunlari",
  "late-night-radio-dates",
  "listen-to-radio-online",
  "mbc-visual-radio-replays",
  "nacional-amazonia-ondas-curtas-online",
  "news-talk-radio-guide",
  "noaa-weather-radio-online-alerts",
  "npr-local-station-stream",
  "orf-sound-sendung-nachhoeren",
  "premier-league-radio-commentary-uk",
  "radiko-timefree-limits",
  "radio-app-iphone-android",
  "radio-data-usage",
  "radio-nacional-radio-5-diferencias",
  "raiplay-sound-podcast-offline",
  "reka-radio-language-slots",
  "rfi-journal-francais-facile-transcription",
  "rock-radio-guide",
  "roda-de-choro-radio-mec-albuns",
  "rthk-accessible-player",
  "rthk-catchup-dates",
  "sangeet-sarita-listening-notes",
  "saudi-quran-reciter-schedule",
  "saudi-radio-interview-archive",
  "sbs-radio-story-submissions",
  "trt-radyo-tiyatrosu-arkasi-yarin",
  "trt-turku-nagme-farki",
  "vignette-2027-oesterreich-verkehrsradio",
  "vollmond-oktober-2026-radio-wissenschaft",
  "wind-up-radio-uk-emergency-kit",
  "world-series-2026-radio-audio",
]);

export function wasBlogArticle(id: string, locale: BlogLocale): boolean {
  return withdrawn.has(id) && (isCoreBlogId(id) ||
    MARKET_BLOG_MANIFEST[id as keyof typeof MARKET_BLOG_MANIFEST]?.locale === locale);
}

export const BLOG_ARTICLE_IDS: readonly BlogId[] = Object.freeze([
  ...BLOG_IDS,
  ...(Object.keys(MARKET_BLOG_MANIFEST) as Array<
    keyof typeof MARKET_BLOG_MANIFEST
  >),
].filter(id => !withdrawn.has(id)));
const coreMetadata = Object.freeze(
  Object.fromEntries(
    BLOG_IDS.map((id) => [
      id,
      Object.freeze({
        imageId: id,
        publishedAt: BLOG_PUBLISHED,
        updatedAt: BLOG_UPDATED,
      }),
    ]),
  ) as Record<
    CoreBlogId,
    Readonly<{ imageId: CoreBlogId; publishedAt: string; updatedAt: string }>
  >,
);
export function blogMetadata(id: BlogId, locale?: BlogLocale) {
  const metadata = isCoreBlogId(id) ? coreMetadata[id] : MARKET_BLOG_MANIFEST[id];
  const revised = isCoreBlogId(id)
    ? !!locale && ["en", "de", "tr"].includes(locale) && BLOG_REVISED_CORE_IDS.includes(id)
    : BLOG_REVISED_MARKET_IDS.includes(id);
  return revised ? Object.freeze({ ...metadata, updatedAt: BLOG_REVIEWED }) : metadata;
}
export function isCoreBlogId(id: string): id is CoreBlogId {
  return (BLOG_IDS as readonly string[]).includes(id);
}
export function blogAvailable(id: string, locale: BlogLocale): id is BlogId {
  return (
    isBlogId(id) &&
    (isCoreBlogId(id) || MARKET_BLOG_MANIFEST[id].locale === locale)
  );
}
export function blogIdsForLocale(locale: BlogLocale): BlogId[] {
  return BLOG_ARTICLE_IDS.filter((id) => blogAvailable(id, locale));
}
export function blogLocales(id?: BlogId): readonly BlogLocale[] {
  return id && !isCoreBlogId(id)
    ? [MARKET_BLOG_MANIFEST[id].locale]
    : BLOG_LOCALES;
}
export function blogLanguage(locale: BlogLocale, id?: BlogId): string {
  return id && !isCoreBlogId(id)
    ? MARKET_BLOG_MANIFEST[id].languageTag || locale
    : locale;
}
export function blogIndexUpdated(locale: BlogLocale): string {
  return blogIdsForLocale(locale)
    .map((id) => blogMetadata(id, locale).updatedAt)
    .reduce(
      (latest, date) => (Date.parse(date) > Date.parse(latest) ? date : latest),
      BLOG_UPDATED,
    );
}
export const BLOG_SITEMAP_UPDATED = BLOG_LOCALES.map(blogIndexUpdated).reduce(
  (latest, date) => (Date.parse(date) > Date.parse(latest) ? date : latest),
  BLOG_UPDATED,
);
export function blogAlternates(id?: BlogId) {
  const locales = blogLocales(id);
  return [
    ...locales.map((locale) => ({
      lang: blogLanguage(locale, id),
      hreflang: blogLanguage(locale, id),
      url: `https://themegaradio.com${blogPath(locale, id)}`,
    })),
    ...(locales.includes("en")
      ? [
          {
            lang: "x-default",
            hreflang: "x-default",
            url: `https://themegaradio.com${blogPath("en", id)}`,
          },
        ]
      : []),
  ];
}
export const BLOG_RETRY_LABELS: Record<BlogLocale, string> = {
  en: "Could not load this guide. Try again.",
  de: "Ratgeber konnte nicht geladen werden. Erneut versuchen.",
  tr: "Yazı yüklenemedi. Tekrar dene.",
  fr: "Impossible de charger ce guide. Réessayer.",
  es: "No se pudo cargar la guía. Reintentar.",
  pt: "Não foi possível carregar o guia. Tentar novamente.",
  it: "Impossibile caricare la guida. Riprova.",
  ru: "Не удалось загрузить статью. Повторить.",
  ar: "تعذر تحميل الدليل. حاول مرة أخرى.",
  he: "לא ניתן לטעון את המדריך. נסו שוב.",
  zh: "无法加载指南，请重试。",
  ja: "ガイドを読み込めませんでした。再試行してください。",
  ko: "가이드를 불러오지 못했습니다. 다시 시도하세요.",
  hi: "गाइड लोड नहीं हो सकी। फिर कोशिश करें।",
};
// Route inventory only; localized output must use blogIdsForLocale.
export const BLOG_SITEMAP_PATHS = [
  "/blog",
  ...BLOG_ARTICLE_IDS.map((id) => `/blog/${id}`),
];
export const BLOG_RELATED: Record<CoreBlogId, readonly BlogId[]> = {
  "listen-to-radio-online": [
    "internet-radio-explained",
    "radio-app-iphone-android",
    "radio-data-usage",
  ],
  "internet-radio-explained": [
    "listen-to-radio-online",
    "radio-data-usage",
    "news-talk-radio-guide",
  ],
  "radio-app-iphone-android": [
    "radio-data-usage",
    "listen-to-radio-online",
    "internet-radio-explained",
  ],
  "radio-data-usage": [
    "radio-app-iphone-android",
    "internet-radio-explained",
    "listen-to-radio-online",
  ],
  "rock-radio-guide": [
    "blues-radio-guide",
    "80s-90s-radio-guide",
    "country-radio-guide",
  ],
  "jazz-radio-guide": [
    "blues-radio-guide",
    "listen-to-radio-online",
    "80s-90s-radio-guide",
  ],
  "blues-radio-guide": [
    "jazz-radio-guide",
    "rock-radio-guide",
    "country-radio-guide",
  ],
  "country-radio-guide": [
    "blues-radio-guide",
    "rock-radio-guide",
    "80s-90s-radio-guide",
  ],
  "news-talk-radio-guide": [
    "internet-radio-explained",
    "radio-app-iphone-android",
    "listen-to-radio-online",
  ],
  "80s-90s-radio-guide": [
    "rock-radio-guide",
    "jazz-radio-guide",
    "listen-to-radio-online",
  ],
};
export const BLOG_LABELS: Record<BlogLocale, string> = {
  en: "Radio guides",
  de: "Radio-Ratgeber",
  tr: "Radyo rehberleri",
  fr: "Guides radio",
  es: "Guías de radio",
  pt: "Guias de rádio",
  it: "Guide radio",
  ru: "Гиды о радио",
  ar: "أدلة الراديو",
  he: "מדריכי רדיו",
  zh: "广播指南",
  ja: "ラジオガイド",
  ko: "라디오 가이드",
  hi: "रेडियो गाइड",
};
export const isBlogLocale = (value: string): value is BlogLocale =>
  (BLOG_LOCALES as readonly string[]).includes(value);
export function isBlogId(value: string): value is BlogId {
  return (BLOG_ARTICLE_IDS as readonly string[]).includes(value);
}
export const isBlogPath = (path: string) =>
  path === "/blog" || path.startsWith("/blog/");
export const blogPath = (locale: BlogLocale, id?: BlogId) =>
  `/${locale}/blog${id ? `/${id}` : ""}`;
export const blogImage = (id: BlogId, width: 640 | 1200 = 1200) =>
  `/images/blog/${blogMetadata(id).imageId}-${width}.webp`;

export function isSafeBlogSource(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      url === url.trim() &&
      !/[\u0000-\u0020\u007f\\]/.test(url) &&
      parsed.protocol === "https:" &&
      !!parsed.hostname &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export const BLOG_SOURCES = [
  {
    name: "radio.net — FAQ",
    url: "https://www.radio.net/faq_mobile_iphone_en_US",
  },
  {
    name: "radio.net — Data usage",
    url: "https://radio.zendesk.com/hc/en-us/articles/226776107-Data-usage",
  },
  {
    name: "Radio.co — Internet radio",
    url: "https://www.radio.co/blog/free-internet-radio",
  },
] as const;

// URL slugs are language-independent identifiers; only the locale changes.
export function parseBlogPath(
  path: string,
): { locale: BlogLocale; id?: BlogId } | null {
  const match = path
    .split(/[?#]/)[0]
    .match(/^\/([a-z]{2})\/blog(?:\/([^/]+))?\/?$/);
  if (
    !match ||
    !isBlogLocale(match[1]) ||
    (match[2] && !blogAvailable(match[2], match[1]))
  )
    return null;
  return { locale: match[1], ...(match[2] ? { id: match[2] as BlogId } : {}) };
}
