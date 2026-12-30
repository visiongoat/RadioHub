import { gamePaths } from './game-paths';

// Paths are existing router contracts. Only text templates are editable.
// Never derive language from the broadcaster or visitor country.
export const pageTypes = [
  ['station', 'Station detail', '/station/[slug]'],
  ['home', 'Home', '/'],
  ['stations', 'Station directory', '/stations'],
  ['genres', 'Genres', '/genres'],
  ['genre', 'Genre detail', '/genres/[genre]'],
  ['regions', 'Regions', '/regions'],
  ['region', 'Region detail', '/regions/[region]'],
  ['country', 'Country', '/regions/[region]/[country]'],
  ['countryStations', 'Country stations', '/regions/[region]/[country]/stations'],
  ['cityStations', 'City stations', '/regions/[region]/[country]/[city]/stations'],
  ['trending', 'Trending', '/trending'],
  ['users', 'Community', '/users'],
  ['games', 'Games', '/games'],
  ['game-classic', 'Classic Okey', gamePaths.classic],
  ['game-101', '101 Okey', gamePaths['101']],
  ['game-canak', 'Çanak Okey', gamePaths.canak],
  ['game-frekans', 'Mega Frekans', gamePaths.frekans],
  ['about', 'About', '/about'],
  ['applications', 'Applications', '/applications'],
  ['contact', 'Contact', '/contact'],
  ['privacy', 'Privacy', '/privacy-policy'],
  ['terms', 'Terms of use', '/terms-and-conditions'],
] as const;
export type PageId = (typeof pageTypes)[number][0];
export const pageById = (id: string) => pageTypes.find((page) => page[0] === id);

export function matchManagedPage(path: string, type: string): PageId | undefined {
  if (type === 'utility' || (type === 'home' && path && path !== '/')) return;
  // German, Chinese, Japanese and Korean use one segment for both the
  // directory and station detail. The SSR route has already excluded A–Z.
  if (type === 'station' && /^\/stations\/[^/]+$/.test(path)) return 'station';
  const segments = (path || '/').split('/');
  return pageTypes.find(([id, , pattern]) => {
    const parts = pattern.split('/');
    if (parts.length !== segments.length) return false;
    if (id === 'station' && type !== 'station') return false;
    return parts.every((part, i) => (part.startsWith('[') ? !!segments[i] : part === segments[i]));
  })?.[0];
}

export type SocialFields = { title: string; description: string; image?: string };
export type PageCopy = {
  title: string;
  description: string;
  keywords: string[];
  openGraph: SocialFields;
  twitter: SocialFields;
};
export type EditorState = { revision: number; draft: PageCopy | null; published: PageCopy | null };
export const pageKey = (id: PageId, language: string, country = '') =>
  ['page-seo', id, language, country || 'global'].join(':');

export function pageTokens(id: PageId): string[] {
  const extra: Partial<Record<PageId, string[]>> = {
    station: ['station_name', 'country', 'country_code', 'slug'],
    region: ['region'],
    genre: ['genre'],
    country: ['country', 'country_code'],
    countryStations: ['country', 'country_code'],
    cityStations: ['city', 'country', 'country_code'],
  };
  return ['title', 'description', 'brand', 'language', ...(extra[id] || [])];
}

export const initialCopy: PageCopy = {
  title: '{{title}}',
  description: '{{description}}',
  keywords: [],
  openGraph: { title: '{{title}}', description: '{{description}}' },
  twitter: { title: '{{title}}', description: '{{description}}' },
};

export function validatePageCopy(input: unknown, id: PageId): PageCopy {
  const tokens = pageTokens(id);
  const fields = (value: any, names: string[], label: string) => {
    if (
      !value ||
      Array.isArray(value) ||
      typeof value !== 'object' ||
      Object.keys(value).some((k) => !names.includes(k))
    )
      throw Error('Check the fields in ' + label + '.');
  };
  const clean = (v: unknown, limit: number, label: string) => {
    if (typeof v !== 'string' || !v.trim() || v.length > limit || /[<>\u0000-\u001f]/.test(v))
      throw Error('Check ' + label + ' (1–' + limit + ' plain text characters).');
    const left = v.replace(/{{([a-z_]+)}}/g, (original, key) => (tokens.includes(key) ? '' : original));
    if (/[{}]/.test(left)) throw Error('Unrecognized variable in ' + label + '.');
    return v.trim();
  };
  const social = (value: any, name: string) => {
    fields(value, ['title', 'description', 'image'], name);
    const copy: SocialFields = {
      title: clean(value.title, 180, name + ' title'),
      description: clean(value.description, 500, name + ' description'),
    };
    if (value.image !== undefined) {
      const source = clean(value.image, 1600, name + ' image');
      if (source.includes('{')) throw Error('Image URLs cannot contain variables.');
      const url = new URL(source);
      if (url.protocol !== 'https:' || url.username || url.password) throw Error('Use an HTTPS image URL.');
      copy.image = url.href;
    }
    return copy;
  };
  fields(input, ['title', 'description', 'keywords', 'openGraph', 'twitter'], 'SEO');
  const data = input as PageCopy;
  const title = clean(data.title, 180, 'title');
  const requiredTitleToken: Partial<Record<PageId, string>> = {
    station: 'station_name',
    country: 'country',
    countryStations: 'country',
    genre: 'genre',
    cityStations: 'city',
    region: 'region',
  };
  const token = requiredTitleToken[id];
  if (token && !title.includes('{{title}}') && !title.includes('{{' + token + '}}'))
    throw Error('Include {{' + token + '}} or {{title}} in the title.');
  const description = clean(data.description, 500, 'description');
  if (id === 'station' && !/{{(description|station_name|title)}}/.test(description)) {
    throw Error('Include {{description}}, {{station_name}} or {{title}} to describe each station.');
  }
  if (!Array.isArray(data.keywords) || data.keywords.length > 20) throw Error('Use up to 20 keywords.');
  return {
    title,
    description,
    keywords: data.keywords.map((k) => clean(k, 100, 'keywords')),
    openGraph: social(data.openGraph, 'Open Graph'),
    twitter: social(data.twitter, 'Twitter'),
  };
}

export function renderPageCopy(copy: PageCopy, data: Record<string, string>) {
  const fill = (s: string, values = data) =>
    s
      .replace(/{{([a-z_]+)}}/g, (_, key) => (key === 'brand' ? 'MegaRadio' : values[key] || ''))
      .replace(/\s+/g, ' ')
      .trim();
  const title = fill(copy.title) || data.title,
    description = fill(copy.description) || data.description;
  const resolved = { ...data, title, description };
  const social = (v: SocialFields) => ({
    title: fill(v.title, resolved) || title,
    description: fill(v.description, resolved) || description,
    ...(v.image ? { image: v.image } : {}),
  });
  return {
    title,
    description,
    keywords: copy.keywords.map((k) => fill(k, resolved)).filter(Boolean),
    openGraph: social(copy.openGraph),
    twitter: social(copy.twitter),
  };
}
