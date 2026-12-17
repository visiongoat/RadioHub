import { randomUUID } from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { getPostgresPool } from '../postgres-runtime';
import { logger } from '../utils/logger';

const route = '/api/listening/activity';
const validId = /^[a-zA-Z0-9_-]{1,128}$/;
const audiences = new Set(['off', 'followers', 'everyone']);

export function registerSocialListeningRoutes(app: Express) {
  const authenticated = (handler: (req: Request, res: Response, owner: string) => Promise<void>) =>
    [requireAuth, async (req: Request, res: Response) => {
      res.set('Cache-Control', 'private, no-store');
      try {
        await handler(req, res, String((req as Request & { user: { _id: string } }).user._id));
      } catch (error) {
        logger.error('Listening activity request failed:', error);
        res.status(503).json({ error: 'Listening activity is unavailable' });
      }
    }] as const;

  app.get(route + '/preferences', ...authenticated(async (_req, res, owner) => {
    const { rows } = await getPostgresPool().query(
      'SELECT audience, revision FROM listening_activity WHERE user_id = $1', [owner],
    );
    res.json(rows[0] ?? { audience: 'off', revision: null });
  }));

  app.put(route + '/preferences', ...authenticated(async (req, res, owner) => {
    const audience = req.body?.audience;
    if (!audiences.has(audience)) {
      res.status(400).json({ error: 'Invalid listening audience' });
      return;
    }
    const revision = randomUUID();
    const { rows } = await getPostgresPool().query(
      `INSERT INTO listening_activity (user_id, audience, revision)
       SELECT id, $2, $3 FROM users
       WHERE id = $1 AND status = 'active' AND ($2 = 'off' OR is_public_profile IS TRUE)
       ON CONFLICT (user_id) DO UPDATE SET audience = excluded.audience, revision = excluded.revision,
         station_id = NULL, publisher_id = NULL, expires_at = NULL
       RETURNING audience, revision`, [owner, audience, revision],
    );
    if (!rows[0]) {
      res.status(409).json({ code: 'PRIVATE_PROFILE', error: 'Listening activity requires a public profile' });
      return;
    }
    res.json(rows[0]);
  }));

  app.put(route + '/presence', ...authenticated(async (req, res, owner) => {
    const { stationId, publisherId, revision } = req.body ?? {};
    if (typeof publisherId !== 'string' || !validId.test(publisherId)
      || typeof revision !== 'string' || !validId.test(revision)
      || (stationId !== null && (typeof stationId !== 'string' || !validId.test(stationId)))) {
      res.status(400).json({ error: 'Invalid listening activity' });
      return;
    }
    if (stationId === null) {
      await getPostgresPool().query(
        `UPDATE listening_activity SET station_id = NULL, expires_at = NULL, publisher_id = NULL
         WHERE user_id = $1 AND revision = $2 AND publisher_id = $3`, [owner, revision, publisherId],
      );
    } else {
      const { rowCount } = await getPostgresPool().query(
        `UPDATE listening_activity a
         SET station_id = s.id, publisher_id = $3, expires_at = now() + interval '75 seconds'
         FROM users u, stations s
         WHERE a.user_id = $1 AND a.revision = $2 AND a.audience <> 'off'
           AND u.id = a.user_id AND u.is_public_profile IS TRUE AND u.status = 'active'
           AND s.id = $4 AND (s.is_list_visible IS TRUE OR s.visibility_expires_at <= now())`,
        [owner, revision, publisherId, stationId],
      );
      if (rowCount !== 1) {
        res.status(409).json({ code: 'LISTENING_ACTIVITY_REJECTED', error: 'Listening activity was not updated' });
        return;
      }
    }
    res.sendStatus(204);
  }));

  app.get(route + '/people', ...authenticated(async (req, res, owner) => {
    const ids = typeof req.query.ids === 'string' ? [...new Set(req.query.ids.split(','))] : [];
    if (!ids.length || ids.length > 40 || ids.some(id => !validId.test(id))) {
      res.status(400).json({ error: 'Invalid listener IDs' });
      return;
    }
    const { rows } = await getPostgresPool().query(
      `SELECT a.user_id AS "userId", s.id AS "stationId", s.name AS "stationName",
              s.slug AS "stationSlug", a.expires_at AS "expiresAt",
              f.following_id IS NOT NULL AS "isFollowing"
       FROM listening_activity a JOIN users u ON u.id = a.user_id
       JOIN stations s ON s.id = a.station_id
       LEFT JOIN user_follows f ON f.follower_id = $1 AND f.following_id = a.user_id
       WHERE a.user_id = ANY($2::text[]) AND a.user_id <> $1 AND a.expires_at > now()
         AND u.is_public_profile IS TRUE AND u.status = 'active'
         AND (s.is_list_visible IS TRUE OR s.visibility_expires_at <= now())
         AND (a.audience = 'everyone' OR (a.audience = 'followers' AND f.following_id IS NOT NULL))
         AND (NOT $3::boolean OR f.following_id IS NOT NULL)
         AND NOT EXISTS (
           SELECT 1 FROM direct_chat_blocks b
           WHERE (b.user_id = $1 AND b.blocked_user_id = a.user_id)
              OR (b.blocked_user_id = $1 AND b.user_id = a.user_id)
         )`, [owner, ids, req.query.followingOnly === '1'],
    );
    res.json({ listeners: rows });
  }));
}
