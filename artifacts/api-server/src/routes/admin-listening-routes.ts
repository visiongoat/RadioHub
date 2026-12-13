import type { Express, RequestHandler } from 'express';
import { pgAdminListeningTotals, type AdminListeningTotals } from '../data/postgres-admin-listening';
import { readGa4ListeningTotals } from '../services/ga4-listening-report';

export function createAdminListeningHandler(
  readHistory = pgAdminListeningTotals,
  readAnalytics = readGa4ListeningTotals,
  now = Date.now,
): RequestHandler {
  let cached: AdminListeningTotals | undefined;
  let expiresAt = 0;
  let pending: Promise<AdminListeningTotals> | undefined;
  return async (_req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (!cached || now() >= expiresAt) {
        // Analytics and account history overlap. Show exactly one source.
        if (!pending) pending = readAnalytics().catch(() => null).then(result => result ?? readHistory())
          .then(result => { cached = result; expiresAt = now() + 60_000; return result; })
          .finally(() => { pending = undefined; });
        await pending;
      }
      res.json(cached);
    } catch {
      res.status(503).json({ error: 'Listening totals are temporarily unavailable' });
    }
  };
}

export function registerAdminListeningRoutes(app: Express, requireAdmin: RequestHandler) {
  app.get('/api/admin/listening-totals', requireAdmin, createAdminListeningHandler());
}
