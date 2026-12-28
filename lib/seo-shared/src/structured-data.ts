import { SEO_LANGUAGES, ACTIVE_SITEMAP_LANGUAGES, getStationCountryIdentity } from './seo-config';
import { getBrandSchemaCopy } from './brand-schema-copy';
import { getLocalizedCountryName } from './country-name-translations';
import { getStationInformationCopy, isStationInformationPage } from './station-page-copy';

const regionNames = new Map<string, Intl.DisplayNames>();
export function getSchemaCountry(station: {country?: unknown; countryCode?: unknown}, language: string): {name: string; code?: string} | undefined {
  const country = getStationCountryIdentity(station);
  if (!country) return undefined;
  const locale = (ACTIVE_SITEMAP_LANGUAGES as readonly string[]).includes(language) ? language : 'en';
  const code = country.code;
  if (code) {
    try {
      let names = regionNames.get(locale);
      if (!names) { names = new Intl.DisplayNames([locale], {type:'region',fallback:'none'}); regionNames.set(locale,names); }
      const name = names.of(code);
      if (name && name !== code) return {name,code};
    } catch { /* Fall back to verified source names when Intl is unavailable. */ }
  }
  const raw = country.name;
  const canonical = /^the united states of america$/i.test(raw) ? 'United States'
    : /^the united kingdom of great britain and northern ireland$/i.test(raw) ? 'United Kingdom' : raw;
  return {name:getLocalizedCountryName(canonical,locale)};
}

// Structured data schemas for SEO rich snippets
export interface StructuredDataConfig {
  "@context"?: string;
  "@type"?: string;
  [key: string]: any;
}

const knownLanguageNames = new Map<string, string>();
let englishLanguageNames: Intl.DisplayNames | undefined;
try { englishLanguageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }); } catch { /* Older browsers may lack DisplayNames. */ }
for (const language of SEO_LANGUAGES) {
  knownLanguageNames.set(language.name.toLowerCase(), language.code);
  const englishName = englishLanguageNames?.of(language.code);
  if (englishName) knownLanguageNames.set(englishName.toLowerCase(), language.code);
}

/** The broadcast's language is station data, not the language of its translated webpage. */
export function getStationBroadcastLanguages(station: { languageCodes?: unknown; languagecodes?: unknown; language?: unknown }): string | string[] | undefined {
  const normalize = (raw: unknown): string[] => {
    const values = typeof raw === 'string' ? raw.split(',') : Array.isArray(raw) ? raw : [];
    const languages = new Set<string>();
    for (const value of values.slice(0, 32)) {
      if (typeof value !== 'string' || value.length > 64) continue;
      const text = value.trim();
      const named = knownLanguageNames.get(text.toLowerCase());
      if (named) { languages.add(named); continue; }
      // Accept actual ISO language codes/BCP-47 regional or script variants,
      // not arbitrary prose, country names, HTML, or unknown placeholders.
      if (!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(text)) continue;
      try {
        const code = Intl.getCanonicalLocales(text)[0];
        if (!code || code === 'und' || (englishLanguageNames && !englishLanguageNames.of(code))) continue;
        languages.add(code);
      } catch { /* Invalid source language: omit rather than infer from country/UI. */ }
    }
    return [...languages];
  };
  const codes = normalize(station.languageCodes ?? station.languagecodes);
  const languages = codes.length ? codes : normalize(station.language);
  return languages.length === 1 ? languages[0] : languages.length ? languages : undefined;
}

// Shared by the initial server HTML and client SEO responses.
export function generateOrganizationSchema(domain: string, language: string = 'en', translations?: Record<string, string>): StructuredDataConfig {
  const copy = getBrandSchemaCopy(language, translations);
  return {
    '@context': 'https://schema.org', '@type': 'Organization',
    '@id': `https://${domain}/#organization`,
    name: 'Mega Radio', alternateName: 'MegaRadio', description: copy.description,
    url: `https://${domain}`,
    logo: { '@type': 'ImageObject', url: `https://${domain}/images/logo-icon.webp`, width: 194, height: 180 },
    address: {
      '@type': 'PostalAddress', streetAddress: 'Bäckerstraße 7',
      addressLocality: copy.vienna, postalCode: '1010', addressCountry: 'AT',
    },
    contactPoint: {
      '@type': 'ContactPoint', contactType: copy.support,
      availableLanguage: [...ACTIVE_SITEMAP_LANGUAGES],
    },
  };
}

