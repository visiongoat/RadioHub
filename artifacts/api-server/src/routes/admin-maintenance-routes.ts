import { pgCoverage, type BackfillRun as IBackfillRun } from '../data/postgres-coverage-store';
import { pgCatalog } from '../data/postgres-catalog-store';
import { getAdminSetting } from '../data/postgres-admin-settings-store';
import type { Express, Request, Response } from "express";
import { pgGenreCleanup } from '../data/postgres-genre-cleanup-store';
import {
  BACKFILL_RETENTION_DAYS_MAX,
  BACKFILL_RETENTION_DAYS_MIN,
  BACKFILL_RETENTION_MAX_ROWS_MAX,
  BACKFILL_RETENTION_MAX_ROWS_MIN,
  BACKFILL_RETENTION_SETTINGS_KEY,
  getDefaultBackfillRetention,
  getEnvBackfillRetention,
  invalidateBackfillRetentionCache,
  loadStoredBackfillRetentionSettings,
  resolveBackfillRetentionSettings,
} from "../services/scheduled-backfill";
import { radioBrowserService } from "../services/radio-browser";
import { scheduledBackfill } from "../services/scheduled-backfill";
import {
  clearAdminSettingWithHistory,
  listAdminSettingHistory,
  parseHistoryLimit,
  upsertAdminSettingWithHistory,
} from "../services/admin-setting-audit";
import {
  getGenreSlugCleanupRetention,
  scheduledGenreSlugCleanup,
} from "../services/scheduled-genre-slug-cleanup";
import { getGenreSlugCleanupAlertThreshold } from "../services/genre-slug-cleanup-notifier";
import { logger } from "../utils/logger";
import { performanceCache } from '../performance-cache';
import { registerAdminIndexabilityAuditRoutes } from './admin-indexability-audit-routes';
import { registerAdminLegacyNoindexRecoveryRoutes } from './admin-legacy-noindex-recovery-routes';

// SEO maintenance dashboard endpoints. Surface the health metrics the
// Türkiye audit relies on (broken streams, missing tags, missing logos,
// missing description) and let the admin trigger one-shot tags backfill
// from Radio-Browser. Logo backfill is exposed via the existing
// /api/admin/logos/process-all endpoint — this module deliberately
// does NOT duplicate it.
//
// All endpoints require admin auth via the `requireAdmin` middleware
// injected from the deps bag.

interface BackfillState {
  jobId: string;
  runId: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  countryCode: string | null;
  scanned: number;
  updated: number;
  failed: number;
  skipped: number;
  isRunning: boolean;
  lastError: string | null;
}

let activeTagsJob: BackfillState | null = null;

