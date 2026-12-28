import { genreDisplayName } from '@workspace/seo-shared/genre-localization';

export const changeLabels = {
  genres: ['Türler', 'Genres', 'Genres'],
  name: ['Radyo adı', 'Station name', 'Sendername'],
  logoUrl: ['Logo bağlantısı', 'Logo URL', 'Logo-URL'],
  streamUrl: ['Yayın adresi', 'Stream URL', 'Stream-URL'],
  website: ['İnternet sitesi', 'Website', 'Webseite'],
  description: ['Radyo hakkında', 'About the station', 'Über den Sender'],
  country: ['Ülke', 'Country', 'Land'],
  city: ['Şehir', 'City', 'Stadt'],
  language: ['Yayın dili', 'Broadcast language', 'Sendesprache'],
  frequency: ['Frekans', 'Frequency', 'Frequenz'],
  bitrate: ['Bit hızı (kbps)', 'Bitrate (kbps)', 'Bitrate (kbps)'],
  codec: ['Ses formatı', 'Audio format', 'Audioformat'],
  mediaGroup: ['Medya grubu', 'Media group', 'Mediengruppe'],
  socialUrl: ['Sosyal medya', 'Social link', 'Social Media'],
  other: ['Diğer bilgiler', 'Other details', 'Weitere Angaben'],
  sourceUrl: ['Kaynak bağlantısı', 'Source URL', 'Quellenlink'],
} as const;

export type Field = Exclude<keyof typeof changeLabels, 'sourceUrl'>;
export type Changes = Partial<Record<Exclude<Field, 'genres' | 'bitrate'>, string>> & {
  genres?: string[];
  bitrate?: number;
  sourceUrl?: string;
};
export type StationInfo = {
  _id: string;
  name: string;
  favicon?: string;
  country?: string;
  slug?: string;
  tags?: string;
  city?: string;
  state?: string;
  language?: string;
  codec?: string;
  bitrate?: number;
  homepage?: string;
  url?: string;
  urlResolved?: string;
  description?: string;
};
export const changeFields = (Object.keys(changeLabels) as (keyof typeof changeLabels)[]).filter(
  (key): key is Field => key !== 'sourceUrl',
);

export function currentInfo(station: StationInfo): Changes {
  const tags = typeof station.tags === 'string' ? station.tags.split(/[,;]/) : [];
  return {
    name: station.name,
    genres: [
      ...new Set(
        tags
          .map((s) =>
            s
              .normalize('NFKC')
              .trim()
              .toLowerCase()
              .replace(/[\s_]+/g, '-'),
          )
          .filter(Boolean),
      ),
    ],
    logoUrl: station.favicon,
    streamUrl: station.url || station.urlResolved,
    website: station.homepage,
    country: station.country,
    city: station.city || station.state,
    language: station.language,
    description: station.description,
    bitrate: station.bitrate,
    codec: station.codec,
  };
}

export function asText(value: Changes[keyof Changes], language: string) {
  return Array.isArray(value)
    ? value.map((slug) => genreDisplayName({ slug, name: slug.replaceAll('-', ' ') }, language)).join(', ')
    : String(value ?? '');
}

export function changedFields(current: Changes, draft: Changes): Changes {
  const entries: [Field, string | number | string[]][] = [];
  for (const key of changeFields) {
    const value = draft[key];
    if (Array.isArray(value)) {
      if (
        value.length &&
        (current.genres?.length !== value.length || value.some((g) => !current.genres?.includes(g)))
      ) {
        entries.push([key, value]);
      }
    } else {
      const proposed = typeof value === 'string' ? value.trim() : value;
      if (proposed && proposed !== current[key]) entries.push([key, proposed]);
    }
  }
  return Object.fromEntries(entries);
}
