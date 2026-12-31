import { SITEMAP_PRIORITY_LANGUAGES } from '@workspace/seo-shared/seo-config';
import type { StationFilters } from './api';

export type AdminHealthFilter = 'all' | 'working' | 'unavailable' | 'unverified' | 'source-offline';
export const ADMIN_STATION_DEFAULTS: StationFilters = {
  page: 1, limit: 50, search: '', country: '', language: '', genre: '',
  sortBy: 'name', sortOrder: 'asc', aboutEn: 'all', hasDescriptions: 'all', tagsStatus: 'all', hasLogo: 'all', healthStatus: 'all',
};

/** Keep the current page in view, including after page five. */
export function adminStationPageWindow(page: number, totalPages: number): number[] {
  const total = Math.max(0, Math.floor(totalPages));
  if (!total) return [];
  const current = Math.max(1, Math.min(total, Math.floor(page)));
  const start = Math.max(1, Math.min(current - 2, total - 4));
  return Array.from({ length: Math.min(5, total) }, (_, index) => start + index);
}

export function adminStationDescriptionCount(descriptions: unknown): number {
  if (!descriptions || typeof descriptions !== 'object' || Array.isArray(descriptions)) return 0;
  const languages = SITEMAP_PRIORITY_LANGUAGES.universal14;
  return languages.filter(language => {
    const value = (descriptions as Record<string, unknown>)[language];
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      && typeof (value as { full?: unknown }).full === 'string'
      && Boolean((value as { full: string }).full.trim());
  }).length;
}

export function adminStationHealth(station: {
  availabilityStatus?: string; isListVisible?: boolean; lastCheckOk?: boolean; healthSource?: string;
  availabilityCheckedAt?: string; availabilityOutcome?: string;
}) {
  // The server owns the 24-hour validity window and visibility policy.
  // lastCheckOk alone is an upstream observation, never a local verdict.
  if (station.availabilityStatus === 'unavailable' && station.isListVisible === false) {
    return { label: 'Hidden', tone: 'offline', detail: 'The stream is unavailable and hidden from station lists. Its address is kept.' } as const;
  }
  if (station.availabilityStatus === 'working') {
    return { label: 'Working', tone: 'working', detail: 'MegaRadio confirmed this stream within the past 24 hours.' } as const;
  }
  if (!station.availabilityCheckedAt) {
    return { label: 'Not checked', tone: 'unverified', detail: 'No MegaRadio stream check is recorded. The station stays listed.' } as const;
  }
  if (station.availabilityOutcome === 'healthy') {
    return { label: 'Check expired', tone: 'unverified', detail: 'The last successful check is outside the 24-hour window. The station stays listed.' } as const;
  }
  return { label: 'Inconclusive', tone: 'unverified', detail: 'The latest check did not confirm playback. The station stays listed until an outage is confirmed.' } as const;
}

export const aboutFilters: [NonNullable<StationFilters['aboutEn']>, string][] = [
  ['all', 'All stations'],
  ['present', 'Has About text'],
  ['missing', 'Missing About text'],
  ['missing-meta', 'Missing SEO description'],
  ['pilot', 'All pilot stations'],
  ['snapshot-diff', 'Web differences at review'],
  ['draft', 'Draft ready'],
  ['applied', 'Reviewed'],
  ['changed', 'Changed since review'],
];
