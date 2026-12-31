import { getPostgresPool } from '../postgres-runtime';
import { PostgresStreamHealthStore } from '../data/postgres-stream-health-store';
import { probeStreamAvailability } from '../utils/station-stream-probe';
import { logger } from '../utils/logger';

const COOLDOWN_MS = 5 * 60_000;
const MAX_PENDING = 48;
const MAX_ACTIVE = 2;
const recent = new Map<string, number>();
const pending = new Map<string, number>();
let active = 0;

// A client can request verification, never declare a stream healthy or select
// a URL. An offline listening outbox, fabricated duration or failed probe must
// not edit the catalogue. This lane cannot consume scheduled or admin leases.
export async function verifyListenerStream(id: string): Promise<void> {
  const pool = getPostgresPool();
  if (pool.waitingCount) return;
  const store = new PostgresStreamHealthStore(pool);
  const candidate = await store.claimOne(id, new Date(), 'listener');
  if (typeof candidate === 'string') return;
  try {
    const evidence = await probeStreamAvailability(candidate.urls);
    if (evidence.outcome === 'healthy') {
      await store.complete(candidate, { ...evidence, reason: 'listener-' + evidence.reason });
      return;
    }
  } catch {
    logger.warn('[stream-health] listener verification deferred');
  }
  await store.release(candidate);
}

function drain(): void {
  while (active < MAX_ACTIVE && pending.size) {
    const [id, at] = pending.entries().next().value!;
    pending.delete(id);
    if (Date.now() - at > 30_000) continue;
    active++;
    void verifyListenerStream(id)
      .catch(() => logger.warn('[stream-health] listener verification skipped'))
      .finally(() => { active--; drain(); });
  }
}

export function onListenerPlayback(stationId: string): void {
  if (process.env.STREAM_HEALTH_ENABLED === 'false' || process.env.BACKGROUND_JOBS_ENABLED === 'false'
    || !/^[a-zA-Z0-9_-]{1,128}$/.test(stationId) || pending.size >= MAX_PENDING) return;
  const now = Date.now();
  if ((recent.get(stationId) ?? 0) > now) return;
  recent.delete(stationId);
  if (recent.size >= 4096) recent.delete(recent.keys().next().value!);
  recent.set(stationId, now + COOLDOWN_MS);
  pending.set(stationId, now);
  drain();
}
