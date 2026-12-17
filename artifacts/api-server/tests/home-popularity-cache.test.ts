import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Snapshot } from '../src/utils/home-popularity';

let snapshot: Snapshot | null = null;
let refreshes = 0;
const cache = {
  getOrSetSWR: async (_key: string, load: () => Promise<Snapshot>) => {
    refreshes++;
    // Simulate a stale response followed by a failed background refresh.
    if (snapshot) {
      await load().catch(() => undefined);
      return snapshot;
    }
    return load();
  },
  getSWR: async () => snapshot,
};
mock.module('../src/cache', { defaultExport: cache });
mock.module('../src/utils/logger', { namedExports: { logger: { warn() {} } } });
mock.module('../src/data/home-popular-store', { namedExports: {
  getHomePopularityMetrics: async () => { throw new Error('test outage'); },
} });
const { homeActivity } = await import('../src/services/home-popularity');

test('a failed refresh preserves the last country snapshot, then uses ordinary popularity after expiry', async () => {
  snapshot = [['austria', [['at', { listeners:3, seconds:110, today:2, yesterday:1, favorites:1 }]]]];
  assert.equal((await homeActivity('Austria')).get('at')?.today, 2);
  assert.equal((await homeActivity('Austria')).get('at')?.today, 2);
  assert.equal((await homeActivity('Germany')).size, 0);
  snapshot = null;
  assert.equal((await homeActivity('Austria')).size, 0);
  assert.equal(refreshes, 1);
});
