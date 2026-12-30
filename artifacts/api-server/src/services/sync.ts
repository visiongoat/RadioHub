import { pgCatalog, pgCreateSyncRun, pgSaveSyncRun, pgSyncLogs, pgSyncBlacklist } from '../data/postgres-catalog-store';
import { buildSyncBlacklist } from '../utils/sync-blacklist';
import { getPostgresPool, getPostgresCoordinationPool } from '../postgres-runtime';
import { getAdminSetting } from '../data/postgres-admin-settings-store';
import { STATION_SYNC_POLICY_KEY, stationIntakeEnabled } from '../utils/station-sync-policy';
import NodeCache from 'node-cache';
import { radioBrowserHealthDate } from '../utils/provider-health-freshness';
import { ImageManager } from './image-manager';
import { logoProcessor } from './logo-processor';
import { logger } from '../utils/logger';
import { fetchWithMirrorFallback, RadioBrowserRequestCancelledError } from './radio-browser-request';
export { fetchWithMirrorFallback } from './radio-browser-request';
import {
  evaluateJunkStation,
  slugifyStationName,
  automaticNoIndexPatch,
} from '../seo/junk-station-rules';

// Cache for sync status
const syncCache = new NodeCache({ stdTTL: 300 });

const REQUIRED_PROVIDER_FIELDS = ['stationuuid', 'name', 'url'] as const;
function invalidProviderFields(station: any): string[] {
  return REQUIRED_PROVIDER_FIELDS.filter(field =>
    typeof station?.[field] !== 'string' || !station[field].trim(),
  );
}

export class SyncService {
  private isRunning = false;
  private lastSyncResult: any = null;
  private imageManager = new ImageManager();
  private activeRun: any = null;
  private stopRequested = false;
  private leaderError: Error | null = null;

  async startSync(): Promise<{ success: boolean; message: string }> {
    if (this.isRunning) {
      return { success: false, message: 'Sync already running' };
    }

    const leader = await getPostgresCoordinationPool().connect();
    let lock;
    try { lock = await leader.query("SELECT pg_try_advisory_lock(hashtext('radiohub-provider-sync')) AS acquired"); }
    catch (error) { leader.release(true); throw error; }
    if (!lock.rows[0]?.acquired) {
      leader.release();
      return { success: false, message: 'Sync already running on another worker' };
    }
    this.isRunning = true;
    this.stopRequested = false;
    this.leaderError = null;
    const onLeaderError = (error: Error) => { this.leaderError = error; };
    leader.on('error', onLeaderError);
    logger.log('🚀 Starting incremental station sync from Radio Browser API...');

    try {
      // Holding the singleton lock proves any previous running row belongs to
      // a terminated worker, not another active replica.
      await leader.query("UPDATE catalog_sync_runs SET status='failed',error='Worker terminated before completion',completed_at=now() WHERE status='running'");
      // Create sync log
      const syncLog = await pgCreateSyncRun();
      this.activeRun = syncLog;

      // Load blacklisted stations to prevent re-import
      logger.log('📋 Loading blacklisted stations...');
      const blacklistedStations = await pgSyncBlacklist();
      const { blacklistedUuids, blacklistedUrls } = buildSyncBlacklist(blacklistedStations);
      logger.log(`🚫 Loaded ${blacklistedUuids.size} blacklisted station UUIDs`);

      // Create indexes for better performance (only if they don't exist)
      logger.log('🔨 Ensuring database indexes...');
      // Indexes are versioned schema migrations, never DDL in a live sync job.
      await getPostgresPool().query("SELECT 1 FROM catalog_sync_runs LIMIT 0");

      // Fetch and process stations page-by-page so we never hold all ~43K records
      // in memory at once. Each 5K-station page is fully processed before the next
      // is fetched — peak heap stays around one page (~10 MB) instead of the full
      // catalog (~200+ MB) which was causing Railway OOM restarts.
      logger.log('📡 Fetching + syncing stations from Radio Browser API (streaming)...');
      const result = { processed: 0, inserted: 0, updated: 0, skipped: 0, invalid: 0, blacklisted: 0, autoFlagged: 0 };
      let totalFetched = 0;
      for await (const pageStations of this.fetchStationPages()) {
        if (await this.isStopRequested()) break;
        totalFetched += pageStations.length;
        const pageResult = await this.syncStationsIncrementally(pageStations, syncLog, blacklistedUuids, blacklistedUrls);
        result.processed   += pageResult.processed;
        result.inserted    += pageResult.inserted;
        result.updated     += pageResult.updated;
        result.skipped     += pageResult.skipped;
        result.invalid     += pageResult.invalid;
        result.blacklisted += pageResult.blacklisted;
        result.autoFlagged += pageResult.autoFlagged;
      }
      logger.log(`📊 Fetched + synced ${totalFetched} stations from API`);

      logger.log(`🚯 Auto-flagged ${result.autoFlagged} junk stations during ingest`);
      
      let cancelled = await this.isStopRequested();
      
      // Update sync log with final status
      syncLog.status = cancelled ? 'stopped' : 'completed';
      syncLog.stationsProcessed = result.processed;
      syncLog.stationsAdded = result.inserted;
      syncLog.stationsUpdated = result.updated;
      syncLog.stationsSkipped = result.skipped + result.blacklisted;
      syncLog.stationsInvalid = result.invalid;
      syncLog.stationsAutoFlagged = result.autoFlagged;
      syncLog.completedAt = new Date();
      await pgSaveSyncRun(syncLog);
      cancelled = syncLog.status !== 'completed';
      // Only the durably completed run can schedule follow-up work. A stale
      // worker or a concurrent cancellation cannot launch jobs after fencing.
      if (!cancelled) {
        this.downloadFaviconsInBackground();
        this.processLogosInBackground();
        this.hydrateMissingTagsInBackground();
      }

      this.lastSyncResult = result;
      this.isRunning = false;

      const totalInDb = await pgCatalog().count();
      logger.log(`Incremental sync ${syncLog.status}`);
      logger.log(`📊 Results: ➕${result.inserted} new, 🔄${result.updated} updated, ⚫${result.blacklisted} blacklisted, ⏭️${result.skipped} skipped`);
      logger.log(`📊 Total stations in database: ${totalInDb}`);
      
      // Refresh the local route lookup only.
      if (!cancelled && result.inserted > 0) {
        setImmediate(async () => {
          try {
            // Newly persisted station URLs must pass the in-memory existence
            // gate immediately, rather than wait for its six-hour refresh.
            const { loadSlugExistence } = await import('../seo/slug-existence');
            await loadSlugExistence();
          } catch (error) {
            logger.log('⚠️ Slug lookup refresh failed (non-blocking):', error);
          }
        });
      }

      return { 
        success: syncLog.status === 'completed',
        message: `Incremental sync ${syncLog.status}: ➕${result.inserted} new, 🔄${result.updated} updated, ⚫${result.blacklisted} blacklisted, ⚠️${result.invalid} invalid skipped | Total: ${totalInDb} stations`
      };

    } catch (error: any) {
      this.isRunning = false;
      const msg = error?.message || String(error);
      logger.error(`Sync failed (run=${this.activeRun?._id || 'not-created'} processed=${this.activeRun?.stationsProcessed || 0} code=${error?.code || 'unknown'}): ${msg}`);
      
      // Log the error
      if (this.activeRun) {
        Object.assign(this.activeRun, { status: 'failed', error: msg, completedAt: new Date() });
        await pgSaveSyncRun(this.activeRun).catch((logError) => logger.error('Sync failure audit could not persist', logError));
      }

      return { success: false, message: `Sync failed: ${error.message}` };
    } finally {
      this.isRunning = false;
      this.activeRun = null;
      syncCache.del('sync-status');
      await leader.query("SELECT pg_advisory_unlock(hashtext('radiohub-provider-sync'))").catch(() => undefined);
      leader.removeListener('error', onLeaderError);
      leader.release(Boolean(this.leaderError));
    }
  }

