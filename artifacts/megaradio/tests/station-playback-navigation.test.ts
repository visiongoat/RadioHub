import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { describe, expect, it } from 'vitest';
import { consumeStationSelection, readStationOrigin, stationNavigationState, stationSelectionState } from '@/lib/station-navigation';
import { getStationHistoryStep, pickStationCandidate, recordStationVisit } from '@/lib/station-playback-navigation';

const site = 'https://themegaradio.com';
const stationUrl = new URL('/tr/istasyon/example', site);

describe('station navigation history', () => {
  it('retains the exact catalog URL and carries it between station details', () => {
    const catalog = new URL('/tr/turler/religious?page=2', site);
    const station = new URL('/tr/istasyon/first', site);
    const state = stationNavigationState(catalog, station, null, { scroll: 49 });
    expect(state).toEqual({ stationOrigin: '/tr/turler/religious?page=2', scroll: 49 });
    expect(stationNavigationState(station, stationUrl, state, undefined)).toEqual({
      stationOrigin: '/tr/turler/religious?page=2',
    });
  });

  it('preserves non-station destinations and rejects unrelated, cross-locale or external origins', () => {
    const state = { from: 'search' };
    expect(stationNavigationState(new URL('/tr/turler', site), new URL('/tr/iletisim', site), null, state)).toBe(state);
    for (const path of ['/de/genres/rock', '/tr/pay', '//outside.test/tr', '/tr/istasyon/other']) {
      expect(readStationOrigin({ stationOrigin: path }, stationUrl.pathname)).toBeUndefined();
    }
  });

  it('offers the selected detail page one playback attempt while retaining its catalog origin', () => {
    const catalog = new URL('/tr/turler/pop', site);
    const origin = stationNavigationState(catalog, stationUrl, null, undefined);
    const state = stationSelectionState(catalog, stationUrl, origin, true, false);
    expect(readStationOrigin(state, stationUrl.pathname)).toBe(catalog.pathname);
    expect(consumeStationSelection(new URL('/tr/istasyon/another', site).href, state)).toBe(false);
    expect(consumeStationSelection(stationUrl.href, state)).toBe(true);
    expect(consumeStationSelection(stationUrl.href, state)).toBe(false);
  });

  it('cancels selection on a newer navigation and ignores language changes or passive visits', () => {
    const catalog = new URL('/tr/search?q=radio', site);
    const selection = stationSelectionState(catalog, stationUrl, undefined, true, false);
    stationSelectionState(stationUrl, catalog, undefined, true, false);
    expect(consumeStationSelection(stationUrl.href, selection)).toBe(false);
    expect(stationSelectionState(catalog, stationUrl, undefined, false, false)).toBeUndefined();
    expect(stationSelectionState(stationUrl, new URL('/en/station/example', site), undefined, true, false)).toBeUndefined();
  });

  it('retains the selection through the canonical ID redirect only', () => {
    const catalog = new URL('/tr', site);
    const idUrl = new URL('/tr/istasyon/123456789012345678901234', site);
    const state = stationSelectionState(catalog, idUrl, undefined, true, false);
    const canonical = stationSelectionState(idUrl, stationUrl, state, false, true);
    expect(consumeStationSelection(idUrl.href, state)).toBe(false);
    expect(consumeStationSelection(stationUrl.href, canonical)).toBe(true);
    expect(stationSelectionState(idUrl, stationUrl, undefined, false, true)).toBeUndefined();
  });
});

const row = (_id: string, url = 'https://audio.example.test/live') => ({ _id, name: _id, url }) as Station;

describe('station playback navigation', () => {
  it('replays a valid previous and forward selection without duplicating history', () => {
    const a = row('a');
    const b = row('b');
    const history = recordStationVisit(recordStationVisit({ stations: [], index: -1 }, a), b);
    expect(getStationHistoryStep(history, b._id, -1)).toEqual({ station: a, index: 0 });
    const back = recordStationVisit(history, a, 0);
    expect(getStationHistoryStep(back, a._id, 1)).toEqual({ station: b, index: 1 });
    expect(back.stations).toEqual([a, b]);
    expect(recordStationVisit(back, row('c')).stations.map(s => s._id)).toEqual(['a', 'c']);
  });

  it('skips recently played and missing-stream candidates without changing list order', () => {
    const next = pickStationCandidate([row('missing', ''), row('recent'), row('next'), row('last')], new Set(['recent']));
    expect(next?._id).toBe('next');
  });
});