function makeJobId() {
  return `tagsfill-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function runTagsBackfill(countryCode: string | null, limitMax: number) {
  if (activeTagsJob && activeTagsJob.isRunning) {
    return activeTagsJob;
  }
  const leader=await pgCoverage().acquireJob('station-backfill');
  if(!leader)throw Object.assign(new Error('A backfill is already running on another worker'),{code:'BACKFILL_BUSY'});
  // Persist a BackfillRun-style audit row so the tags-only sweep shows up
  // in the same history table as the weekly logo+tag sweep. We use
  // `topN: 0` to flag that this isn't a top-N pick — it's either a
  // global tags-only fill (no overrideCountry) or a single-country one.
  const trigger = countryCode
    ? `admin:manual:tags:${countryCode}`
    : "admin:manual:tags";
  let run: IBackfillRun | null = null;
  try {
    await pgCoverage().recoverInterruptedRuns();
    run = await pgCoverage().createRun({
      trigger,
      status: "running",
      topN: 0,
      overrideCountry: countryCode || undefined,
      startedAt: new Date(),
      logos: [],
      tags: [],
    });
  } catch (err: any) {
    logger.error(
      "[tags-backfill] failed to persist BackfillRun audit row:",
      err?.message || err,
    );
    await leader.release();
    throw err;
  }
  const job: BackfillState = {
    jobId: makeJobId(),
    runId: run ? String(run._id) : null,
    startedAt: new Date(),
    finishedAt: null,
    countryCode,
    scanned: 0,
    updated: 0,
    failed: 0,
    skipped: 0,
    isRunning: true,
    lastError: null,
  };
  activeTagsJob = job;

  // Run async — caller already got the jobId back.
  (async () => {
    try {
      // Pick up stations missing EITHER tags or languageCodes — both are
      // independently used by the SEO outro template / hreflang gate, and a
      // station may have one but not the other.
      const filter: any = {
        $or: [
          { tags: { $exists: false } },
          { tags: null },
          { tags: "" },
          { languageCodes: { $exists: false } },
          { languageCodes: null },
          { languageCodes: "" },
        ],
        stationuuid: { $exists: true, $nin: [null, ""] },
      };
      if (countryCode) filter.countryCode = countryCode.toUpperCase();

      const cursor = pgCatalog().iterate(filter,{fields:['_id','stationuuid','slug','name','countryCode','tags','languageCodes'],limit:limitMax});

      const BATCH = 25;
      let batch: any[] = [];

      const flush = async () => {
        if (batch.length === 0) return;
        const items = batch;
        batch = [];
        await Promise.allSettled(
          items.map(async (s: any) => {
            job.scanned++;
            try {
              leader.assertOwned();
              const fetched = await radioBrowserService.getStationByUuid(s.stationuuid);
              leader.assertOwned();
              const fresh = Array.isArray(fetched) ? fetched[0] : null;
              if (!fresh) {
                job.skipped++;
                return;
              }
              const update: any = {};
              const hasTags = typeof s.tags === "string" && s.tags.trim() !== "";
              const hasLangs =
                typeof s.languageCodes === "string" && s.languageCodes.trim() !== "";
              // Only fill MISSING fields — never overwrite curated values that
              // may already be on the DB record (the filter is OR, so one of
              // tags/languageCodes can be populated while the other is empty).
              if (!hasTags && fresh.tags && fresh.tags.trim() !== "") {
                update.tags = fresh.tags;
              }
              if (
                !hasLangs &&
                fresh.languagecodes &&
                fresh.languagecodes.trim() !== ""
              ) {
                update.languageCodes = fresh.languagecodes;
              }
              if (Object.keys(update).length === 0) {
                job.skipped++;
                return;
              }
              const changes=await Promise.all(Object.entries(update).map(([field,value])=>pgCatalog().update({_id:s._id,$or:[{[field]:{$exists:false}},{[field]:null},{[field]:''}]},{$set:{[field]:value}},{respectManualFields:true})));
              if(changes.some(change=>change.modifiedCount>0))job.updated++;else job.skipped++;
            } catch (err: any) {
              job.failed++;
              job.lastError = err?.message || String(err);
            }
          }),
        );
        // Be polite to the upstream API.
        await new Promise((r) => setTimeout(r, 250));
      };

      for await (const doc of cursor) {
        leader.assertOwned();
        batch.push(doc);
        if (batch.length >= BATCH) await flush();
      }
      await flush();
    } catch (err: any) {
      logger.error("[tags-backfill] crashed:", err?.message || err);
      job.lastError = err?.message || String(err);
    } finally {
      const finishedAt = new Date();
      job.finishedAt = finishedAt;
      logger.log(
        `[tags-backfill] done: scanned=${job.scanned} updated=${job.updated} ` +
          `failed=${job.failed} skipped=${job.skipped}`,
      );
      // Mirror the in-memory totals into the persisted audit row so
      // admins can see the same numbers in the BackfillRun history table
      // long after the in-memory `activeTagsJob` has been overwritten by
      // a subsequent run. Per-country breakdown uses the single
      // overrideCountry (or "*" for global) since this sweep doesn't
      // group by country itself.
      if (run) {
        try {
          run.status = job.lastError ? "failed" : "completed";
          run.finishedAt = finishedAt;
          run.durationMs = finishedAt.getTime() - job.startedAt.getTime();
          if (job.lastError) run.errorMessage = job.lastError;
          run.tags.splice(0, run.tags.length);
          run.tags.push({
            countryCode: countryCode || "*",
            processed: job.scanned,
            hydrated: job.updated,
            emptyUpstream: job.skipped,
            failed: job.failed,
          });
          await pgCoverage().saveRun(run);
        } catch (saveErr: any) {
          job.lastError=saveErr?.message||String(saveErr);
          logger.error(
            "[tags-backfill] failed to persist final BackfillRun row:",
            saveErr?.message || saveErr,
          );
        }
      }
    }
  })().finally(async()=>{try{await leader.release();}finally{job.isRunning=false;}})
    .catch(error=>{job.lastError=error instanceof Error?error.message:String(error);logger.error('[tags-backfill] worker failed',error);});

  return job;
}

export function registerAdminMaintenanceRoutes(app: Express, deps: any) {
  registerAdminIndexabilityAuditRoutes(app, deps.requireAdmin);
  registerAdminLegacyNoindexRecoveryRoutes(app, deps.requireAdmin);
  const { requireAdmin } = deps;

  // Task #485: the admin Performance page exposes a "Clear SEO caches"
  // button that POSTs here. Without a handler the SPA catch-all returned
  // index.html and the page surfaced a generic "Failed to clear SEO caches"
  // toast on every visit. The implementation drops the in-memory SEO HTML
  // and page-data caches via `performanceCache.clearSeoCaches()` (already
  // exposed for internal callers) and returns the cleared counts so the
  // UI can render its result panel.
  app.post(
    "/api/admin/cache/clear-seo",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        const { performanceCache } = await import('../performance-cache');
        const cleared = performanceCache.clearSeoCaches();
        res.json({
          success: true,
          message: `Cleared ${cleared.seoHtmlCleared} SEO HTML entries and ${cleared.pageDataCleared} page-data entries.`,
          result: {
            timestamp: new Date().toISOString(),
            serverCache: {
              seoHtmlCleared: cleared.seoHtmlCleared,
              pageDataCleared: cleared.pageDataCleared,
            },
          },
        });
      } catch (error: any) {
        logger.error(
          `❌ /api/admin/cache/clear-seo failed: ${error?.message || error}`,
        );
        res.status(500).json({
          success: false,
          message: error?.message || 'Failed to clear SEO caches',
        });
      }
    },
  );

  // Aggregated SEO health stats. Optional `?country=TR` narrows everything
  // to a single market. With no filter it returns the global picture.
  app.get(
    "/api/admin/seo-health-stats",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const country = (req.query.country as string | undefined)?.toUpperCase();
        const base: any = country ? { countryCode: country } : {};

        const [
          total,
          noIndex,
          noTagsCount,
          noLanguageCodes,
          noLogoAssets,
          missingTrFull,
          missingEnFull,
          brokenStreamIndexable,
          brokenStreamOver30d,
        ] = await Promise.all([
          pgCatalog().count(base),
          pgCatalog().count({ ...base, noIndex: true }),
          pgCatalog().count({ ...base, $or: [{ tags: { $exists: false } }, { tags: null }, { tags: "" }] }),
          pgCatalog().count({ ...base, $or: [{ languageCodes: { $exists: false } }, { languageCodes: null }, { languageCodes: "" }] }),
          pgCatalog().count({ ...base, $or: [{ logoAssets: { $exists: false } }, { logoAssets: null }] }),
          pgCatalog().count({
            ...base,
            $or: [
              { "descriptions.tr.full": { $exists: false } },
              { "descriptions.tr.full": "" },
            ],
          }),
          pgCatalog().count({
            ...base,
            $or: [
              { "descriptions.en.full": { $exists: false } },
              { "descriptions.en.full": "" },
            ],
          }),
          pgCatalog().count({
            ...base,
            lastCheckOk: false,
            $or: [{ noIndex: { $exists: false } }, { noIndex: false }],
          }),
          pgCatalog().count({
            ...base,
            lastCheckOk: false,
            $or: [{ noIndex: { $exists: false } }, { noIndex: false }],
            $and: [{ $or: [
              { lastCheckOkTime: { $exists: false } },
              { lastCheckOkTime: { $lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
            ] }],
          }),
        ]);

        res.json({
          country: country || null,
          total,
          noIndex,
          missing: {
            tags: noTagsCount,
            languageCodes: noLanguageCodes,
            logoAssets: noLogoAssets,
            descriptionTr: missingTrFull,
            descriptionEn: missingEnFull,
          },
          brokenStream: {
            indexableTotal: brokenStreamIndexable,
            deadOver30Days: brokenStreamOver30d,
          },
        });
      } catch (err: any) {
        logger.error("[seo-health-stats] error:", err?.message || err);
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  // Trigger a tags + languageCodes backfill from Radio-Browser. Returns
  // immediately with the jobId; poll /api/admin/seo-health-stats and
  // /api/admin/maintenance/tags-backfill/status for progress.
  app.post(
    "/api/admin/maintenance/tags-backfill",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        // Match the validation surface the weekly /scheduled-backfill/run
        // endpoint already enforces: empty/missing → global sweep, otherwise
        // a 2-letter ISO code that gets uppercased before hitting the
        // filter / audit row. Anything else is rejected so we don't end up
        // persisting garbage in the BackfillRun history.
        const raw = (req.body?.country as string | undefined) ?? null;
        let country: string | null = null;
        if (raw !== null && raw !== "") {
          const normalized = String(raw).trim().toUpperCase();
          if (normalized !== "") {
            if (!/^[A-Z]{2}$/.test(normalized)) {
              return void res.status(400).json({
                error: "invalid_country_code",
                message:
                  "country must be a 2-letter ISO code (e.g. 'TR') or omitted.",
              });
            }
            country = normalized;
          }
        }
        const limit = Math.max(1, Math.min(5000, Number(req.body?.limit) || 500));
        if (activeTagsJob && activeTagsJob.isRunning) {
          return void res.status(409).json({ error: "already_running", job: activeTagsJob });
        }
        const job = await runTagsBackfill(country, limit);
        res.json({ ok: true, job });
      } catch (err: any) {
        logger.error("[tags-backfill trigger] error:", err?.message || err);
        if(err?.code==='BACKFILL_BUSY')return void res.status(409).json({error:'already_running'});
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/maintenance/tags-backfill/status",
    requireAdmin,
    (_req: Request, res: Response) => {
      res.json({ job: activeTagsJob });
    },
  );

  // Manually kick off the weekly cross-country logo + tag backfill that
  // normally runs Sundays 04:00 Europe/Berlin. Honours the same single-
  // instance lock as the cron, so a double-click while one is already
  // running returns 409 with the in-flight run instead of starting a
  // second sweep. Returns immediately with the BackfillRun row that the
  // service just persisted; the actual work continues in the background
  // and progress can be observed via the status endpoint below.
  app.post(
    "/api/admin/maintenance/scheduled-backfill/run",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        // Optional { countryCode } body lets admins target a long-tail
        // market that isn't currently in the cron's top-5. Empty/missing
        // body keeps the legacy behaviour. Reject anything that isn't a
        // 2-letter ISO code so we don't end up persisting garbage in the
        // BackfillRun history rows.
        const raw = (req.body?.countryCode as string | undefined) ?? null;
        let countryCode: string | undefined;
        if (raw !== null && raw !== "") {
          const normalized = String(raw).trim().toUpperCase();
          if (!/^[A-Z]{2}$/.test(normalized)) {
            return void res.status(400).json({
              error: "invalid_country_code",
              message: "countryCode must be a 2-letter ISO code (e.g. 'TR') or omitted.",
            });
          }
          countryCode = normalized;
        }

        const trigger = countryCode
          ? `admin:manual:${countryCode}`
          : "admin:manual";

        // `start()` persists the BackfillRun row immediately, kicks the
        // sweep off in the background, and returns the row so we can
        // hand it back without holding the HTTP connection open for the
        // (potentially multi-minute) job. Returns null if the single-
        // instance lock is already held.
        const run = await scheduledBackfill.start(trigger, { countryCode });
        if (!run) {
          return void res.status(409).json({
            error: "already_running",
            status: scheduledBackfill.getStatus(),
          });
        }
        res.json({
          ok: true,
          status: scheduledBackfill.getStatus(),
          run,
        });
      } catch (err: any) {
        logger.error(
          "[scheduled-backfill manual] failed to start:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  // Paginated list of historical BackfillRun rows so the dashboard can
  // render a "last N runs" table beside the latest-run summary card.
  // Optional `?trigger=` narrows by source. The value is treated as a
  // prefix so that e.g. `admin:manual:tags` also matches the per-country
  // `admin:manual:tags:TR` rows persisted by the tags-only sweep
  // (Task #240). `?limit=` defaults to 10 and is capped at 50 to keep
  // the payload small. Rows are returned newest-first by `startedAt`.
  app.get(
    "/api/admin/maintenance/scheduled-backfill/runs",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const limit = Math.max(
          1,
          Math.min(50, Number(req.query.limit) || 10),
        );
        const trigger = (req.query.trigger as string | undefined)?.trim();
        const filter: any = {};
        if (trigger) {
          // Prefix match: exact value OR value followed by ":".
          // Anchored regex with escaped specials so the filter survives
          // future trigger taxonomies without further code changes.
          const escaped = trigger.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          filter.trigger = { $regex: `^${escaped}(:|$)` };
        }
        // Optional `?country=TR` quick filter (Task #312). Matches any run
        // whose trigger ends in `:<COUNTRY>` (covers admin:manual:<CC>,
        // admin:manual:tags:<CC>, admin:manual:logos:<CC>, …) OR whose
        // persisted `overrideCountry` equals <COUNTRY>. Combines with the
        // trigger filter via $and so e.g. trigger=admin:manual:tags +
        // country=TR shows just the TR tags sweeps.
        const rawCountry = (req.query.country as string | undefined)?.trim();
        if (rawCountry) {
          if (!/^[A-Za-z]{2}$/.test(rawCountry)) {
            return void res.status(400).json({
              error: "invalid_country_code",
              message:
                "country must be a 2-letter ISO code (e.g. 'TR') or omitted.",
            });
          }
          const cc = rawCountry.toUpperCase();
          // Match a run if ANY of these is true so weekly sweeps that
          // touched <CC> via their per-phase country arrays show up
          // alongside per-country manual sweeps:
          //   1. trigger ends in `:<CC>` (admin:manual:<CC>,
          //      admin:manual:tags:<CC>, admin:manual:logos:<CC>, …)
          //   2. overrideCountry === <CC> (single-country admin sweep)
          //   3. logos[].countryCode === <CC> (cron:weekly logo phase
          //      processed this country)
          //   4. tags[].countryCode  === <CC> (cron:weekly tag phase
          //      processed this country)
          filter.$or = [
            { trigger: { $regex: `:${cc}$` } },
            { overrideCountry: cc },
            { "logos.countryCode": cc },
            { "tags.countryCode": cc },
          ];
        }
        // Paged rows + collection-wide totals so the dashboard can show
        // "showing X of Y · oldest from <date>" and admins know how
        // deep the retained history actually goes (Task #180).
        const [{runs,total,oldestStartedAt}, retention] = await Promise.all([
          pgCoverage().runs({limit,trigger,country:rawCountry?.toUpperCase()}),
          resolveBackfillRetentionSettings(),
        ]);
        res.json({
          runs,
          total,
          oldestStartedAt,
          // Echo the effective retention thresholds so the dashboard can
          // render an accurate "kept for X days / Y rows" hint even when
          // ops has overridden the defaults via env vars or admins have
          // tuned the values from the UI (Task #233).
          retention: {
            days: retention.days,
            maxRows: retention.maxRows,
          },
        });
      } catch (err: any) {
        logger.error(
          "[scheduled-backfill runs] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/maintenance/scheduled-backfill/runs/:id",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const { id } = req.params;
        if (!/^[a-f0-9]{24}$/i.test(String(id))) {
          return void res.status(400).json({ error: "invalid_id" });
        }
        const run = await pgCoverage().run(String(id));
        if (!run) {
          return void res.status(404).json({ error: "not_found" });
        }
        res.json({ run });
      } catch (err: any) {
        logger.error(
          "[scheduled-backfill run detail] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.post(
    "/api/admin/maintenance/stations/logo-status",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
        const ids: string[] = Array.from(
          new Set(
            rawIds
              .filter((v: unknown): v is string => typeof v === "string")
              .slice(0, 200),
          ),
        );
        const validIds = ids.filter((id) => /^[a-f0-9]{24}$/i.test(id));
        const statuses: Record<
          string,
          "pending" | "processing" | "completed" | "failed" | "missing"
        > = {};
        for (const id of ids) {
          statuses[id] = "missing";
        }
        if (validIds.length > 0) {
          const stations = await pgCatalog().find({_id:{$in:validIds}},{fields:['_id','logoAssets.status'],limit:validIds.length});
          for (const s of stations) {
            const id = String(s._id);
            const st = s.logoAssets?.status;
            if (
              st === "completed" ||
              st === "failed" ||
              st === "pending" ||
              st === "processing"
            ) {
              statuses[id] = st;
            } else {
              // Station exists but has never been processed (no
              // logoAssets sub-doc yet) — surface as pending so the
              // sample row still shows a queue marker.
              statuses[id] = "pending";
            }
          }
        }
        res.json({ statuses });
      } catch (err: any) {
        logger.error(
          "[stations logo-status] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/maintenance/scheduled-backfill/status",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        const status = scheduledBackfill.getStatus();
        const lastRun = await pgCoverage().runs({limit:1}).then(result=>result.runs[0]??null);
        res.json({ status, lastRun });
      } catch (err: any) {
        logger.error(
          "[scheduled-backfill status] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  // Task #198: paginated history of GenreSlugCleanupRun rows so the
  // admin dashboard can render the same scanned/normalized/demoted
  // counts the alert webhook uses. Mirrors the scheduled-backfill/runs
  // shape (newest-first, optional `?trigger=` filter, capped `?limit=`,
  // collection totals + oldest row) so the frontend table component
  // can be implemented the same way. Also echoes the live status and
  // the configured alert threshold so the UI can highlight rows that
  // would have alerted.
  // Task #263: let admins re-run the weekly genre-slug cleanup on demand
  // (e.g. to verify a just-shipped fix without waiting for the next Sun
  // 05:00 cron tick). Honours the same single-instance lock as the cron,
  // so a double-click while one is already running returns 409 with the
  // live status instead of starting a second concurrent sweep. Returns
  // immediately — the actual work runs in the background and the
  // dashboard polls /runs to watch the audit row turn green.
  app.post(
    "/api/admin/maintenance/genre-slug-cleanup/run",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        if (scheduledGenreSlugCleanup.getStatus().isRunning) {
          return void res.status(409).json({
            error: "already_running",
            status: scheduledGenreSlugCleanup.getStatus(),
          });
        }
        const started = await scheduledGenreSlugCleanup.start('admin:manual');
        if (!started) return void res.status(409).json({ error: 'already_running', status: scheduledGenreSlugCleanup.getStatus() });
        started.completion.catch(err => logger.error('[genre-slug-cleanup manual] crashed:', err));
        res.json({
          ok: true,
          status: scheduledGenreSlugCleanup.getStatus(),
        });
      } catch (err: any) {
        logger.error(
          "[genre-slug-cleanup manual] failed to start:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/maintenance/genre-slug-cleanup/runs",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const limit = Math.max(
          1,
          Math.min(50, Number(req.query.limit) || 10),
        );
        const trigger = (req.query.trigger as string | undefined)?.trim();
        const {runs,total,oldestStartedAt} = await pgGenreCleanup().runs({limit:Math.floor(limit),trigger:trigger||undefined});
        // Echo the effective retention thresholds (Task #265) so the
        // dashboard can render an accurate "kept for X days / Y rows"
        // hint, matching the scheduled-backfill/runs endpoint.
        const retention = getGenreSlugCleanupRetention();
        res.json({
          runs,
          total,
          oldestStartedAt,
          alertThreshold: getGenreSlugCleanupAlertThreshold(),
          status: scheduledGenreSlugCleanup.getStatus(),
          retention: {
            days: retention.days,
            maxRows: retention.maxRows,
          },
        });
      } catch (err: any) {
        logger.error(
          "[genre-slug-cleanup runs] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/maintenance/genre-slug-cleanup/runs/:id/demotions",
    requireAdmin,
    async (req: Request, res: Response): Promise<void> => {
      try {
        const id = String(req.params.id ?? "");
        if (!/^[a-f0-9]{24}$/i.test(id)) {
          res.status(400).json({ error: "invalid_run_id" });
          return;
        }
        const run = await pgGenreCleanup().run(id);
        if (!run) {
          res.status(404).json({ error: "run_not_found" });
          return;
        }
        const windowEnd = run.finishedAt ?? new Date();
        const limit = Math.max(
          1,
          Math.min(500, Number(req.query.limit) || 200),
        );
        const demotions = await pgGenreCleanup().demotions({since:run.startedAt,until:windowEnd,limit:Math.floor(limit)});
        res.json({
          runId: id,
          window: {
            startedAt: run.startedAt,
            endedAt: windowEnd,
            runStatus: run.status,
            isOpenEnded: !run.finishedAt,
          },
          demotions,
          total: demotions.length,
          limit,
        });
      } catch (err: any) {
        logger.error(
          "[genre-slug-cleanup demotions] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  // Task #233: admin-tunable BackfillRun retention. Lets admins adjust
  // the days-to-keep / max-rows thresholds the prune sweep enforces
  // without needing ops to flip BACKFILL_RETENTION_* env vars and
  // redeploy. Stored under the `backfill-retention` AdminSetting key;
  // env vars remain a fallback when no override has been set, and
  // built-in defaults (90d / 200 rows) win when neither is configured.
  app.get(
    "/api/admin/settings/backfill-retention",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        const stored = await loadStoredBackfillRetentionSettings({ bypassCache: true });
        const env = getEnvBackfillRetention();
        const defaults = getDefaultBackfillRetention();
        const resolved = await resolveBackfillRetentionSettings();
        const doc = await getAdminSetting(BACKFILL_RETENTION_SETTINGS_KEY);
        res.json({
          stored,
          env: {
            days: env.days.source === "env" ? env.days.value : null,
            maxRows: env.maxRows.source === "env" ? env.maxRows.value : null,
          },
          defaults,
          effective: {
            days: resolved.days,
            maxRows: resolved.maxRows,
            source: resolved.source,
          },
          bounds: {
            daysMin: BACKFILL_RETENTION_DAYS_MIN,
            daysMax: BACKFILL_RETENTION_DAYS_MAX,
            maxRowsMin: BACKFILL_RETENTION_MAX_ROWS_MIN,
            maxRowsMax: BACKFILL_RETENTION_MAX_ROWS_MAX,
          },
          updatedAt: doc?.updatedAt ?? null,
          updatedBy: doc?.updatedBy ?? null,
        });
      } catch (err: any) {
        logger.error("[backfill-retention] read error:", err?.message || err);
        res.status(500).json({ error: "Failed to read settings" });
      }
    },
  );

  // Task #319: dry-run that reports how many BackfillRun rows would be
  // pruned under proposed thresholds — without actually deleting
  // anything. Lets the UI prompt for explicit confirmation when an
  // admin's typo (e.g. 9 instead of 90) would wipe out most of the
  // history on the next sweep. Empty/null inputs fall back to the same
  // env/default resolution chain `pruneOldBackfillRuns` uses, so the
  // preview matches what would actually happen at sweep time. The
  // arithmetic mirrors `pruneOldBackfillRuns`: kept rows = the newest
  // `maxRows` documents whose `startedAt` is within the cutoff window.
  app.post(
    "/api/admin/settings/backfill-retention/preview",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as { days?: unknown; maxRows?: unknown };

        const parseField = (
          raw: unknown,
          min: number,
          max: number,
          field: string,
        ): number | null | { error: string } => {
          if (raw === undefined || raw === null || raw === "") return null;
          const n = Number(raw);
          if (!Number.isFinite(n) || n < min || n > max) {
            return {
              error: `${field} must be an integer between ${min} and ${max}`,
            };
          }
          return Math.floor(n);
        };

        const daysParsed = parseField(
          body.days,
          BACKFILL_RETENTION_DAYS_MIN,
          BACKFILL_RETENTION_DAYS_MAX,
          "days",
        );
        if (daysParsed && typeof daysParsed === "object" && "error" in daysParsed) {
          return void res.status(400).json({ error: daysParsed.error });
        }
        const maxRowsParsed = parseField(
          body.maxRows,
          BACKFILL_RETENTION_MAX_ROWS_MIN,
          BACKFILL_RETENTION_MAX_ROWS_MAX,
          "maxRows",
        );
        if (
          maxRowsParsed &&
          typeof maxRowsParsed === "object" &&
          "error" in maxRowsParsed
        ) {
          return void res.status(400).json({ error: maxRowsParsed.error });
        }

        // Resolve the effective values that would actually be enforced
        // — proposed override > current DB-stored override > env >
        // default — so a partial form (only one field changed) still
        // previews accurately for any caller, not just the SEO
        // maintenance page that always sends both fields. Mirrors the
        // chain `resolveBackfillRetentionSettings()` uses at sweep
        // time.
        const resolved = await resolveBackfillRetentionSettings();
        const effectiveDays = (daysParsed as number | null) ?? resolved.days;
        const effectiveMaxRows =
          (maxRowsParsed as number | null) ?? resolved.maxRows;

        const {total,kept,removed,percent}=await pgCoverage().retentionPreview(effectiveDays,effectiveMaxRows);

        res.json({
          proposed: {
            days: (daysParsed as number | null) ?? null,
            maxRows: (maxRowsParsed as number | null) ?? null,
          },
          effective: {
            days: effectiveDays,
            maxRows: effectiveMaxRows,
          },
          total,
          kept,
          removed,
          percent,
        });
      } catch (err: any) {
        logger.error(
          "[backfill-retention preview] error:",
          err?.message || err,
        );
        res.status(500).json({ error: "Failed to preview retention" });
      }
    },
  );

  app.put(
    "/api/admin/settings/backfill-retention",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const body = (req.body ?? {}) as { days?: unknown; maxRows?: unknown };
        const next: { days: number | null; maxRows: number | null } = {
          days: null,
          maxRows: null,
        };

        if (body.days !== undefined && body.days !== null && body.days !== "") {
          const n = Number(body.days);
          if (
            !Number.isFinite(n) ||
            n < BACKFILL_RETENTION_DAYS_MIN ||
            n > BACKFILL_RETENTION_DAYS_MAX
          ) {
            return void res.status(400).json({
              error: `days must be an integer between ${BACKFILL_RETENTION_DAYS_MIN} and ${BACKFILL_RETENTION_DAYS_MAX}`,
            });
          }
          next.days = Math.floor(n);
        }

        if (
          body.maxRows !== undefined &&
          body.maxRows !== null &&
          body.maxRows !== ""
        ) {
          const n = Number(body.maxRows);
          if (
            !Number.isFinite(n) ||
            n < BACKFILL_RETENTION_MAX_ROWS_MIN ||
            n > BACKFILL_RETENTION_MAX_ROWS_MAX
          ) {
            return void res.status(400).json({
              error: `maxRows must be an integer between ${BACKFILL_RETENTION_MAX_ROWS_MIN} and ${BACKFILL_RETENTION_MAX_ROWS_MAX}`,
            });
          }
          next.maxRows = Math.floor(n);
        }

        const adminAuth = (req.session as any)?.adminAuth;
        const updatedBy =
          typeof adminAuth?.username === "string" && adminAuth.username.length > 0
            ? adminAuth.username
            : null;
        const { changedAt: now } = await upsertAdminSettingWithHistory({
          key: BACKFILL_RETENTION_SETTINGS_KEY,
          value: next,
          changedBy: updatedBy,
          logTag: "backfill-retention",
        });

        invalidateBackfillRetentionCache();

        const stored = await loadStoredBackfillRetentionSettings({ bypassCache: true });
        const env = getEnvBackfillRetention();
        const defaults = getDefaultBackfillRetention();
        const resolved = await resolveBackfillRetentionSettings();
        const doc = await getAdminSetting(BACKFILL_RETENTION_SETTINGS_KEY);
        res.json({
          stored,
          env: {
            days: env.days.source === "env" ? env.days.value : null,
            maxRows: env.maxRows.source === "env" ? env.maxRows.value : null,
          },
          defaults,
          effective: {
            days: resolved.days,
            maxRows: resolved.maxRows,
            source: resolved.source,
          },
          bounds: {
            daysMin: BACKFILL_RETENTION_DAYS_MIN,
            daysMax: BACKFILL_RETENTION_DAYS_MAX,
            maxRowsMin: BACKFILL_RETENTION_MAX_ROWS_MIN,
            maxRowsMax: BACKFILL_RETENTION_MAX_ROWS_MAX,
          },
          updatedAt: doc?.updatedAt ?? now,
          updatedBy: doc?.updatedBy ?? updatedBy,
        });
      } catch (err: any) {
        logger.error("[backfill-retention] write error:", err?.message || err);
        res.status(500).json({ error: "Failed to write settings" });
      }
    },
  );

  app.delete(
    "/api/admin/settings/backfill-retention",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const adminAuth = (req.session as any)?.adminAuth;
        const changedBy =
          typeof adminAuth?.username === "string" && adminAuth.username.length > 0
            ? adminAuth.username
            : null;
        await clearAdminSettingWithHistory({
          key: BACKFILL_RETENTION_SETTINGS_KEY,
          changedBy,
          logTag: "backfill-retention",
        });

        invalidateBackfillRetentionCache();

        const stored = await loadStoredBackfillRetentionSettings({ bypassCache: true });
        const env = getEnvBackfillRetention();
        const defaults = getDefaultBackfillRetention();
        const resolved = await resolveBackfillRetentionSettings();
        res.json({
          stored,
          env: {
            days: env.days.source === "env" ? env.days.value : null,
            maxRows: env.maxRows.source === "env" ? env.maxRows.value : null,
          },
          defaults,
          effective: {
            days: resolved.days,
            maxRows: resolved.maxRows,
            source: resolved.source,
          },
          bounds: {
            daysMin: BACKFILL_RETENTION_DAYS_MIN,
            daysMax: BACKFILL_RETENTION_DAYS_MAX,
            maxRowsMin: BACKFILL_RETENTION_MAX_ROWS_MIN,
            maxRowsMax: BACKFILL_RETENTION_MAX_ROWS_MAX,
          },
          updatedAt: null,
          updatedBy: null,
        });
      } catch (err: any) {
        logger.error("[backfill-retention] clear error:", err?.message || err);
        res.status(500).json({ error: "Failed to clear settings" });
      }
    },
  );

  // Task #320: append-only audit trail of who changed the backfill
  // retention thresholds and when. Mirrors the shape returned by the
  // coverage-drop alert history endpoint so the frontend can render it
  // with the same row layout.
  app.get(
    "/api/admin/settings/backfill-retention/history",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const entries = await listAdminSettingHistory(
          BACKFILL_RETENTION_SETTINGS_KEY,
          parseHistoryLimit(req.query.limit),
        );
        res.json({ entries });
      } catch (err: any) {
        logger.error(
          "[backfill-retention] history read error:",
          err?.message || err,
        );
        res.status(500).json({ error: "Failed to read history" });
      }
    },
  );

  // -------------------------------------------------------------------------
  // Logo enrichment: scrape station homepages for an icon to close the gap of
  // stations that emit NO indexable image. Env-gated cron (default OFF); this
  // manual trigger lets admins kick a (optionally country/limit-scoped) sweep
  // on demand and watch progress. Mirrors the genre-slug-cleanup single-lock
  // fire-and-forget pattern.
  // -------------------------------------------------------------------------
  app.post(
    "/api/admin/maintenance/logo-enrichment/run",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const { scheduledLogoEnrichment } = await import(
          "../services/scheduled-logo-enrichment"
        );

        if (scheduledLogoEnrichment.getStatus().isRunning) {
          return void res.status(409).json({
            error: "already_running",
            status: scheduledLogoEnrichment.getStatus(),
          });
        }

        // Optional { countryCode } slice — reject anything that isn't a
        // 2-letter ISO code so we don't run an unintended global sweep.
        const rawCountry = (req.body?.countryCode as string | undefined) ?? null;
        let countryCode: string | undefined;
        if (rawCountry !== null && rawCountry !== "") {
          const normalized = String(rawCountry).trim().toUpperCase();
          if (!/^[A-Z]{2}$/.test(normalized)) {
            return void res.status(400).json({
              error: "invalid_country_code",
              message:
                "countryCode must be a 2-letter ISO code (e.g. 'TR') or omitted.",
            });
          }
          countryCode = normalized;
        }

        // Optional { limit } slice for safe manual testing.
        let limit: number | undefined;
        if (req.body?.limit !== undefined && req.body?.limit !== null && req.body?.limit !== "") {
          const n = Number(req.body.limit);
          if (!Number.isFinite(n) || n < 1) {
            return void res.status(400).json({
              error: "invalid_limit",
              message: "limit must be a positive integer or omitted.",
            });
          }
          limit = Math.floor(n);
        }

        // Fire-and-forget: runOnce resolves only when the full sweep finishes
        // (potentially many minutes). The singleton lock prevents a second
        // concurrent run; clients poll /status for progress.
        scheduledLogoEnrichment
          .runOnce("admin:manual", { countryCode, limit })
          .catch((err) => {
            logger.error("[logo-enrichment manual] crashed:", err);
          });

        res.json({ ok: true, status: scheduledLogoEnrichment.getStatus() });
      } catch (err: any) {
        logger.error(
          "[logo-enrichment manual] failed to start:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );

  app.get(
    "/api/admin/maintenance/logo-enrichment/status",
    requireAdmin,
    async (_req: Request, res: Response) => {
      try {
        const { scheduledLogoEnrichment } = await import(
          "../services/scheduled-logo-enrichment"
        );
        res.json({ status: scheduledLogoEnrichment.getStatus() });
      } catch (err: any) {
        logger.error(
          "[logo-enrichment status] error:",
          err?.message || err,
        );
        res.status(500).json({ error: err?.message || "internal_error" });
      }
    },
  );
}
