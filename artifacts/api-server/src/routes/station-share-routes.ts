import type { Express, Request, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pgRecordStationShare, pgStationShareTotals, type StationShareEvent } from '../data/postgres-station-shares';

const stationId = /^[a-z0-9][a-z0-9_.:-]{0,127}$/i;
const eventId = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function isShareEvent(value: unknown): value is StationShareEvent {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const event = value as Partial<StationShareEvent>;
  return typeof event.eventId === 'string' && eventId.test(event.eventId)
    && (event.method === 'native' || event.method === 'clipboard') && event.platform === 'web';
}

export function registerStationShareRoutes(app: Express, requireAdmin: RequestHandler) {
  const limit = rateLimit({
    windowMs: 60_000, limit: 30, standardHeaders: true, legacyHeaders: false,
    message: { error: 'Too many share reports' },
  });

  // Guests and members use the same anonymous, JSON-only event format.
  app.post('/api/stations/:id/share', limit, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!req.is('application/json')) return void res.status(415).json({ error: 'JSON content is required' });
    const raw = (req as Request & { rawBody?: string }).rawBody;
    if (Number(req.get('content-length')) > 1024 || (raw && Buffer.byteLength(raw) > 1024)) {
      return void res.status(413).json({ error: 'Share report is too large' });
    }
    const id = String(req.params.id);
    if (!stationId.test(id) || !isShareEvent(req.body)) {
      return void res.status(400).json({ error: 'Invalid share event' });
    }
    try {
      if (!await pgRecordStationShare(id, req.body)) return void res.status(404).json({ error: 'Station not found' });
      res.json({ success: true });
    } catch {
      res.status(503).json({ error: 'Station sharing metrics are temporarily unavailable' });
    }
  });

  app.get('/api/admin/station-shares', requireAdmin, async (_req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      res.json(await pgStationShareTotals());
    } catch {
      res.status(503).json({ error: 'Station sharing metrics are temporarily unavailable' });
    }
  });
}