export function generateDeveloperOrganizationSchema(language: string = 'en'): StructuredDataConfig {
  const copy = getBrandSchemaCopy(language);
  return {
    '@context': 'https://schema.org', '@type': 'Organization',
    '@id': 'https://visiongo.at/#organization', name: 'Vision GO', url: 'https://visiongo.at',
    description: copy.developer,
    address: {
      '@type': 'PostalAddress', streetAddress: 'Bäckerstraße 7/7',
      addressLocality: copy.vienna, postalCode: '1010', addressCountry: 'AT',
    },
  };
}

// RadioStation schema for individual stations
export function generateRadioStationSchema(
  station: any, 
  domain: string, 
  language: string = 'en',
  currentUrl?: string,
  metaDescription?: string
): StructuredDataConfig {
  const broadcastLanguages = getStationBroadcastLanguages(station);
  // Priority 1: Use the pre-computed meta description (already translated and optimized for the language)
  // Priority 2: Use AI-generated custom description if available
  // Priority 3: Use station's about/description field if available
  // Priority 4: Fallback to generic template description
  let stationDescription: string;
  
  if (isStationInformationPage(station)) {
    stationDescription = getStationInformationCopy(language, station.name).description;
  } else if (metaDescription) {
    // Use the SEO meta description (already localized and optimized)
    stationDescription = metaDescription;
  } else if (station.descriptions && typeof station.descriptions === 'object' && station.descriptions[language]) {
    // Use AI-generated description for better SEO and uniqueness
    const desc = station.descriptions[language];
    // Handle both string and object formats (with 'full' and 'meta' keys)
    stationDescription = typeof desc === 'object' && desc.meta ? desc.meta : (typeof desc === 'string' ? desc : desc.full);
  } else if (station.description && station.description.trim()) {
    // Use station's own description from "About the station" if available
    stationDescription = station.description;
  } else {
    // Fallback to template-based description
    const country = getSchemaCountry(station, language)?.name;
    stationDescription = `Listen to ${station.name} live online${country ? ` — ${country}` : ''}.${station.tags ? ` Genres: ${station.tags.split(',').slice(0, 3).join(', ')}.` : ''} Free radio streaming on Mega Radio.`;
  }
  
  // Build the correct URL - use current URL if provided, otherwise construct from slug/ID
  let stationUrl: string;
  if (currentUrl) {
    // Use the current URL (which already has the correct localized path)
    stationUrl = `https://${domain}${currentUrl}`;
  } else {
    // Fallback: construct URL (note: this doesn't preserve translated URL paths)
    stationUrl = `https://${domain}/${language === 'en' ? '' : language + '/'}stations/${station.slug || station._id}`;
  }
  
  // 2026-05-12 SEO audit (138 invalid items): the previous schema used
  // @type:"RadioStation" but shipped properties that schema.org defines
  // ONLY on BroadcastService (broadcaster, broadcastFrequency,
  // broadcastAffiliateOf, broadcastDisplayName, inLanguage). Validators
  // walk the RadioStation > LocalBusiness > Organization ancestor chain
  // and reject every one of those as "not in vocabulary".
  // The semantically correct type for a streaming radio service is
  // RadioBroadcastService (extends BroadcastService extends Service),
  // which legitimizes ALL the broadcast* + inLanguage fields. genre /
  // broadcastFormat / broadcastLanguage are NOT in any Service-side
  // vocabulary, so we move tags to Service.category
  // and default to ["Music"] when a station ships no tags so
  // we never emit an empty list. Catalog geography describes service coverage,
  // not a verified physical broadcaster address.
  const rawTagList: string[] = (() => {
    if (!station.tags) return [];
    const raw = Array.isArray(station.tags)
      ? station.tags
      : String(station.tags).split(',');
    return raw.map((t: any) => String(t).trim()).filter(Boolean);
  })();
  const keywords: string[] = rawTagList.length > 0 ? rawTagList.slice(0, 8) : ["Music"];

  const broadcaster: StructuredDataConfig = {
    "@type": "Organization",
    "@id": `${stationUrl}#broadcaster`,
    "name": station.name,
  };

  const schema: StructuredDataConfig = {
    "@context": "https://schema.org",
    "@type": "RadioBroadcastService",
    "@id": `${stationUrl}#radiostation`,
    "name": station.name,
    "broadcastDisplayName": station.name,
    "description": stationDescription,
    "url": stationUrl,
    "image": station.favicon || `https://${domain}/images/no-image.webp`,
    "broadcaster": broadcaster,
    "category": keywords,
    ...(broadcastLanguages && { "inLanguage": broadcastLanguages }),
    "potentialAction": {
      "@type": "ListenAction",
      "target": {
        "@type": "EntryPoint",
        "urlTemplate": stationUrl,
        "actionPlatform": ["https://schema.org/DesktopWebPlatform", "https://schema.org/MobileWebPlatform"]
      }
    }
  };

  if (isStationInformationPage(station)) delete schema.potentialAction;

  // Service-level area served (Place) when we know the country
  const schemaCountry = getSchemaCountry(station, language);
  if (schemaCountry) {
    schema.areaServed = {
      "@type": "Country",
      "name": schemaCountry.name,
    };
  }

  // POLICY FIX (2026-07-01): removed the fabricated `aggregateRating`.
  // It synthesised a star rating + review count purely from vote/click
  // counts (e.g. 27,861 votes → "ratingCount 27861, ratingValue 5.0"),
  // with NO genuine user reviews anywhere on the page. This:
  //   1. violates Google's review-snippet policy (ratings must reflect real,
  //      on-page user reviews) — a manual-action / structured-data-spam risk,
  //   2. is invalid for rich results on RadioBroadcastService — Google Search
  //      Console flagged it as "invalid object type for <parent_node>", and
  //   3. produced the same fake 5-star data on every popular station.
  // If real user ratings are added later, re-introduce aggregateRating from
  // that genuine data (and surface the reviews visibly on the page).

  // Bitrate and codec belong to the visible station data, not to Service's
  // vocabulary. additionalProperty is not defined on Service either.

  // Free-form tags, including numeric FM/AM labels, do not verify a frequency.

  return schema;
}

