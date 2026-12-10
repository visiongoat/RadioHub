import type { Express, RequestHandler } from "express";
import { getPostgresPool } from "../postgres-runtime";
import { ORDER_REPORT_TIME_ZONE } from "../data/postgres-admin-orders";
import { logger } from "../utils/logger";

const providers = ["apple", "google", "amazon", "huawei", "paddle", "stripe"];
const localDate = new Intl.DateTimeFormat("sv-SE", { timeZone: ORDER_REPORT_TIME_ZONE, dateStyle: "short" });
const dateOnly = (value: unknown): value is string =>
  typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function registerAdminOrderFinance(app: Express, requireAdmin: RequestHandler) {
  app.get("/api/admin/orders/finance", requireAdmin, async (req, res) => {
    const provider = typeof req.query.provider === "string" ? req.query.provider : "all";
    if (provider !== "all" && !providers.includes(provider)) return void res.status(400).json({ error: "Unknown store." });
    try {
      const { rows: [result] } = await getPostgresPool().query(`
        WITH scope AS (SELECT * FROM admin_order_finance_records WHERE ($1='all' OR provider=$1)),
        records AS (
          SELECT provider,kind,reference,period_start::text,period_end::text,recorded_date::text,currency,amount::text
          FROM scope ORDER BY period_end DESC,recorded_date DESC,provider,kind,reference,currency LIMIT 100
        ),
        totals AS (
          SELECT provider,period_start::text,period_end::text,currency,
            sum(amount) FILTER (WHERE kind='proceeds') AS proceeds,
            sum(amount) FILTER (WHERE kind='payout') AS payout
          FROM scope GROUP BY provider,period_start,period_end,currency
          ORDER BY period_end DESC,period_start DESC,provider,currency LIMIT 30
        )
        SELECT COALESCE((SELECT json_agg(records) FROM records),'[]') records,
          COALESCE((SELECT json_agg(entry) FROM (
            SELECT totals.*,proceeds-payout AS difference FROM totals
          ) entry),'[]') totals`, [provider]);
      res.json(result);
    } catch (error) {
      logger.error({ err: error }, "Could not read order finance records");
      res.status(503).json({ error: "Finance records are unavailable." });
    }
  });

  app.post("/api/admin/orders/finance", requireAdmin, async (req, res) => {
    if (!req.is("application/json")) return void res.sendStatus(415);
    const { provider, kind, periodStart, periodEnd, recordedDate, currency, amount } = req.body ?? {};
    const reference = typeof req.body?.reference === "string" ? req.body.reference.trim() : "";
    if (!providers.includes(provider) || !["proceeds", "payout"].includes(kind) || !reference || reference.length > 120 ||
        !dateOnly(periodStart) || !dateOnly(periodEnd) || !dateOnly(recordedDate) ||
        periodEnd < periodStart || recordedDate < periodEnd || recordedDate > localDate.format(Date.now()) ||
        typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency) ||
        typeof amount !== "string" || !/^-?\d{1,15}(\.\d{1,3})?$/.test(amount) || (kind === "payout" && Number(amount) <= 0)) {
      return void res.status(400).json({ error: "Enter a store, source reference, valid dates and an amount in the reported currency." });
    }
    const admin = (req.session as { adminAuth?: { username?: string; email?: string } } | undefined)?.adminAuth;
    const values = [provider, kind, reference, periodStart, periodEnd, recordedDate, currency, amount, admin?.username || admin?.email || "admin"];
    try {
      const result = await getPostgresPool().query(`
        INSERT INTO admin_order_finance_records AS existing
          (provider,kind,reference,period_start,period_end,recorded_date,currency,amount,recorded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (provider,kind,reference,currency) DO UPDATE SET reference=EXCLUDED.reference
        WHERE existing.period_start=EXCLUDED.period_start AND existing.period_end=EXCLUDED.period_end
          AND existing.recorded_date=EXCLUDED.recorded_date AND existing.amount=EXCLUDED.amount
        RETURNING reference`, values);
      if (result.rowCount === 0) return void res.status(409).json({ error: "This reference already exists with different details." });
      res.sendStatus(204);
    } catch (error) {
      logger.error({ err: error }, "Could not record order finance evidence");
      res.status(503).json({ error: "The finance record could not be saved." });
    }
  });
}
