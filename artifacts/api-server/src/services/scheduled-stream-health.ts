import { streamHealthPolicy as policy } from '../utils/stream-health-policy';
import cron from 'node-cron';
import { performance } from 'node:perf_hooks';
import { getPostgresPool } from '../postgres-runtime';
import { PostgresStreamHealthStore, type HealthObservation } from '../data/postgres-stream-health-store';
import { probeStreamAvailability } from '../utils/station-stream-probe';
import { logger } from '../utils/logger';

export class ScheduledStreamHealth {
  private running = false;
  private lastSeed = 0;
  private initialized = false;
  private lastUtilization = performance.eventLoopUtilization();

  initialize(): void {
    if (this.initialized || process.env.STREAM_HEALTH_ENABLED === 'false') return;
    this.initialized = true;
    cron.schedule(`*/${policy.intervalSeconds} * * * * *`, () => void this.runOnce());
    logger.log(`[stream-health] max ${policy.batchLimit} per ${policy.intervalSeconds}s, concurrency ${policy.concurrency}`);
  }

  async runOnce(): Promise<void> {
    if (this.running) return;
    const pool = getPostgresPool();
    const utilization = performance.eventLoopUtilization(this.lastUtilization);
    this.lastUtilization = performance.eventLoopUtilization();
    // Yield work to real users under pool contention or high event-loop load.
    if (pool.waitingCount > 0 || utilization.utilization > 0.7) return;
    this.running = true;
    try {
      const store = new PostgresStreamHealthStore(pool);
      const now = new Date();
      // The due-index scan is cheap; don't scan the catalogue for new IDs every tick.
      const seed = +now - this.lastSeed >= 15 * 60_000;
      const candidates = await store.claim(now, seed);
      if (seed) this.lastSeed = +now;
      if (!candidates.length) return;
      const results: Array<{ candidate: typeof candidates[number]; observation: HealthObservation }> = [];
      const pending = candidates.slice();
      const worker = async () => {
        while (!pool.waitingCount) {
          const candidate = pending.shift();
          if (!candidate) return;
          try {
            const observation = await probeStreamAvailability(candidate.urls);
            results.push({ candidate, observation });
          } catch {
            // An unexpected probe exception is not evidence against a station.
            await store.release(candidate).catch(() => {});
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(policy.concurrency, candidates.length) }, worker));
      for (const candidate of pending) await store.release(candidate);
      const healthy = results.filter(result => result.observation.outcome === 'healthy').length;
      // Uncertain network results are never negative availability evidence.
      // Retry cohorts naturally contain many 401/403 and geo-restricted streams.
      // Only a widespread transport outage should stop unrelated checks.
      const networkErrors = results.filter(({ observation: o }) =>
        o.outcome === 'inconclusive' && ['network-error', 'deadline-or-cancelled'].includes(o.reason)).length;
      const pause = results.length >= 6 && networkErrors / results.length >= 0.8;
      let changed = 0;
      for (const { candidate, observation } of results) {
        const evidence = pause && observation.outcome === 'failed'
          ? { ...observation, outcome: 'inconclusive' as const, reason: 'batch-outage-circuit' } : observation;
        try {
          if (await store.complete(candidate,evidence)) changed++;
        } catch {
          await store.release(candidate).catch(() => {});
          logger.warn('[stream-health] single result deferred');
        }
      }
      await store.finishBatch({ checked:results.length,healthy,changed,paused:pause },pause);
      if (changed || pause) logger.log(`[stream-health] checked=${results.length} healthy=${healthy} changed=${changed} paused=${pause}`);
    } catch {
      // No URLs, credentials, provider bodies or unbounded error logs.
      logger.warn('[stream-health] bounded cycle deferred; durable queue retained');
    } finally { this.running = false; }
  }
}
export const scheduledStreamHealth = new ScheduledStreamHealth();
