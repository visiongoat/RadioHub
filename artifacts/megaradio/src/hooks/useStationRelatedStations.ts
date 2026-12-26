import { useCallback, useEffect, useState, type SetStateAction } from 'react';
import { getStationCountryQuery } from '@workspace/seo-shared/seo-config';
import { similarStations, stationGenres, SIMILAR_LIMIT, type RelatedStation } from '@/lib/similar-stations';

interface ListState { scope: string; stations: RelatedStation[]; loading: boolean; total: number }
const emptyStations: RelatedStation[] = [];

export function useStationRelatedStations(station: RelatedStation | undefined, targetCountry?: string, routeIdentity?: string) {
  const id = station?._id;
  const country = getStationCountryQuery(station || {});
  const countryCode = station?.countryCode;
  const selectedCountry = targetCountry === 'all' || targetCountry === 'global' ? 'global'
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
    setSimilar({ scope: similarScope, stations: [], loading: !!id && !!genreKey, total: 0 });
    if (!id || !genreKey) return;
    const source = { _id: id, name, url, urlResolved };
    const genres = genreKey.split(',');
    const fetchGenre = async (countryName: string): Promise<RelatedStation[]> => {
      // Filter the full catalogue before pagination, including for niche genres.
      const params = new URLSearchParams({ countryName, genre: genres[0], page: '1', limit: '30' });
      const response = await fetch(`/api/stations/precomputed?${params}&slim=1`, { signal });
      if (signal.aborted || !response.ok) return [];
      const result = await response.json();
      return Array.isArray(result?.data) ? result.data : [];
    };
    const load = async () => {
      const isLocal = !!selectedCountry && selectedCountry !== 'global';
      const first = await fetchGenre(selectedCountry || 'global').catch(() => []);
      if (signal.aborted) return;
      const stations = similarStations(source, genres, [first]);
      const needsMore = isLocal && stations.length < SIMILAR_LIMIT;
      setSimilar({ scope: similarScope, stations, loading: needsMore && !stations.length, total: stations.length });
      if (!needsMore) return;

      // Show local matches immediately, even when the optional request fails.
      const global = await fetchGenre('global').catch(() => []);
      if (signal.aborted) return;
      const combined = similarStations(source, genres, [first, global]);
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
    loadingSimilar: similar.scope === similarScope ? similar.loading : !!id && !!genreKey,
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
