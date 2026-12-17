import CacheManager from '../cache';
import { getHomePopularityMetrics } from '../data/home-popular-store';
import { logger } from '../utils/logger';

import { activityShortlists, type Snapshot, type HomeActivity } from '../utils/home-popularity';

const snapshotKey = 'home:activity:v1';
let retryAfter = 0;
async function loadSnapshot(): Promise<Snapshot> {
  try {
    return activityShortlists(await getHomePopularityMetrics());
  } catch (error) {
    // Also cover a cold loader which fails after the initial response deadline.
    retryAfter = Date.now() + 60_000;
    logger.warn('Home activity unavailable, retaining catalog popularity', (error as Error)?.message);
    throw error;
  }
}

export async function homeActivity(country?: string): Promise<HomeActivity> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const snapshot = await Promise.race([
      // During backoff keep the previous aggregate until its normal expiry.
      Date.now() < retryAfter
        ? CacheManager.getSWR<Snapshot>(snapshotKey)
        : CacheManager.getOrSetSWR<Snapshot>(snapshotKey, loadSnapshot, {freshTtl: 600, staleTtl: 1800}),
      // Leave a slow cold query running to warm later visits. The existing
      // popularity ranking remains usable even during a telemetry outage.
      new Promise<Snapshot>(resolve => { timeout = setTimeout(() => resolve([]), 250); }),
    ]);
    const key = country?.trim().toLowerCase() || '';
    return new Map(snapshot?.find(([scope]) => scope === key)?.[1]);
  } catch {
    return new Map();
  } finally { clearTimeout(timeout); }
}
