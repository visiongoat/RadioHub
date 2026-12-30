import { COUNTRY_TO_LANGUAGE, SEO_LANGUAGES } from './seo-config';
import { URL_TRANSLATIONS } from './url-translations';

// Keep translations as historical aliases. An identical station or genre slug
// belongs to a different namespace and must continue to resolve normally.
const prefixes = new Set([...SEO_LANGUAGES.map((l) => l.code), ...Object.keys(COUNTRY_TO_LANGUAGE)]);
const roots = new Set(['search', 'recommendations']);
for (const locale of Object.values(URL_TRANSLATIONS)) {
  for (const key of ['search', 'recommendations']) {
    if (locale[key]) roots.add(locale[key].toLowerCase());
  }
}

export function isRetiredDiscoveryPage(path: string) {
  const match = /^\/(?:([a-z]{2})\/)?([^/?#]+)\/?$/i.exec(path.split(/[?#]/, 1)[0]);
  if (!match || (match[1] && !prefixes.has(match[1].toLowerCase()))) return false;
  try {
    return roots.has(decodeURIComponent(match[2]).toLowerCase());
  } catch {
    return false;
  }
}
