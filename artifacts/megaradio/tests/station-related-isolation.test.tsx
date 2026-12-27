import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { useStationRelatedStations, useStationDetailExpansion } from '../src/hooks/useStationRelatedStations';

type Request = { url: URL; signal: AbortSignal; resolve: (response: any) => void; reject: (error: Error) => void };
let requests: Request[];
beforeEach(() => {
  requests = [];
  vi.stubGlobal('fetch', vi.fn((url: string, options: RequestInit) => new Promise((resolve, reject) => {
    requests.push({ url: new URL(url, 'https://fixture.test'), signal: options.signal!, resolve, reject });
  })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const a = { _id: 'A', country: 'Austria', tags: 'rock' };
const b = { _id: 'B', country: 'Germany', tags: 'jazz' };
const rows = (prefix: string, count: number, tags = 'rock') => Array.from({ length: count }, (_, n) => ({ _id: `${prefix}${n}`, tags, name: `${prefix}${n} station`, url: `https://radio.example/${prefix}${n}` }));
const request = (country: string, limit: number) => requests.find(r => r.url.searchParams.get('countryName') === country && r.url.searchParams.get('limit') === String(limit))!;
const respond = async (r: Request, data: any[], total = data.length) => {
  const country = r.url.searchParams.get('countryName');
  const results = r.url.searchParams.has('genre') && country !== 'global'
    ? data.map(row => ({ country, ...row })) : data;
  await act(async () => { r.resolve({ ok: true, json: async () => ({ data: results, pagination: { total } }) }); });
};

it('aborts both old requests and ignores late A results without launching an obsolete genre fallback', async () => {
  const view = renderHook(({ station }) => useStationRelatedStations(station, station.country, station._id), { initialProps: { station: a } });
  const aRequests = [...requests];
  view.rerender({ station: b });
  expect(aRequests.every(r => r.signal.aborted)).toBe(true);
  expect(view.result.current).toMatchObject({ allSimilarStations: [], allCountryStations: [], countryStationsTotal: 0, loadingSimilar: true, loadingCountry: true });
  await respond(request('Germany', 30), rows('B-similar-', 15, 'jazz'));
  await respond(request('Germany', 60), rows('B-country-', 30), 800);
  await respond(aRequests[0], rows('A-late-', 2));
  await respond(aRequests[1], rows('A-late-country-', 20), 900);
  expect(requests).toHaveLength(4); // Stale A must not start a related genre request.
  expect(view.result.current.allSimilarStations.map(s => s._id)).toEqual(rows('B-similar-', 12).map(s => s._id));
  expect(view.result.current.allCountryStations).toHaveLength(30);
  expect(view.result.current.countryStationsTotal).toBe(800);
  expect(view.result.current.loadingSimilar || view.result.current.loadingCountry).toBe(false);
});

it('never exposes completed A lists during B first render, pending fetch, or failed fetch', async () => {
  const renders: Array<{ id: string; similar: string[]; country: string[]; total: number }> = [];
  const view = renderHook(({ station }) => {
    const state = useStationRelatedStations(station, station.country, station._id);
    renders.push({ id: station._id, similar: state.allSimilarStations.map(s => s._id), country: state.allCountryStations.map(s => s._id), total: state.countryStationsTotal });
    return state;
  }, { initialProps: { station: a } });
  await respond(request('Austria', 30), rows('A-', 12));
  await respond(request('Austria', 60), rows('A-country-', 20), 900);
  view.rerender({ station: b });
  expect(view.result.current.allCountryStations).toEqual([]);
  await act(async () => {
    request('Germany', 30).reject(new Error('network failure'));
    request('Germany', 60).resolve({ ok: false });
  });
  expect(requests).toHaveLength(4);
  expect(view.result.current).toMatchObject({ allSimilarStations: [], allCountryStations: [], countryStationsTotal: 0, loadingSimilar: false, loadingCountry: false });
  expect(renders.filter(render => render.id === 'B').every(render => render.similar.length === 0 && render.country.length === 0 && render.total === 0)).toBe(true);
});

it('clears lists/count for missing station or missing country instead of retaining the prior page', async () => {
  const view = renderHook(({ station }: { station: typeof a | undefined }) => useStationRelatedStations(station, station?.country), { initialProps: { station: a as typeof a | undefined } });
  await respond(request('Austria', 30), rows('A-', 12));
  await respond(request('Austria', 60), rows('A-country-', 20), 900);
  view.rerender({ station: { _id: 'B', country: '', tags: '' } });
  expect(view.result.current).toMatchObject({ allSimilarStations: [], allCountryStations: [], countryStationsTotal: 0, loadingSimilar: false, loadingCountry: false });
  view.rerender({ station: undefined });
  expect(view.result.current).toMatchObject({ allSimilarStations: [], allCountryStations: [], loadingSimilar: false, loadingCountry: false });
  expect(requests).toHaveLength(2);
});

it('checks identity again after an already-started response body resolves', async () => {
  let finishBody!: (body: any) => void;
  const body = new Promise(resolve => { finishBody = resolve; });
  const view = renderHook(({ station }) => useStationRelatedStations(station, station.country), { initialProps: { station: a } });
  await act(async () => { request('Austria', 30).resolve({ ok: true, json: () => body }); });
  view.rerender({ station: b });
  await act(async () => { finishBody({ data: rows('A-', 2) }); });
  expect(requests).toHaveLength(4);
  expect(view.result.current.allSimilarStations).toEqual([]);
  expect(view.result.current.loadingSimilar).toBe(true);
});

it('keeps only three domestic sports matches without padding with global sports, hits or talk', async () => {
  const lig = { _id: 'lig', name: 'Lig Radyo', country: 'Türkiye', genres: ['sports','talk'], tags: 'sports,talk' };
  const view = renderHook(() => useStationRelatedStations(lig, 'Türkiye'));
  const local = request('Türkiye', 30);
  expect(local.url.searchParams.get('genre')).toBe('sports');
  expect(request('Türkiye', 60).url.searchParams.has('genre')).toBe(false);
  const hits = { _id: 'hits', name: 'Top Hits', url: 'https://hits.example', tags: 'pop' };
  const sport = { _id: 'spor', name: 'Radyo Spor', url: 'https://spor.example', tags: 'Sports,Talk' };
  const mixed = { _id: 'mixed', name: 'Mixed', url: 'https://mixed.example', tags: 'news,talk,sports' };
  const talk = { _id: 'talk', name: 'Talk', url: 'https://talk.example', tags: 'news,talk' };
  const gol = { _id: 'gol', name: 'Radyo Gol', url: 'https://gol.example', genres: ['sports', 'talk'] };
  await respond(local, [lig, hits, mixed, sport, talk, gol,
    { ...rows('foreign-', 1, 'sports')[0], countryCode: 'DE' },
    { ...rows('unknown-', 1, 'sports')[0], country: undefined },
  ]);
  const ids = () => view.result.current.allSimilarStations.map(s => s._id);
  expect(ids()).toEqual(['spor', 'gol', 'mixed']);
  expect(requests).toHaveLength(2);
  expect(view.result.current.loadingSimilar).toBe(false);
  await respond(request('Türkiye', 60), [lig, hits, talk], 730);
  expect(ids()).toEqual(['spor', 'gol', 'mixed']);
  expect(view.result.current.allCountryStations).toEqual([hits, talk]);
  expect(view.result.current.countryStationsTotal).toBe(730);
  for (const r of requests) {
    expect(r.url.pathname).toBe('/api/stations/precomputed');
    expect(r.url.searchParams.get('page')).toBe('1');
    expect(r.url.searchParams.get('slim')).toBe('1');
  }
});

it('uses one bounded request in global scope and rejects substring-only matches', async () => {
  const station = { ...a, country: undefined };
  const view = renderHook(() => useStationRelatedStations(station, 'all'));
  await respond(request('global', 30), [...rows('wrong-', 2, 'classic-rock'), ...rows('tagged-', 8)]);
  expect(view.result.current.allSimilarStations.map(s => s._id)).toEqual(rows('tagged-', 8).map(s => s._id));
  expect(view.result.current.loadingCountry).toBe(false);
  expect(requests).toHaveLength(1);
});

it('retains local results on related genre failure and cancels stale fallback after genre change', async () => {
  const view = renderHook(({genres}) => useStationRelatedStations({...a, genres}, 'Austria'),
    { initialProps: { genres: ['smooth-jazz'] } });
  await respond(requests[0], rows('local-', 2, 'smooth-jazz'));
  expect(requests[2].url.searchParams.get('genre')).toBe('jazz');
  await act(async () => requests[2].reject(new Error('offline')));
  expect(view.result.current.allSimilarStations).toHaveLength(2);
  view.rerender({ genres: ['hard-rock'] });
  expect(view.result.current.allSimilarStations).toEqual([]);
  await respond(requests[3], rows('hard-', 1, 'hard-rock'));
  const late = requests[4];
  view.rerender({ genres: ['rock'] });
  expect(late.signal.aborted).toBe(true);
  await respond(late, rows('old-', 10, 'rock'));
  expect(view.result.current.allSimilarStations).toEqual([]);
  await respond(requests[5], rows('rock-', 12));
  expect(view.result.current.allSimilarStations).toHaveLength(12);
  expect(requests).toHaveLength(6);
});

it('keeps country discovery separate when no usable genre is available', async () => {
  const view = renderHook(() => useStationRelatedStations({ ...a, tags: 'FM, Music, MP3' }, 'Austria'));
  expect(requests).toHaveLength(1);
  await respond(request('Austria', 60), rows('general-', 15));
  expect(view.result.current.allSimilarStations).toEqual([]);
  expect(view.result.current.loadingSimilar).toBe(false);
  expect(view.result.current.allCountryStations).toHaveLength(15);
});

it('aborts on unmount and never starts a late request or changes another mounted consumer', async () => {
  const view = renderHook(() => useStationRelatedStations(a, 'Austria'));
  view.unmount();
  expect(requests.every(r => r.signal.aborted)).toBe(true);
  await respond(requests[0], rows('late-', 2));
  await act(async () => { requests[1].reject(new Error('late failure')); });
  expect(requests).toHaveLength(2);
});

it('resets about/12→24 expansion immediately for a new station or pending route', () => {
  const snapshots: Array<{ route: string; about: boolean; more: number }> = [];
  const view = renderHook(({ route, id }: { route: string; id?: string }) => {
    const state = useStationDetailExpansion(route, id);
    snapshots.push({ route, about: state.isAboutExpanded, more: state.showMoreCountryCount });
    return state;
  }, { initialProps: { route: 'station-a', id: 'A' as string | undefined } });
  act(() => { view.result.current.setIsAboutExpanded(true); view.result.current.setShowMoreCountryCount(count => count + 1); });
  expect(view.result.current.isAboutExpanded).toBe(true);
  expect(view.result.current.showMoreCountryCount).toBe(1);
  view.rerender({ route: 'station-b', id: undefined });
  expect(view.result.current.isAboutExpanded).toBe(false);
  expect(view.result.current.showMoreCountryCount).toBe(0);
  expect(snapshots.filter(s => s.route === 'station-b').every(s => !s.about && s.more === 0)).toBe(true);
  view.rerender({ route: 'station-b', id: 'B' });
  act(() => { view.result.current.setShowMoreCountryCount(1); });
  view.rerender({ route: 'station-a', id: 'A' });
  expect(view.result.current.showMoreCountryCount).toBe(0);
});

it('keeps the page-level name deduplication and 12/24 display behavior unchanged', () => {
  const source = readFileSync('src/pages/stations/[id].tsx', 'utf8');
  expect(source).toContain('useStationRelatedStations(station, targetCountry, identifier)');
  expect(source).toContain('useStationDetailExpansion(identifier, station?._id)');
  expect(source).toContain('filterSimilarNames(allSimilarStations, currentStationBaseName)');
  expect(source).toContain('filterSimilarNames(filtered, similarBaseNames)');
  expect(source).toContain('showMoreCountryCount === 0 ? 12 : 24');
});

it('keeps exact matches first and admits only the chosen country and related genre up to 12', async () => {
  const view = renderHook(() => useStationRelatedStations({ ...a, tags: 'smooth-jazz' }, 'Türkiye'));
  const exact = rows('smooth-', 2, 'smooth-jazz');
  await respond(request('Türkiye', 30), [
    { ...exact[0], country: 'Turkey' }, { ...exact[1], country: '', countryCode: 'TR' },
    { ...rows('foreign-', 1, 'smooth-jazz')[0], country: 'Austria' },
  ]);
  const ids = () => view.result.current.allSimilarStations.map(row => row._id);
  expect(ids()).toEqual(['smooth-0', 'smooth-1']);
  expect(requests[2].url.searchParams.get('countryName')).toBe('Türkiye');
  expect(requests[2].url.searchParams.get('genre')).toBe('jazz');
  await respond(requests[2], [
    { ...exact[0], tags: 'smooth-jazz,jazz' },
    { ...rows('mirror-', 1, 'jazz')[0], url: exact[1].url },
    { ...rows('foreign-', 1, 'jazz')[0], countryCode: 'AT' },
    ...rows('other-', 1, 'pop'), ...rows('jazz-', 15, 'jazz'),
  ]);
  expect(ids()).toEqual(['smooth-0', 'smooth-1', ...rows('jazz-', 10).map(row => row._id)]);
  expect(requests).toHaveLength(3);
});

it('switches between Global and local on the same station and rejects late worldwide results', async () => {
  const pal = { _id: 'pal', country: 'Türkiye', countryCode: 'TR', tags: 'world' };
  const view = renderHook(({ selected }) => useStationRelatedStations(pal, selected), { initialProps: { selected: 'Global' } });
  const abroad = { ...rows('foreign-', 1, 'world')[0], country: 'Germany', countryCode: 'DE' };
  await respond(request('global', 30), [abroad]);
  expect(view.result.current.allSimilarStations).toEqual([abroad]);
  view.rerender({ selected: 'Türkiye' });
  expect(view.result.current.allSimilarStations).toEqual([]);
  await respond(requests[2], [...rows('local-', 3, 'world'), abroad]);
  expect(view.result.current.allSimilarStations).toHaveLength(3);
  view.rerender({ selected: 'all' });
  const late = requests[3];
  expect(late.url.searchParams.get('countryName')).toBe('global');
  view.rerender({ selected: 'TR' });
  expect(late.signal.aborted).toBe(true);
  await respond(requests[4], rows('local-', 3, 'world'));
  await respond(late, [abroad]);
  expect(view.result.current.allSimilarStations.map(row => row._id)).toEqual(['local-0', 'local-1', 'local-2']);
  expect(requests).toHaveLength(5);
});
