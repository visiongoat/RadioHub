import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { getPostgresPool } from "../postgres-runtime";
import { requireAuth } from "../middleware/auth";

const sources = new Set([
  "google-search", "google-ads", "bing-search", "facebook", "instagram", "youtube",
  "tiktok", "newsletter", "referral", "partner",
]);

export function registerAccountAcquisition(app: Express) {
  const limit = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: "draft-7", legacyHeaders: false });
  app.post("/api/account/acquisition", limit, requireAuth, async (req, res) => {
    const origin = req.get("Origin");
    if (origin && origin !== "https://themegaradio.com" && origin !== "https://www.themegaradio.com") return void res.sendStatus(403);
    const source = req.body?.source;
    if (source !== null && (typeof source !== "string" || !sources.has(source))) return void res.sendStatus(400);
    const userId = String((req.user as { _id: string })._id);
    try {
      if (source === null) await getPostgresPool().query("DELETE FROM account_acquisition WHERE user_id=$1", [userId]);
      else await getPostgresPool().query(`INSERT INTO account_acquisition(user_id,source) VALUES($1,$2)
        ON CONFLICT(user_id) DO NOTHING`, [userId,source]);
      res.sendStatus(204);
    } catch { res.sendStatus(503); }
  });
}
