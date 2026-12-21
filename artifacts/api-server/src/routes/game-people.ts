import type { Express, Request } from 'express'
import { rateLimit } from 'express-rate-limit'
import { getPostgresPool } from '../postgres-runtime'
import { requireAuth } from '../middleware/auth'
import { seasonKey } from '../games/standings'

type Playing = (ids: Set<string>) => Map<string, string>

// Directory hints are opt-in. Never expose the table, station, opponents or a private hand.
export async function readGamePeople(viewer: string, ids: string[], playing: Playing) {
  const { rows } = await getPostgresPool().query(
    `SELECT u.id, u.preferences->>'favoriteGame' AS favorite, best.mode, best.wins, best.games
       FROM users u
       LEFT JOIN LATERAL (
         SELECT t.mode, t.games, t.wins FROM game_league_totals t
         WHERE t.user_id=u.id AND t.season=$3 AND t.games > 0
         ORDER BY t.wins DESC,t.games DESC,t.mode LIMIT 1
       ) best ON true
       WHERE u.id = ANY($2::text[]) AND u.id <> $1 AND u.status='active'
         AND u.is_public_profile IS TRUE AND coalesce(u.source->>'isActive','true') <> 'false'
         AND (u.preferences->>'gameAudience'='everyone' OR
           (u.preferences->>'gameAudience'='followers' AND EXISTS (
             SELECT 1 FROM user_follows f WHERE f.follower_id=$1 AND f.following_id=u.id)))
         AND NOT EXISTS (SELECT 1 FROM direct_chat_blocks b
          WHERE (b.user_id=$1 AND b.blocked_user_id=u.id) OR (b.blocked_user_id=$1 AND b.user_id=u.id))`,
    [viewer, ids, seasonKey()],
  )
  const live = playing(new Set(rows.map(r => r.id)))
  const expiresAt = new Date(Date.now() + 25_000).toISOString()
  return rows.flatMap(r => {
    const current = live.get(r.id)
    const favorite = ['classic','101','canak','frekans'].includes(r.favorite) && r.favorite
    const base = { userId: r.id, expiresAt }
    if (current) return [{ ...base, kind: 'playing', mode: current }]
    if (r.wins > 0) return [{ ...base, kind: 'wins', mode: r.mode, wins: r.wins }]
    if (favorite) return [{ ...base, kind: 'favorite', mode: favorite }]
    if (r.games >= 3) return [{ ...base, kind: 'frequent', mode: r.mode }]
    return []
  })
}

export function registerGamePeople(app: Express, playing: Playing) {
  app.get('/api/games/people', rateLimit({ windowMs: 60000, limit: 120 }), requireAuth, async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    const ids = typeof req.query.ids === 'string' ? [...new Set(req.query.ids.split(','))] : []
    if (!ids.length || ids.length > 40 || ids.some(id => !/^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
      res.sendStatus(400)
      return
    }
    try {
      const owner = String((req as Request & { user: { _id: string } }).user._id)
      res.json({ players: await readGamePeople(owner, ids, playing) })
    } catch {
      res.sendStatus(503)
    }
  })
}
