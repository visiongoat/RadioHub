import { streamHealthPolicy } from '../utils/stream-health-policy';
import express, { type Express, type Request, type Response, type NextFunction, type RequestHandler, type ErrorRequestHandler } from 'express';
import { isDeepStrictEqual } from 'node:util';
import { PostgresStreamHealthStore } from '../data/postgres-stream-health-store';
import { probeStreamAvailability } from '../utils/station-stream-probe';
import { pgCatalog } from '../data/postgres-catalog-store';
import { assertRecoverableStation, getStreamRecoverySnapshot, probeStationStream } from '../utils/station-health-recovery';
import { performanceCache } from '../performance-cache';
import CacheManager from '../cache';
import { getPostgresPool } from '../postgres-runtime';
import { stationListVisibleSql, stationAvailabilityStatusSql } from '../utils/station-visibility';
import { invalidatePublicStationDetails, stationDetailIdentifiers } from '../services/station-detail-cache';

const invalidBody: ErrorRequestHandler = (_error, _req, res, _next) => {
  res.status(400).json({ error: 'Invalid recovery request' });
};

export function registerAdminStreamHealthRoutes(app: Express, requireAdmin: RequestHandler): void {
  let activeChecks = 0;
  app.post('/api/admin/stations/:id/check-stream', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const id = String(req.params.id);
    // Only the station ID comes from the client. The bounded probe validates
    // stored URLs and every redirect and playlist hop before connecting.
    if (!/^[a-f0-9]{24}$/i.test(id) || (req.body != null && Object.keys(req.body).length)) {
      return void res.status(400).json({ error: 'Provide only a station ID.' });
    }
    if (activeChecks >= 3) return void res.status(429).json({ error: 'Stream checks are busy. Try again shortly.' });
    activeChecks++;
    try {
      const store = new PostgresStreamHealthStore(getPostgresPool());
      const candidate = await store.claimOne(id);
      if (candidate === 'missing') return void res.status(404).json({ error: 'Station not found.' });
      if (candidate === 'blocked') return void res.status(409).json({ error: 'This station is manually blocked.' });
      if (candidate === 'busy') return void res.status(429).json({ error: 'A check is running or just finished. Retry in 10 seconds.' });
      const evidence = await probeStreamAvailability(candidate.urls);
      await store.complete(candidate, evidence);
      const saved = await pgCatalog().findById(id);
      if (!saved || new Date(saved.availabilityCheckedAt).getTime() !== Date.parse(evidence.checkedAt) ||
          saved.availabilityOutcome !== evidence.outcome) {
        return void res.status(409).json({ error: 'Station changed during verification. Refresh and retry.' });
      }
      const cache = await Promise.allSettled([
        Promise.resolve().then(() => performanceCache.invalidateStationCache(saved.slug)),
        invalidatePublicStationDetails(stationDetailIdentifiers(saved)),
        Promise.resolve().then(() => CacheManager.clearByPattern('admin_stations:')),
      ]);
      res.json({
        stationId: id, availabilityStatus: saved.availabilityStatus, isListVisible: saved.isListVisible,
        availabilityOutcome: saved.availabilityOutcome, availabilityCheckedAt: saved.availabilityCheckedAt,
        cacheInvalidated: cache.every(item => item.status === 'fulfilled'),
      });
    } catch {
      res.status(503).json({ error: 'Could not verify the stream. Please retry shortly.' });
    } finally { activeChecks--; }
  });

  app.get('/api/admin/stream-health/status', requireAdmin, async (_req, res) => {
    res.set('Cache-Control','no-store');
    try {
      const query = { text:`SELECT c.last_run_at,c.next_run_at,c.summary,
        (SELECT count(*)::int FROM station_stream_health) tracked,
        (SELECT count(*)::int FROM station_stream_health WHERE next_check_at<=now()) due,
        (SELECT count(*)::int FROM stations s WHERE NOT ${stationListVisibleSql('s')}) hidden_from_lists,
        (SELECT count(*)::int FROM stations WHERE last_check_ok IS FALSE AND (source->>'healthSource') IS DISTINCT FROM 'manual-unchecked') source_flagged_offline,
        (SELECT count(*)::int FROM stations s WHERE (${stationAvailabilityStatusSql('s')})='working') locally_verified_working,
        (SELECT count(*)::int FROM stations s WHERE (${stationAvailabilityStatusSql('s')})='unverified') unverified
        FROM station_stream_health_control c WHERE c.id=1`, query_timeout:2000 };
      const result = await getPostgresPool().query(query);
      res.json({ enabled:process.env.STREAM_HEALTH_ENABLED!=='false' && process.env.BACKGROUND_JOBS_ENABLED!=='false',
        ...streamHealthPolicy,sampleByteLimit:65_536,probeDeadlineMs:8000,
        healthyRecheckDays:streamHealthPolicy.healthyRecheckHours/24,...result.rows[0] });
    } catch { res.status(503).json({error:'Health status is temporarily unavailable'}); }
  });
  app.post('/api/admin/stations/:id/recover-stream-health', requireAdmin,
    (_req: Request, res: Response, next: NextFunction) => { res.set('Cache-Control', 'no-store'); next(); },
    express.json({ limit: '32kb' }), async (req: Request, res: Response) => {
      const id = String(req.params.id), body = req.body;
      if (!/^[a-f0-9]{24}$/i.test(id) || !body || typeof body !== 'object' || Array.isArray(body) ||
          Object.keys(body).sort().join(',') !== 'confirmRecovery,expected' || body.confirmRecovery !== true ||
          !body.expected || typeof body.expected !== 'object' || Array.isArray(body.expected) ||
          Buffer.byteLength(JSON.stringify(body), 'utf8') > 32 * 1024) {
        return void res.status(400).json({ error: 'Invalid recovery request' });
      }
      let station;
      try { station = await pgCatalog().findById(id); }
      catch { return void res.status(503).json({ error: 'Station is temporarily unavailable' }); }
      if (!station) return void res.status(404).json({ error: 'Station not found' });
      if (!isDeepStrictEqual(getStreamRecoverySnapshot(station), body.expected)) {
        return void res.status(409).json({ error: 'Station changed; reload before recovering' });
      }
      let evidence;
      try {
        assertRecoverableStation(station);
        evidence = await probeStationStream([station.urlResolved, station.url].filter(Boolean));
      } catch { return void res.status(422).json({ error: 'Station recovery could not be verified' }); }
      let result;
      try { result = await pgCatalog().recoverStreamHealth(id, body.expected, evidence); }
      catch { return void res.status(503).json({ error: 'Recovery update is temporarily unavailable' }); }
      if (result.status === 'missing') return void res.status(404).json({ error: 'Station not found' });
      if (result.status === 'conflict') return void res.status(409).json({ error: 'Station changed; reload before recovering' });
      if (result.status === 'rejected') return void res.status(422).json({ error: 'Station recovery could not be verified' });
      const saved = result.station;
      const cacheResults = await Promise.allSettled([
        Promise.resolve().then(() => performanceCache.invalidateStationCache(saved.slug)),
        invalidatePublicStationDetails(stationDetailIdentifiers(station, saved)),
        Promise.resolve().then(() => CacheManager.clearByPattern('admin_stations:')),
      ]);
      // The native transaction has committed. Cache failures must not invite a
      // duplicate mutation; other services' memory/CDN entries keep their TTL.
      const cacheInvalidated = cacheResults.every(result => result.status === 'fulfilled');
      res.json({ success: true, stationId: saved._id, slug: saved.slug, noIndex: saved.noIndex,
        lastCheckOk: saved.lastCheckOk, isListVisible:saved.isListVisible,
        availabilityStatus:saved.availabilityStatus, checkedAt: evidence.checkedAt, cacheInvalidated,
        ...(!cacheInvalidated ? { cacheWarning: 'Recovery committed; some cached views may refresh later' } : {}) });
    }, invalidBody);
}
