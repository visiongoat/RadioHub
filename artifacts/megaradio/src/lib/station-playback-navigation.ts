import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { getLanguageFromPath, getStationCountryQuery } from '@workspace/seo-shared/seo-config';
import { isStationInformationPage } from '@workspace/seo-shared/station-page-copy';
import { isExplicitlyFailedStation } from '@/utils/station-availability';
import { readStationOrigin } from './station-navigation';

export type StationHistory = { stations: Station[]; index: number };

export function recordStationVisit(history: StationHistory, station: Station, index?: number): StationHistory {
  const position = index ?? history.index;
  if (history.stations[position]?._id === station._id) return { ...history, index: position };
  const stations = [...history.stations.slice(0, history.index + 1), station].slice(-50);
  return { stations, index: stations.length - 1 };
}

export function getStationHistoryStep(history: StationHistory, stationId: string, direction: 1 | -1) {
  const current = history.stations[history.index];
  if (!current || (direction === 1 && current._id !== stationId)) return;
  const index = direction === -1 && current._id !== stationId ? history.index : history.index + direction;
  const station = history.stations[index];
  return station ? { station, index } : undefined;
}

export function stationPlaybackScope() {
  const countryPreference = localStorage.getItem('selectedCountry');
  const country = countryPreference && !/^(all|global)$/i.test(countryPreference)
    ? getStationCountryQuery({ country: countryPreference }) : undefined;
  const origin = readStationOrigin(window.history.state, window.location.pathname);
  const path = getLanguageFromPath(origin?.split('?')[0] || window.location.pathname).cleanPath;
  const genre = /^\/genres\/([^/]+)\/?$/.exec(path)?.[1];
  return { country, genre };
}

export function pickStationCandidate(stations: Station[], excluded: Set<string>) {
  return stations.find(station => station?._id && !excluded.has(station._id)
    && !isExplicitlyFailedStation(station) && !isStationInformationPage(station) && (station.urlResolved || station.url));
}

export async function findNextStation(station: Station, scope: ReturnType<typeof stationPlaybackScope>, excluded: Set<string>, signal: AbortSignal) {
  const read = async (path: string, params: Record<string, string>) => {
    try {
      const response = await fetch(`${path}?${new URLSearchParams(params)}`, { signal });
      if (!response.ok) return [];
      const result = await response.json();
      const rows = Array.isArray(result) ? result : result.stations;
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  };
  const country: Record<string, string> = scope.country ? { country: scope.country } : {};
  if (scope.genre) {
    return pickStationCandidate(await read(`/api/genres/${encodeURIComponent(scope.genre)}/stations`, { limit: '60', page: '1', ...country }), excluded);
  }
  const related: Station[] = await read(`/api/stations/similar/${encodeURIComponent(station._id)}`, { limit: '20' });
  const matching = scope.country ? related.filter(candidate => getStationCountryQuery(candidate) === scope.country) : related;
  if (signal.aborted) return;
  return pickStationCandidate(matching, excluded)
    || pickStationCandidate(await read('/api/stations/popular', { limit: '50', ...country }), excluded);
}
