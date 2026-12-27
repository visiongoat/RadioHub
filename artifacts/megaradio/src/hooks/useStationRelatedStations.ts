import { useCallback, useEffect, useState, type SetStateAction } from 'react';
import { getStationCountryIdentity, getStationCountryQuery } from '@workspace/seo-shared/seo-config';
import { relatedGenre, similarStations, stationGenres, SIMILAR_LIMIT, type GenrePool, type RelatedStation } from '@/lib/similar-stations';

interface ListState { scope: string; stations: RelatedStation[]; loading: boolean; total: number }
const emptyStations: RelatedStation[] = [];

export function useStationRelatedStations(station: RelatedStation | undefined, targetCountry?: string, routeIdentity?: string) {
  const id = station?._id;
  const country = getStationCountryQuery(station || {});
  const countryCode = station?.countryCode;
  const selectedCountry = /^(all|global|worldwide)$/i.test(targetCountry?.trim() || '') ? 'global'
    : getStationCountryQuery({ country: targetCountry });
  const { name, url, urlResolved } = station ?? {};
  const genreKey = stationGenres(station).join(',');
  const similarScope = JSON.stringify([routeIdentity, id, selectedCountry, countryCode, genreKey, name, url, urlResolved]);
  const countryScope = JSON.stringify([routeIdentity, id, country, countryCode]);
  const [similar, setSimilar] = useState<ListState>({ scope: '', stations: [], loading: false, total: 0 });
  const [countryList, setCountryList] = useState<ListState>({ scope: '', stations: [], loading: false, total: 0 });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setSimilar({ scope: similarScope, stations: [], loading: !!id && !!genreKey && !!selectedCountry, total: 0 });
    if (!id || !genreKey || !selectedCountry) return;
    const source = { _id: id, name, url, urlResolved };
    const genres = genreKey.split(',');
    const scope = getStationCountryIdentity({ country: selectedCountry });
    const fetchGenre = async (genre: string): Promise<GenrePool | null> => {
      // Both requests share the same country, including when a genre is sparse.
      const params = new URLSearchParams({ countryName: selectedCountry, genre, page: '1', limit: '30' });
      const response = await fetch(`/api/stations/precomputed?${params}&slim=1`, { signal });
      if (signal.aborted || !response.ok) return null;
      const result = await response.json();
      if (signal.aborted || !Array.isArray(result?.data)) return null;
      const stations = result.data.filter((row: RelatedStation) => {
        if (!row?._id) return false;
        if (!scope) return true; // Explicit Global selection.
        const identity = getStationCountryIdentity(row);
        return scope.code && identity?.code ? identity.code === scope.code
          : identity?.name.toLowerCase() === scope.name.toLowerCase();
      });
      return { genre, stations };
    };
    const load = async () => {
      const first = await fetchGenre(genres[0]).catch(() => null);
      if (signal.aborted) return;
      const stations = first ? similarStations(source, genres, [first]) : [];
      const next = first && scope && stations.length < SIMILAR_LIMIT ? relatedGenre(genres) : undefined;
      setSimilar({ scope: similarScope, stations, loading: !!next && !stations.length, total: stations.length });
      if (!first || !next) return;

      // Preserve exact matches while the optional local style is loading.
      const extra = await fetchGenre(next).catch(() => null);
      if (signal.aborted) return;
      const combined = extra ? similarStations(source, genres, [first, extra]) : stations;
      setSimilar({ scope: similarScope, stations: combined, loading: false, total: combined.length });
    };
    void load();
    return () => controller.abort();
  }, [similarScope, id, selectedCountry, genreKey, name, url, urlResolved]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setCountryList({ scope: countryScope, stations: [], loading: !!id && !!country, total: 0 });
    if (!id || !country) return () => { active = false; controller.abort(); };

    const load = async () => {
      try {
        const params = new URLSearchParams({ countryName: country, page: '1', limit: '60' });
        const response = await fetch(`/api/stations/precomputed?${params}&slim=1`, { signal: controller.signal });
        if (!active) return;
        if (!response.ok) throw new Error('Failed to fetch country stations');
        const result = await response.json();
        if (!active) return;
        const stations = (result.data || []).filter((candidate: RelatedStation) => candidate._id !== id);
        setCountryList({ scope: countryScope, stations, loading: false, total: result.pagination?.total || stations.length });
      } catch {
        if (active) setCountryList({ scope: countryScope, stations: [], loading: false, total: 0 });
      }
    };
    void load();
    return () => { active = false; controller.abort(); };
  }, [countryScope, id, country]);

  // Effects run after render: never expose a previous scope's rows/count even
  // for the first paint of the next station, country, or tag selection.
  return {
    allSimilarStations: similar.scope === similarScope ? similar.stations : emptyStations,
    loadingSimilar: similar.scope === similarScope ? similar.loading : !!id && !!genreKey && !!selectedCountry,
    allCountryStations: countryList.scope === countryScope ? countryList.stations : emptyStations,
    loadingCountry: countryList.scope === countryScope ? countryList.loading : !!id && !!country,
    countryStationsTotal: countryList.scope === countryScope ? countryList.total : 0,
  };
}

export function useStationDetailExpansion(routeIdentity?: string, stationId?: string) {
  const scope = JSON.stringify([routeIdentity, stationId]);
  const [state, setState] = useState({ scope, about: false, more: 0 });
  const current = state.scope === scope ? state : { scope, about: false, more: 0 };
  useEffect(() => {
    setState(previous => previous.scope === scope ? previous : { scope, about: false, more: 0 });
  }, [scope]);
  const setIsAboutExpanded = useCallback((value: SetStateAction<boolean>) => {
    setState(previous => {
      const current = previous.scope === scope ? previous : { scope, about: false, more: 0 };
      return { ...current, about: typeof value === 'function' ? value(current.about) : value };
    });
  }, [scope]);
  const setShowMoreCountryCount = useCallback((value: SetStateAction<number>) => {
    setState(previous => {
      const current = previous.scope === scope ? previous : { scope, about: false, more: 0 };
      return { ...current, more: typeof value === 'function' ? value(current.more) : value };
    });
  }, [scope]);
  return { isAboutExpanded: current.about, setIsAboutExpanded, showMoreCountryCount: current.more, setShowMoreCountryCount };
}
