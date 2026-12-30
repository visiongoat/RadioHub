import type { Express } from "express";
import {
  pgSlugStatistics,
  pgStartSlugGeneration,
  runPgSlugGeneration,
} from "../data/postgres-slug-store";
import {
  pgMaintenanceJobs,
  pgStopMaintenanceJobs,
} from "../data/postgres-maintenance-store";
import CacheManager from "../cache";
import { logger } from "../utils/logger";
import { loadSlugExistence } from "../seo/slug-existence";
export function registerSlugRoutes(app: Express, deps: any) {
  const { requireAdmin } = deps;
  if (!requireAdmin) throw new Error("slug-routes requires requireAdmin");
  app.get(
    "/api/admin/station-slugs/status",
    requireAdmin,
    async (_req, res) => {
      try {
        res.json(await pgSlugStatistics());
      } catch {
        res.status(500).json({ error: "Failed to fetch slug statistics" });
      }
    },
  );
  app.get(
    "/api/admin/station-slugs/job-status",
    requireAdmin,
    async (_req, res) => {
      try {
        res.json((await pgMaintenanceJobs("slug"))[0] || null);
      } catch {
        res.status(500).json({ error: "Failed to fetch job status" });
      }
    },
  );
  app.post("/api/admin/station-slugs/stop", requireAdmin, async (_req, res) => {
    try {
      await pgStopMaintenanceJobs("slug");
      res.json({ success: true, message: "Generation stopped" });
    } catch {
      res.status(500).json({ error: "Failed to stop generation" });
    }
  });
  // Legacy bookmarks and older admin builds must not clear published URLs.
  app.post(["/api/clear-all-slugs", "/api/generate-all-slugs"], requireAdmin, (_req, res) => {
    res.status(410).json({ error: "Bulk URL replacement is retired." });
  });
  const background = (
    id: string,
    token: string,
    all: boolean,
    stationsOnly: boolean,
  ) =>
    setImmediate(() => {
      void runPgSlugGeneration(id, token, all, stationsOnly)
        .then(async () => {
          await loadSlugExistence();
          for (const key of ["stations", "genres", "seo", "similar"])
            await CacheManager.clearByPattern(key);
        })
        .catch((error) =>
          logger.error("Slug generation worker failed:", error),
        );
    });
  app.post(
    "/api/admin/stations/generate-slugs",
    requireAdmin,
    async (req, res) => {
      try {
        if (req.body?.regenerateAll !== false)
          return void res.status(400).json({ error: "Only explicitly missing station URLs may be assigned." });
        const all = false;
        const { job, token } = await pgStartSlugGeneration(all, true);
        res.json({
          success: true,
          message:
            "Slug generation started in background for " +
            job.progress.total +
            " stations",
          status: "started",
          totalStations: job.progress.total,
          jobId: job.jobId,
        });
        background(job.jobId, token, all, true);
      } catch (error: any) {
        res
          .status(error.code === "23505" ? 409 : 500)
          .json({
            error:
              error.code === "23505"
                ? "Slug generation already running"
                : "Failed to start slug generation",
          });
      }
    },
  );
}