  private async isStopRequested(): Promise<boolean> {
    if (this.leaderError) throw new Error('PostgreSQL sync leadership lost', { cause: this.leaderError });
    if (this.stopRequested) return true;
    if (!this.activeRun) return false;
    const result = await getPostgresPool().query("SELECT cancel_requested,status FROM catalog_sync_runs WHERE id=$1", [this.activeRun._id]);
    return this.stopRequested = !result.rowCount || result.rows[0].cancel_requested === true || result.rows[0].status !== 'running';
  }

  // Retry only transaction failures PostgreSQL guarantees were rolled back.
  // An ambiguous network error must not replay non-idempotent counter changes.
  private async withPostgresRetry<T>(op: string, fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try { return await fn(); }
      catch (error: any) {
        if (!['40001','40P01'].includes(error?.code) || attempt >= maxAttempts) throw error;
        logger.warn(`Retrying rolled-back PostgreSQL operation ${op}, attempt ${attempt}`);
        await new Promise((resolve) => setTimeout(resolve, Math.min(250 * 2 ** attempt, 4000)));
      }
    }
  }

  // Async generator that yields one page (~5 K stations) at a time.
  // The caller processes each page before the next is fetched, so peak
  // memory is O(one-page) instead of O(entire-catalog).
  private async *fetchStationPages(): AsyncGenerator<any[]> {
    // INCIDENT 2026-05-15 v4: every recent force-sync reported the IDENTICAL
    // 998 processed / 934 updated / 64 skipped / 0 added — i.e. the loop ran
    // exactly ONE batch of ~1000 stations each time. Root cause: the
    // de1.api.radio-browser.info `/json/stations` endpoint NO LONGER returns
    // the full ~60K-station catalog by default — current mirror behaviour is
    // a hard 1000-row cap when no `limit` is provided, which silently
    // truncated the entire ingest. Switch to the documented
    // `/json/stations/search` endpoint with explicit limit + offset
    // pagination so we always pull the full catalog, regardless of any
    // future server-side default change. Stop on the first page that comes
    // back smaller than the requested page size (end of catalog reached).
    const PAGE_SIZE = 5000;
    const MAX_PAGES = 100; // hard ceiling — 500K stations is well above the catalog
    // seen lives here (not in the caller) so cross-page dedup still works,
    // but only the Set itself (UUID strings ~= 4 MB) stays resident — not
    // the full station objects.
    const seen = new Set<string>();

    for (let page = 0; page < MAX_PAGES; page++) {
      const offset = page * PAGE_SIZE;
      let response: { data: any[]; mirror: string };
      try {
        response = await fetchWithMirrorFallback<any[]>(
          (host) => `https://${host}/json/stations/search`,
          {
            // Discovery and bounded retry rounds preserve this exact offset.
            // The helper caps each request at 30s and all attempts at 3 minutes.
            timeout: 30000,
            headers: { 'User-Agent': 'RadioApp/1.0' },
            params: { limit: PAGE_SIZE, offset, hidebroken: false },
          },
          `sync:fetchAllStations p${page + 1}`,
          { shouldStop: () => this.isStopRequested(), retryTransientFailures: true },
        );
      } catch (error) {
        if (error instanceof RadioBrowserRequestCancelledError) return;
        throw error;
      }
      const { data, mirror } = response;
      const rows: any[] = Array.isArray(data) ? data : [];
      if (page === 0) {
        // Explicit cron:nightly trace line — surfaces the chosen mirror in
        // the Railway tail without having to grep for `trying mirror=`.
        logger.log(`🌙 Sync started via mirror=${mirror}`);
      }
      logger.log(`📡 [sync:fetchAllStations] mirror=${mirror} page=${page + 1} rows=${rows.length}`);
      logger.log(
        `📥 Radio-Browser page ${page + 1}: offset=${offset} received=${rows.length}`,
      );
      // Filter + dedupe across pages (mirror occasionally returns dupes near
      // page boundaries when the underlying sort key isn't strictly unique).
      const pageStations: any[] = [];
      for (const station of rows) {
        // Invalid rows reach the batch validator so skips are counted and
        // audited. They must not hide a later valid row with the same UUID.
        if (invalidProviderFields(station).length > 0) {
          pageStations.push(station);
        } else if (!seen.has(station.stationuuid)) {
          seen.add(station.stationuuid);
          pageStations.push(station);
        }
      }
      logger.log(`   ↳ kept ${pageStations.length} new station(s) this page`);
      if (pageStations.length > 0) yield pageStations;
      // End of catalog: a short page means there is no next page.
      if (rows.length < PAGE_SIZE) break;
    }
  }

  /**
   * Helper function to check if a station name is actually a URL
   */
  private isStationNameUrl(name: string | null | undefined): boolean {
    if (!name || typeof name !== 'string') return false;
    
    const lowerName = name.trim().toLowerCase();
    
    // Only match if the name STARTS with a URL protocol or www
    // This avoids false positives like "SmoothJazz.com 64k aac+" which are legitimate station names
    return (
      lowerName.startsWith('http://') ||
      lowerName.startsWith('https://') ||
      lowerName.startsWith('www.') ||
      lowerName.startsWith('ftp://') ||
      lowerName.startsWith('rtmp://') ||
      lowerName.startsWith('rtsp://')
    );
  }

  /**
   * Incremental sync that preserves custom data
   * - New stations: inserted
   * - Existing stations: update ONLY whitelisted fields
   * - Blacklisted stations: skipped
   */
  private async syncStationsIncrementally(
    apiStations: any[], 
    syncLog: any,
    blacklistedUuids: Set<string>,
    blacklistedUrls: Set<string>
  ): Promise<{ processed: number; inserted: number; updated: number; skipped: number; invalid: number; blacklisted: number; autoFlagged: number }> {
    // INCIDENT 2026-05-15: 1000-doc batches were tripping `socketTimeoutMS=15s`
    // on M10 during peak ingest (60K stations). 300-doc batches are well under
    // the timeout budget and let the per-batch retry helper recover from a
    // single blip without losing the whole sync. Override via env if needed.
    const batchSize = Math.max(50, Math.min(2000, Number(process.env.SYNC_BATCH_SIZE) || 300));
    let processed = 0;
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    let invalid = 0;
    let blacklisted = 0;
    let autoFlagged = 0;
    const priorProcessed = syncLog.stationsProcessed || 0;
    const priorSkipped = syncLog.stationsSkipped || 0;
    const priorInvalid = syncLog.stationsInvalid || 0;
    const saveProgress = async (batchNumber: number) => {
      // Counters span all provider pages, including batches containing only
      // rejected rows. Audit progress is best-effort; catalogue writes are not.
      syncLog.stationsProcessed = priorProcessed + processed;
      syncLog.stationsSkipped = priorSkipped + skipped + blacklisted;
      syncLog.stationsInvalid = priorInvalid + invalid;
      try {
        await this.withPostgresRetry(`syncLog.progress.batch${batchNumber}`, () => pgSaveSyncRun(syncLog), 2);
      } catch (err: any) {
        logger.warn(`⚠️ syncLog progress write failed (non-fatal): ${err?.message?.slice(0, 100) || err}`);
      }
    };

    for (let i = 0; i < apiStations.length; i += batchSize) {
      if (await this.isStopRequested()) break;
      const batch = apiStations.slice(i, i + batchSize);
      const invalidBeforeBatch = invalid;
      const invalidFieldsInBatch: Record<string, number> = {};
      
      // Validate untrusted provider rows before any catalogue query/write.
      // One incomplete row must not roll back otherwise valid batch inserts.
      const nonBlacklistedBatch = batch.filter(station => {
        const invalidFields = invalidProviderFields(station);
        if (invalidFields.length > 0) {
          invalid++;
          skipped++;
          syncLog.stationsInvalid = priorInvalid + invalid;
          syncLog.stationsInvalidReasons ||= {};
          syncLog.stationsInvalidSamples ||= [];
          for (const field of invalidFields) {
            invalidFieldsInBatch[field] = (invalidFieldsInBatch[field] || 0) + 1;
            syncLog.stationsInvalidReasons[field] = (syncLog.stationsInvalidReasons[field] || 0) + 1;
          }
          // Bound diagnostic storage and never copy provider URLs/full rows.
          if (syncLog.stationsInvalidSamples.length < 10) {
            syncLog.stationsInvalidSamples.push({
              stationuuid: typeof station?.stationuuid === 'string' ? station.stationuuid.slice(0, 100) : null,
              fields: invalidFields,
            });
          }
          return false;
        }
        // Check blacklist
        const isBlacklisted = blacklistedUuids.has(station.stationuuid) || blacklistedUrls.has(station.url);
        if (isBlacklisted) {
          blacklisted++;
          return false;
        }
        
        // Check if station name is a URL
        if (this.isStationNameUrl(station.name)) {
          skipped++;
          logger.log(`⚠️ Skipped station with URL as name: "${station.name}"`);
          return false;
        }
        
        return true;
      });

      // Keep rejected-row counters together even if a real catalogue failure
      // aborts the valid writes in this batch and the run is saved as failed.
      syncLog.stationsSkipped = priorSkipped + skipped + blacklisted;
      if (invalid > invalidBeforeBatch) {
        logger.warn(`⚠️ Sync ${syncLog._id} batch ${Math.ceil((i + 1) / batchSize)}: skipped ${invalid - invalidBeforeBatch} invalid provider rows (required fields: ${JSON.stringify(invalidFieldsInBatch)})`);
      }

      if (nonBlacklistedBatch.length === 0) {
        processed += batch.length;
        await saveProgress(Math.ceil((i + 1) / batchSize));
        logger.log(`⚫ Batch ${Math.ceil((i + 1) / batchSize)}: All ${batch.length} stations skipped`);
        continue;
      }

      // Get existing station UUIDs (and the fields needed to auto-flag junk
      // on update: slug for test-feed matching, noIndex to detect
      // transitions so we don't double-count already-flagged stations).
      const batchUuids = nonBlacklistedBatch.map(s => s.stationuuid);
      const existingStations = await pgCatalog().find({ stationuuid: { $in: batchUuids } });

      const existingByUuid = new Map<string, any>(
        existingStations.map((s: any) => [s.stationuuid, s])
      );
      const allowNewStations = stationIntakeEnabled(await getAdminSetting(STATION_SYNC_POLICY_KEY));

      // CONTENT-KEY DEDUP (2026-05-23): Radio-Browser occasionally re-issues a
      // stationuuid when records are merged/split upstream. Without this guard,
      // the same logical station (same name+url+country) gets inserted twice
      // because the unique index is only on stationuuid. We look up incoming
      // stations by (name, url, countryCode) and skip insertion if a row with
      // identical content already exists. The pre-existing row keeps its old
      // stationuuid — adopting the new uuid would orphan favorites/history
      // that reference the original uuid.
      const candidatesForContentCheck = nonBlacklistedBatch.filter(
        s => !existingByUuid.has(s.stationuuid)
      );
      const contentKeyDupUuids = new Set<string>();
      if (candidatesForContentCheck.length > 0) {
        const contentQuery = candidatesForContentCheck.map(s => ({
          name: (s.name || '').trim(),
          url: (s.url || '').trim(),
          countryCode: (s.countrycode || '').toUpperCase(),
        }));
        const contentDupes = await pgCatalog().find({ $or: contentQuery });
        const contentKeySet = new Set(
          contentDupes.map((s: any) =>
            `${(s.name || '').trim()}|${(s.url || '').trim()}|${(s.countryCode || '').toUpperCase()}`
          )
        );
        for (const s of candidatesForContentCheck) {
          const k = `${(s.name || '').trim()}|${(s.url || '').trim()}|${(s.countrycode || '').toUpperCase()}`;
          if (contentKeySet.has(k)) contentKeyDupUuids.add(s.stationuuid);
        }
        if (contentKeyDupUuids.size > 0) {
          logger.log(`🔁 Batch ${Math.ceil((i + 1) / batchSize)}: Skipped ${contentKeyDupUuids.size} content-key duplicates (Radio-Browser uuid reshuffle)`);
        }
      }

      // Partition into new and existing
      const newStations = nonBlacklistedBatch.filter(
        s => !existingByUuid.has(s.stationuuid) && !contentKeyDupUuids.has(s.stationuuid)
      );
      const existingStationsToUpdate = nonBlacklistedBatch.filter(s => existingByUuid.has(s.stationuuid));

      // Insert new stations — auto-mark junk records with noIndex:true so
      // the upstream radio-browser feed cannot quietly re-pollute the sitemap.
      if (!allowNewStations) skipped += newStations.length;
      if (allowNewStations && newStations.length > 0) {
        const convertedNewStations = newStations.map(station => {
          const doc = this.convertStation(station);
          // Use the slug we'd generate downstream so test-feed rules apply
          // even though `slug` isn't persisted by `convertStation` itself.
          const probeSlug = slugifyStationName(doc.name || '');
          const verdict = evaluateJunkStation({
            name: doc.name,
            slug: probeSlug,
            url: doc.url,
            homepage: doc.homepage,
            tags: doc.tags,
            bitrate: doc.bitrate,
            lastCheckOk: doc.lastCheckOk,
            lastCheckOkTime: doc.lastCheckOkTime,
            lastCheckTime: doc.lastCheckTime,
          });
          if (verdict.isJunk) {
            Object.assign(doc, automaticNoIndexPatch({ ...doc, slug: probeSlug }, verdict));
          }
          return doc;
        });
        try {
          const insertResult = await this.withPostgresRetry(
            `insertMany.batch${Math.ceil((i + 1) / batchSize)}`,
            () => pgCatalog().insertMany(convertedNewStations, { syncRunId: syncLog._id }),
          );
          inserted += insertResult.length;
          skipped += convertedNewStations.length - insertResult.length;
          const batchAutoFlagged = insertResult.filter(station => station.automaticNoIndex?.active === true).length;
          autoFlagged += batchAutoFlagged;
          logger.log(`➕ Batch ${Math.ceil((i + 1) / batchSize)}: Inserted ${insertResult.length} new stations (🚯 ${batchAutoFlagged} auto-flagged junk)`);
        } catch (error: any) {
          console.error(`❌ Batch ${Math.ceil((i + 1) / batchSize)} insert error:`, error.message);
          throw error;
        }
      }

      // Update existing stations with ONLY whitelisted fields
      if (existingStationsToUpdate.length > 0) {
        // Provider updates never change an existing station's address or indexing decision.
        const updates = existingStationsToUpdate.map(station => ({
          uuid: station.stationuuid,
          patch: this.getWhitelistedUpdateFields(station, existingByUuid.get(station.stationuuid) || {}),
        }));
        try {
          const updateResult = await this.withPostgresRetry(
            `bulkWrite.batch${Math.ceil((i + 1) / batchSize)}`,
            () => pgCatalog().updateProviderBatch(updates, syncLog._id),
          );
          updated += updateResult.modifiedCount;
          logger.log(`🔄 Batch ${Math.ceil((i + 1) / batchSize)}: Updated ${updateResult.modifiedCount} existing stations`);
        } catch (error: any) {
          console.error(`❌ Batch ${Math.ceil((i + 1) / batchSize)} update error:`, error.message);
          throw error;
        }
      }

      processed += batch.length;

      await saveProgress(Math.ceil((i + 1) / batchSize));
      
      logger.log(`📈 Progress: ${processed}/${apiStations.length} processed (${Math.round(processed/apiStations.length*100)}%) | ➕${inserted} 🔄${updated} ⚫${blacklisted} 🚯${autoFlagged}`);
    }

    return { processed, inserted, updated, skipped, invalid, blacklisted, autoFlagged };
  }

  /**
   * Get ONLY whitelisted fields for updating existing stations.
   *
   * EXPLICITLY PRESERVED — never touched by sync:
   *   • description / descriptions[lang] (AI translations + manual edits)
   *   • slug, name overrides, noIndex (admin decisions)
   *   • averageRating, totalRatings, ratingBreakdown (user ratings)
   *   • logoAssets, hasLogo, faviconLocal (S3-uploaded logos & local cache)
   *   • favicon — preserved if station already has a logo on S3 (logoAssets/
   *     hasLogo) OR a non-empty favicon URL. Only filled when the station
   *     has no logo at all (see 2026-05-09 change below).
   *
   * UPDATED FROM RADIO-BROWSER (per user spec 2026-05-09):
   *   url, urlResolved, votes, clickCount, country, countryCode, state/iso31662,
   *   codec, bitrate, tags, homepage, favicon (only if currently missing),
   *   plus technical health fields (lastCheckOk, lastChangeTime, hls, sslError).
   */
  private getWhitelistedUpdateFields(apiStation: any, existing: any = {}): any {
    const update: any = {};

    // Radio-Browser metadata fields (safe to update)
    if (apiStation.changeuuid) update.changeUuid = apiStation.changeuuid;
    if (apiStation.serveruuid) update.serverUuid = apiStation.serveruuid;
    if (apiStation.country) update.country = apiStation.country;
    if (apiStation.countrycode) update.countryCode = apiStation.countrycode.toUpperCase();
    if (apiStation.iso_3166_2) update.iso31662 = apiStation.iso_3166_2;
    if (apiStation.state) update.state = apiStation.state;
    if (apiStation.language) update.language = this.sanitizeLanguage(apiStation.language);
    if (apiStation.languagecodes) update.languageCodes = apiStation.languagecodes;
    if (apiStation.tags) update.tags = apiStation.tags;
    if (apiStation.codec) update.codec = apiStation.codec;
    if (apiStation.bitrate !== undefined) update.bitrate = apiStation.bitrate;
    
    // URLs - only update if provided
    if (apiStation.url) update.url = apiStation.url;
    if (apiStation.url_resolved) update.urlResolved = apiStation.url_resolved;
    if (apiStation.homepage) update.homepage = apiStation.homepage;
    
    // Geolocation
    if (apiStation.geo_lat !== undefined) update.geoLat = apiStation.geo_lat;
    if (apiStation.geo_long !== undefined) update.geoLong = apiStation.geo_long;
    
    // Analytics & Metrics
    if (apiStation.votes !== undefined) update.votes = apiStation.votes;
    if (apiStation.clickcount !== undefined) update.clickCount = apiStation.clickcount;
    if (apiStation.clicktrend !== undefined) update.clickTrend = apiStation.clicktrend;
    if (apiStation.clicktimestamp) update.clickTimestamp = new Date(apiStation.clicktimestamp);
    
    // Status & Monitoring
    update.hls = apiStation.hls === 1;
    if ([0,1].includes(apiStation.lastcheckok)) update.lastCheckOk = apiStation.lastcheckok === 1;
    update.sslError = apiStation.ssl_error === 1;
    const checked = radioBrowserHealthDate(apiStation,'lastchecktime');
    const succeeded = radioBrowserHealthDate(apiStation,'lastcheckoktime');
    const local = radioBrowserHealthDate(apiStation,'lastlocalchecktime');
    if (checked) update.lastCheckTime = checked;
    if (succeeded) update.lastCheckOkTime = succeeded;
    if (local) update.lastLocalCheckTime = local;
    if (apiStation.lastchangetime) update.lastChangeTime = new Date(apiStation.lastchangetime);
    
    // FAVICON / LOGO POLICY (2026-05-09 user spec):
    //   "logo url misal s3 deyse zaten veya logosu s3 de ekliyse elemesin
    //    sadece logosu olmayanlarda uygulansin"
    //
    // Translation: never overwrite a station's favicon if it already has
    // ANY logo presence — be it an S3-uploaded asset (`logoAssets`/`hasLogo`),
    // a downloaded local copy (`faviconLocal`), or simply a non-empty favicon
    // URL set previously. Only fill `favicon` from Radio-Browser when the
    // station currently has nothing at all to display.
    //
    // `logoAssets`/`hasLogo`/`faviconLocal` themselves are NEVER updated
    // here — they are managed by `logoProcessor` / `imageManager` /
    // background download jobs only.
    const hasS3Logo =
      existing?.hasLogo === true ||
      (existing?.logoAssets && Object.keys(existing.logoAssets).length > 0);
    const hasLocalFavicon = !!existing?.faviconLocal;
    const hasFaviconUrl = typeof existing?.favicon === 'string' && existing.favicon.trim().length > 0;
    const stationHasAnyLogo = hasS3Logo || hasLocalFavicon || hasFaviconUrl;

    if (!stationHasAnyLogo && apiStation.favicon && typeof apiStation.favicon === 'string' && apiStation.favicon.trim().length > 0) {
      update.favicon = apiStation.favicon;
    }

    update.updatedAt = new Date();

    return update;
  }

  private convertStation(station: any): any {
    return {
      changeUuid: station.changeuuid,
      stationuuid: station.stationuuid,
      serverUuid: station.serveruuid,
      name: station.name || 'Unknown Station',
      url: station.url,
      urlResolved: station.url_resolved,
      homepage: station.homepage,
      favicon: station.favicon,
      tags: station.tags,
      country: station.country,
      countryCode: station.countrycode?.toUpperCase() || undefined,
      iso31662: station.iso_3166_2,
      state: station.state,
      language: this.sanitizeLanguage(station.language || ''),
      languageCodes: station.languagecodes,
      votes: station.votes || 0,
      lastChangeTime: station.lastchangetime ? new Date(station.lastchangetime) : undefined,
      codec: station.codec,
      bitrate: station.bitrate || undefined,
      hls: station.hls === 1,
      lastCheckOk: station.lastcheckok === 1,
      lastCheckTime: radioBrowserHealthDate(station,'lastchecktime'),
      lastCheckOkTime: radioBrowserHealthDate(station,'lastcheckoktime'),
      lastLocalCheckTime: radioBrowserHealthDate(station,'lastlocalchecktime'),
      clickTimestamp: station.clicktimestamp ? new Date(station.clicktimestamp) : undefined,
      clickCount: station.clickcount || 0,
      clickTrend: station.clicktrend || 0,
      sslError: station.ssl_error === 1,
      geoLat: station.geo_lat || undefined,
      geoLong: station.geo_long || undefined,
      hasExtendedInfo: station.has_extended_info === 1
    };
  }

  private sanitizeLanguage(language: string): string {
    // PostgreSQL does not impose text-index language names on stored values.
    // Retain the provider's real language instead of rewriting Arabic/Japanese/etc to English.
    return typeof language === 'string' && language.trim() ? language.trim().toLowerCase() : 'en';
  }

  async getStatus(): Promise<any> {
    const lastSyncLog = (await pgSyncLogs(1))[0] || null;
    
    const status = {
      allowNewStations: stationIntakeEnabled(await getAdminSetting(STATION_SYNC_POLICY_KEY)),
      isRunning: this.isRunning || lastSyncLog?.status === 'running',
      lastFullSync: lastSyncLog?.syncType === 'full' ? lastSyncLog.completedAt : null,
      lastSyncLog: lastSyncLog || null
    };

    return status;
  }

  async getLogs(limit: number = 10): Promise<any[]> {
    return pgSyncLogs(limit);
  }

  async stopSync(): Promise<{ success: boolean; message: string }> {
    const result = await getPostgresPool().query(
      "UPDATE catalog_sync_runs SET cancel_requested=true WHERE status='running' RETURNING id",
    );
    if (!result.rowCount) return { success: false, message: 'No sync running' };
    this.stopRequested = true;
    syncCache.del('sync-status');
    return { success: true, message: 'Sync cancellation requested' };
  }

  /**
   * Download favicon images for stations that have favicon URLs but no local images
   * Runs in background after sync to avoid slowing down initial sync
   */
  async downloadFaviconsInBackground(): Promise<void> {
    try {
      // Find stations with favicon URLs but no local images (limit to prevent overload)
      const stationsWithFavicons = await pgCatalog().find({
        favicon: { $exists: true, $nin: ['', null, 'null'] },
        localImagePath: { $in: [null, ''] }
      }, { limit: 1000 }); // Process 1000 at a time

      logger.log(`🖼️ Found ${stationsWithFavicons.length} stations needing favicon downloads`);

      let downloaded = 0;
      let failed = 0;

      // Process in smaller batches to avoid overwhelming servers
      const batchSize = 20;
      for (let i = 0; i < stationsWithFavicons.length; i += batchSize) {
        const batch = stationsWithFavicons.slice(i, i + batchSize);
        
        // Process batch concurrently with limited concurrency
        const batchPromises = batch.map(async (station) => {
          try {
            if (!station.favicon) return false;
            
            const localImagePath = await this.imageManager.downloadStationImage(
              station.name, 
              station.favicon
            );
            
            if (localImagePath) {
              await pgCatalog().update({ _id: station._id }, { $set: { localImagePath } });
              return true;
            }
            return false;
          } catch (error) {
            // Silently handle individual failures
            return false;
          }
        });

        const results = await Promise.allSettled(batchPromises);
        
        // Count successes
        results.forEach(result => {
          if (result.status === 'fulfilled' && result.value) {
            downloaded++;
          } else {
            failed++;
          }
        });

        // Progress update every 100 stations
        if ((i + batchSize) % 100 === 0 || i + batchSize >= stationsWithFavicons.length) {
          const processed = Math.min(i + batchSize, stationsWithFavicons.length);
          logger.log(`🖼️ Favicon progress: ${processed}/${stationsWithFavicons.length} processed, ${downloaded} downloaded, ${failed} failed`);
        }

        // Small delay between batches to be respectful to external servers
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      logger.log(`✅ Favicon download completed: ${downloaded} successful, ${failed} failed`);
    } catch (error) {
      console.error('❌ Favicon download process failed:', error);
    }
  }

  /**
   * Process station logos with optimization pipeline (WebP, multiple sizes)
   * Runs in background after sync, non-blocking
   */
  async processLogosInBackground(): Promise<void> {
    try {
      // Find stations with favicon but no processed logoAssets
      const stationsNeedingLogos = await pgCatalog().find({
        favicon: { $exists: true, $nin: ['', null, 'null'] },
        slug: { $exists: true, $ne: null },
        $or: [
          { 'logoAssets.status': { $exists: false } },
          { 'logoAssets.status': 'pending' },
          { 'logoAssets.status': 'failed' }
        ]
      }, { limit: 500 });

      if (stationsNeedingLogos.length === 0) {
        logger.log('🎨 All logos already processed');
        return;
      }

      logger.log(`🎨 Found ${stationsNeedingLogos.length} stations needing logo optimization`);

      let processed = 0;
      let success = 0;
      let failed = 0;

      // Process in batches
      const batchSize = 10;
      for (let i = 0; i < stationsNeedingLogos.length; i += batchSize) {
        const batch = stationsNeedingLogos.slice(i, i + batchSize);
        
        const batchPromises = batch.map(async (station) => {
          try {
            if (!station.favicon || !station.slug) return false;
            
            const result = await logoProcessor.processFromUrl(
              station._id.toString(),
              station.slug,
              station.favicon
            );
            
            return result.success;
          } catch (error) {
            return false;
          }
        });

        const results = await Promise.allSettled(batchPromises);
        
        results.forEach(result => {
          processed++;
          if (result.status === 'fulfilled' && result.value) {
            success++;
          } else {
            failed++;
          }
        });

        // Progress update
        if ((i + batchSize) % 50 === 0 || i + batchSize >= stationsNeedingLogos.length) {
          logger.log(`🎨 Logo progress: ${processed}/${stationsNeedingLogos.length} (✅${success} ❌${failed})`);
        }

        // Delay between batches
        await new Promise(resolve => setTimeout(resolve, 1000));
      }

      logger.log(`✅ Logo optimization completed: ${success} successful, ${failed} failed`);
    } catch (error) {
      console.error('❌ Logo optimization process failed:', error);
    }
  }

  /**
   * Hydrate `tags` for stations whose tags field is missing or empty
   * (TR audit P2). Re-fetches each station by `stationuuid` from
   * Radio-Browser and writes the upstream `tags` value back.
   *
   * - Skips stations already carrying tags.
   * - Conservative concurrency / batch delay so it can run alongside
   *   live traffic and the favicon + logo background jobs.
   *
   * Stations whose upstream Radio-Browser record returns empty tags are
   * stamped with `tagsCheckedAt = now` and excluded from the candidate
   * filter for a cooldown window (~30 days), so we don't re-query
   * genuinely-empty stations forever.
   */
  async hydrateMissingTagsInBackground(
    options: {
      limit?: number;
      countryCode?: string;
      isCancelled?: () => boolean;
      onProgress?: (progress: {
        processed: number;
        hydrated: number;
        emptyUpstream: number;
        failed: number;
        total: number;
      }) => void;
    } = {},
  ): Promise<{ processed: number; hydrated: number; emptyUpstream: number; failed: number; cancelled?: boolean }> {
    const { isCancelled, onProgress } = options;
    const limit = options.limit ?? 1000;
    const cooldownMs = 30 * 24 * 60 * 60 * 1000; // 30 days
    const cooldownCutoff = new Date(Date.now() - cooldownMs);
    const filter: Record<string, unknown> = {
      stationuuid: { $exists: true, $nin: [null, ''] },
      $or: [
        { tags: { $exists: false } },
        { tags: null },
        { tags: '' },
      ],
      $and: [
        {
          $or: [
            { tagsCheckedAt: { $exists: false } },
            { tagsCheckedAt: null },
            { tagsCheckedAt: { $lt: cooldownCutoff } },
          ],
        },
      ],
    };
    if (options.countryCode) {
      filter.countryCode = options.countryCode.toUpperCase();
    }

    let processed = 0;
    let hydrated = 0;
    let emptyUpstream = 0;
    let failed = 0;
    let cancelled = false;

    try {
      type TagHydrationCandidate = {
        _id: string;
        stationuuid: string;
        name?: string;
      };
      type RadioBrowserTagsResponse = Array<{ tags?: string }>;

      const stations = await pgCatalog().find(filter, { fields: ['stationuuid','name'], limit }) as TagHydrationCandidate[];

      if (stations.length === 0) {
        logger.log('🏷️ No stations need tags hydration');
        if (onProgress) {
          try {
            onProgress({ processed, hydrated, emptyUpstream, failed, total: 0 });
          } catch {
            /* ignore progress callback errors */
          }
        }
        return { processed, hydrated, emptyUpstream, failed };
      }
      const total = stations.length;

      logger.log(
        `🏷️ Found ${stations.length} stations needing tags hydration${
          options.countryCode ? ` (${options.countryCode.toUpperCase()})` : ''
        }`,
      );

      const batchSize = 10;
      for (let i = 0; i < stations.length; i += batchSize) {
        if (isCancelled?.()) {
          cancelled = true;
          logger.log(
            `🛑 Tags hydration cancelled after ${processed}/${stations.length} processed`,
          );
          break;
        }
        const batch = stations.slice(i, i + batchSize);

        const batchResults = await Promise.allSettled(
          batch.map(async (station) => {
            const uuid = station.stationuuid;
            const { data: apiData } = await fetchWithMirrorFallback<RadioBrowserTagsResponse>(
              (host) => `https://${host}/json/stations/byuuid/${encodeURIComponent(uuid)}`,
              {
                timeout: 10000,
                headers: { 'User-Agent': 'MegaRadio/1.0 (tags-hydration)' },
              },
              'sync:tags-hydration',
            );
            const remote = Array.isArray(apiData) ? apiData[0] : null;
            const tags =
              remote && typeof remote.tags === 'string' ? remote.tags.trim() : '';
            if (!tags) {
              await pgCatalog().update(
                { _id: station._id },
                { $set: { tagsCheckedAt: new Date() } },
              );
              return { hydrated: false, empty: true };
            }
            await pgCatalog().update(
              { _id: station._id },
              { $set: { tags, tagsCheckedAt: new Date() } },
            );
            return { hydrated: true, empty: false };
          }),
        );

        for (const r of batchResults) {
          processed++;
          if (r.status === 'fulfilled') {
            if (r.value.hydrated) hydrated++;
            else if (r.value.empty) emptyUpstream++;
          } else {
            failed++;
          }
        }

        if ((i + batchSize) % 100 === 0 || i + batchSize >= stations.length) {
          const done = Math.min(i + batchSize, total);
          logger.log(
            `🏷️ Tags hydration progress: ${done}/${total} (✅${hydrated} ∅${emptyUpstream} ❌${failed})`,
          );
        }

        if (onProgress) {
          try {
            onProgress({ processed, hydrated, emptyUpstream, failed, total });
          } catch {
            /* ignore progress callback errors */
          }
        }

        // Be polite to the upstream API.
        await new Promise((resolve) => setTimeout(resolve, 750));
      }

      logger.log(
        `${cancelled ? '🛑 Tags hydration cancelled' : '✅ Tags hydration completed'}: ${hydrated} hydrated, ${emptyUpstream} upstream-empty, ${failed} failed (of ${processed})`,
      );
    } catch (error) {
      console.error('❌ Tags hydration process failed:', error);
    }

    return { processed, hydrated, emptyUpstream, failed, cancelled };
  }

  /**
   * Admin-triggered: re-query Radio-Browser tags for a single station and
   * write the result back. Bypasses the `tagsCheckedAt` cooldown that
   * `hydrateMissingTagsInBackground` honours, so admins can force a refresh
   * for stations stamped as upstream-empty.
   */
  async recheckStationTags(
    stationId: string,
  ): Promise<{
    success: boolean;
    hydrated: boolean;
    emptyUpstream: boolean;
    tags?: string;
    error?: string;
  }> {
    type RadioBrowserTagsResponse = Array<{ tags?: string }>;
    interface StationTagProjection {
      _id: string;
      stationuuid?: string;
      name?: string;
    }
    if (!/^[a-fA-F0-9]{24}$/.test(stationId)) {
      return { success: false, hydrated: false, emptyUpstream: false, error: 'Invalid stationId' };
    }
    const station = await pgCatalog().findById(stationId) as StationTagProjection | null;
    if (!station) {
      return { success: false, hydrated: false, emptyUpstream: false, error: 'Station not found' };
    }
    const uuid = station.stationuuid;
    if (!uuid) {
      return {
        success: false,
        hydrated: false,
        emptyUpstream: false,
        error: 'Station has no stationuuid; cannot query Radio-Browser',
      };
    }
    try {
      const { data: apiData } = await fetchWithMirrorFallback<RadioBrowserTagsResponse>(
        (host) => `https://${host}/json/stations/byuuid/${encodeURIComponent(uuid)}`,
        {
          timeout: 10000,
          headers: { 'User-Agent': 'MegaRadio/1.0 (tags-recheck-admin)' },
        },
        'sync:tags-recheck-admin',
      );
      const remote = Array.isArray(apiData) ? apiData[0] : null;
      const tags =
        remote && typeof remote.tags === 'string' ? remote.tags.trim() : '';
      const now = new Date();
      if (!tags) {
        await pgCatalog().update(
          { _id: station._id },
          { $set: { tagsCheckedAt: now } },
        );
        return { success: true, hydrated: false, emptyUpstream: true, tags: '' };
      }
      await pgCatalog().update(
        { _id: station._id },
        { $set: { tags, tagsCheckedAt: now } },
      );
      return { success: true, hydrated: true, emptyUpstream: false, tags };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn(`🏷️ recheckStationTags failed for ${uuid}: ${message}`);
      return {
        success: false,
        hydrated: false,
        emptyUpstream: false,
        error: message || 'Radio-Browser request failed',
      };
    }
  }

  /**
   * Admin-triggered: re-query Radio-Browser tags for an explicit set of
   * station IDs. Like `recheckStationTags` but processes multiple
   * stations in batches with conservative concurrency, and bypasses the
   * `tagsCheckedAt` cooldown. Used by the bulk admin re-check route so
   * targeted requests actually hit the targeted stations (instead of
   * the global candidate pool that `hydrateMissingTagsInBackground`
   * scans).
   */
  async recheckStationsTagsByIds(
    stationIds: string[],
    onProgress?: (progress: {
      processed: number;
      hydrated: number;
      emptyUpstream: number;
      failed: number;
      total: number;
    }) => void,
    isCancelled?: () => boolean,
  ): Promise<{ processed: number; hydrated: number; emptyUpstream: number; failed: number; cancelled?: boolean }> {
    interface StationTagProjection {
      _id: string;
      stationuuid?: string;
      name?: string;
    }
    type RadioBrowserTagsResponse = Array<{ tags?: string }>;

    const validIds = stationIds.filter((id) =>
      /^[a-fA-F0-9]{24}$/.test(id),
    );
    let processed = 0;
    let hydrated = 0;
    let emptyUpstream = 0;
    let failed = 0;
    let cancelled = false;
    if (validIds.length === 0) {
      return { processed, hydrated, emptyUpstream, failed };
    }

    try {
      const stations = await pgCatalog().find({
        _id: { $in: validIds }, stationuuid: { $exists: true, $nin: [null, ''] },
      }, { fields: ['stationuuid','name'] }) as StationTagProjection[];

      if (stations.length === 0) {
        logger.log('🏷️ Bulk re-check: no eligible stations found');
        if (onProgress) {
          try {
            onProgress({ processed, hydrated, emptyUpstream, failed, total: 0 });
          } catch {
            /* ignore progress callback errors */
          }
        }
        return { processed, hydrated, emptyUpstream, failed };
      }
      const total = stations.length;

      logger.log(
        `🏷️ Admin bulk re-check: processing ${stations.length} station(s)`,
      );

      const batchSize = 10;
      for (let i = 0; i < stations.length; i += batchSize) {
        if (isCancelled?.()) {
          cancelled = true;
          logger.log(
            `🛑 Admin bulk re-check cancelled after ${processed}/${total} processed`,
          );
          break;
        }
        const batch = stations.slice(i, i + batchSize);
        const batchResults = await Promise.allSettled(
          batch.map(async (station) => {
            const uuid = station.stationuuid as string;
            const { data: apiData } = await fetchWithMirrorFallback<RadioBrowserTagsResponse>(
              (host) => `https://${host}/json/stations/byuuid/${encodeURIComponent(uuid)}`,
              {
                timeout: 10000,
                headers: { 'User-Agent': 'MegaRadio/1.0 (tags-recheck-admin-bulk)' },
              },
              'sync:tags-recheck-admin-bulk',
            );
            const remote = Array.isArray(apiData) ? apiData[0] : null;
            const tags =
              remote && typeof remote.tags === 'string' ? remote.tags.trim() : '';
            const now = new Date();
            if (!tags) {
              await pgCatalog().update(
                { _id: station._id },
                { $set: { tagsCheckedAt: now } },
              );
              return { hydrated: false, empty: true };
            }
            await pgCatalog().update(
              { _id: station._id },
              { $set: { tags, tagsCheckedAt: now } },
            );
            return { hydrated: true, empty: false };
          }),
        );

        for (const r of batchResults) {
          processed++;
          if (r.status === 'fulfilled') {
            if (r.value.hydrated) hydrated++;
            else if (r.value.empty) emptyUpstream++;
          } else {
            failed++;
          }
        }

        if (onProgress) {
          try {
            onProgress({ processed, hydrated, emptyUpstream, failed, total });
          } catch {
            /* ignore progress callback errors */
          }
        }

        await new Promise((resolve) => setTimeout(resolve, 750));
      }

      if (cancelled) {
        logger.log(
          `🛑 Admin bulk re-check cancelled: ${hydrated} hydrated, ${emptyUpstream} upstream-empty, ${failed} failed (of ${processed})`,
        );
      } else {
        logger.log(
          `✅ Admin bulk re-check completed: ${hydrated} hydrated, ${emptyUpstream} upstream-empty, ${failed} failed (of ${processed})`,
        );
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error(`❌ Admin bulk re-check failed: ${message}`);
      throw error instanceof Error ? error : new Error(message);
    }

    return { processed, hydrated, emptyUpstream, failed, cancelled };
  }
}

export const syncService = new SyncService();
