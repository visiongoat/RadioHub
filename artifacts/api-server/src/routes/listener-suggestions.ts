import type { Express } from 'express';
import { findActiveAuthToken } from '../data/auth-token-store';
import { pgListenerSuggestions, pgStationAudience, type ListenerContext } from '../data/listener-suggestions';
import { logger } from '../utils/logger';

export function listenerContext(query: Record<string, unknown>): ListenerContext | null {
  const { surface, stationId, genre, limit = '32' } = query;
  if (typeof limit !== 'string' || !/^[1-9]\d{0,3}$/.test(limit)) return null;
  const size = Math.min(32, Number(limit));
  if (surface === 'station' && typeof stationId === 'string' && /^[a-z0-9_-]{1,96}$/i.test(stationId)) {
    return { surface, stationId, limit: size };
  }
  if (surface === 'genre' && typeof genre === 'string') {
    const slug = genre.trim();
    if (/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _&+.-]{0,79}$/u.test(slug) && !/^(?:all|unknown)$/i.test(slug)) {
      return { surface, genre: slug, limit: size };
    }
  }
  if (surface === 'home' || surface === 'catalog') return { surface, limit: size };
  return null;
}

export function registerListenerSuggestions(app: Express) {
  app.get('/api/users/listener-suggestions', async (req, res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    res.set('Cache-Control', 'private, no-store');
    res.set('CDN-Cache-Control', 'no-store');
    res.set('Cloudflare-CDN-Cache-Control', 'no-store');
    res.vary('Authorization').vary('Cookie');
    const context = listenerContext(req.query);
    if (!context) return void res.status(400).json({ error: 'Invalid listener suggestion context' });
    try {
      // A stale mobile login must never silently become an unfiltered guest request.
      const header = req.get('authorization');
      const token = header?.match(/^Bearer (\S+)$/i)?.[1];
      const session = req.session as any;
      const sessionId = session?.user?.userId || session?.userId || (req.user as any)?._id
        || (req.user as any)?.id || session?.passport?.user;
      const viewer = header !== undefined
        ? token && (await findActiveAuthToken(token, false))?.userId
        : typeof sessionId === 'string' ? sessionId : null;
      if (header !== undefined && !viewer) return void res.status(401).json({ code: 'AUTH_REQUIRED' });
      // Older clients label every returned station user as a favorite.
      if (context.surface === 'station' && req.query.tiers === '1') {
        const audience = await pgStationAudience(context, viewer || null);
        return void res.json({ ...context, ...audience });
      }
      const users = await pgListenerSuggestions(context, viewer || null);
      res.json({ ...context, users });
    } catch (error) {
      logger.error({ err: error }, 'Could not load listener suggestions');
      res.status(500).json({ error: 'Could not load listener suggestions' });
    }
  });
}
