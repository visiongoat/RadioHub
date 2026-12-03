import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { describe, expect, it } from 'vitest';
import { readStationOrigin, stationNavigationState } from '@/lib/station-navigation';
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