// WebSite schema with search functionality - with full multilingual support
export function generateWebSiteSchema(
  domain: string, 
  language: string = 'en',
  translations?: Record<string, string>
): StructuredDataConfig {
  const copy = getBrandSchemaCopy(language, translations);
  const searchUrl = `https://${domain}/${language}/search?q={search_term_string}`;
  
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `https://${domain}/#website`,
    "name": "Mega Radio",
    "alternateName": "MegaRadio",
    "description": copy.description,
    "url": `https://${domain}`,
    "inLanguage": language,
    "potentialAction": {
      "@type": "SearchAction",
      "target": {
        "@type": "EntryPoint",
        "urlTemplate": searchUrl
      },
      "query-input": "required name=search_term_string"
    }
  };
}

// BreadcrumbList schema for navigation
export function generateBreadcrumbSchema(
  breadcrumbs: Array<{ name: string; url: string }>, 
  domain: string
): StructuredDataConfig {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": breadcrumbs.map((crumb, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "name": crumb.name,
      "item": `https://${domain}${crumb.url}`
    }))
  };
}

// FAQ schema for help/about pages
export function generateFAQSchema(faqs: Array<{ question: string; answer: string }>): StructuredDataConfig {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "mainEntity": faqs.map(faq => ({
      "@type": "Question",
      "name": faq.question,
      "acceptedAnswer": {
        "@type": "Answer",
        "text": faq.answer
      }
    }))
  };
}

// ItemList schema for station listings
export function generateItemListSchema(
  items: any[], 
  listName: string, 
  domain: string,
  language: string = 'en'
): StructuredDataConfig {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": listName,
    "description": `List of ${listName.toLowerCase()} radio stations`,
    "numberOfItems": items.length,
    "itemListElement": items.map((item, index) => ({
      "@type": "ListItem",
      "position": index + 1,
      "name": item.name,
      "url": `https://${domain}/${language === 'en' ? '' : language + '/'}stations/${item.slug || item._id}`,
      "image": item.favicon || `https://${domain}/images/no-image.webp`,
      "description": `Listen to ${item.name} live on Mega Radio`
    }))
  };
}

// Helper function to inject structured data into HTML head
export function injectStructuredData(schemas: StructuredDataConfig[]): string {
  return schemas.map(schema => 
    `<script type="application/ld+json">${JSON.stringify(schema, null, 2)}</script>`
  ).join('\n');
}
