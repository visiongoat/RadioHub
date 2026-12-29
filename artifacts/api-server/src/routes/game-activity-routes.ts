import { voicePage } from '../games/voice-page'
import type { Express, RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import { getPostgresPool } from '../postgres-runtime'

type Activity = {
  hand: string
  mode: 'classic' | '101' | 'canak' | 'frekans'
  guest: boolean
  status: 'playing' | 'paused' | 'finished' | 'left'
}
export function isGameActivity(value: unknown): value is Activity {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 4) return false
  const { hand, mode, guest, status } = value as Activity
  return (
    typeof hand === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(hand) &&
    ['classic', '101', 'canak', 'frekans'].includes(mode) &&
    typeof guest === 'boolean' &&
    ['playing', 'paused', 'finished', 'left'].includes(status)
  )
}

// One UUID for one dealt hand. A duplicate heartbeat cannot revive a closed hand.
// Only operational counters are accepted. Scores, rewards and entitlements never use them.
export async function recordGame(event: Activity) {
  await getPostgresPool().query(
    `INSERT INTO game_activity(hand_id, mode, guest, status)
    VALUES ($1,$2,$3,$4)
    ON CONFLICT (hand_id) DO UPDATE SET last_seen=now(), status=excluded.status
    WHERE NOT game_activity.network AND game_activity.mode=excluded.mode AND game_activity.status IN ('playing','paused')`,
    [event.hand, event.mode, event.guest, event.status],
  )
}

export async function gameTotals() {
  const { rows } = await getPostgresPool().query(`WITH events AS (
    SELECT mode,guest,network,ranked,with_radio,seats,guests,started_at,last_seen,status,
     (status='playing' AND seats>0 AND last_seen>now()-interval '75 seconds') AS active
    FROM game_activity)
    SELECT m.mode, count(e.mode)::int AS starts,
      count(*) FILTER(WHERE e.status='finished')::int AS completed,
      count(*) FILTER(WHERE e.status='left' OR (e.status IN ('playing','paused') AND e.last_seen<=now()-interval '75 seconds'))::int AS abandoned,
      count(*) FILTER(WHERE e.started_at>=now()-interval '1 day')::int AS "lastDay",
      count(*) FILTER(WHERE e.started_at>=now()-interval '7 days')::int AS "lastWeek",
      coalesce(sum(seats) FILTER(WHERE e.active),0)::int AS playing,
      count(*) FILTER(WHERE e.active)::int AS tables,
      ARRAY[
        count(*) FILTER(WHERE e.active AND network AND seats=1)::int,
        count(*) FILTER(WHERE e.active AND network AND seats=2)::int,
        count(*) FILTER(WHERE e.active AND network AND seats=3)::int,
        count(*) FILTER(WHERE e.active AND network AND seats=4)::int
      ] AS occupancy,
      coalesce(sum(CASE WHEN network THEN guests WHEN guest THEN 1 ELSE 0 END) FILTER(WHERE e.active),0)::int AS guests,
      count(*) FILTER(WHERE e.ranked)::int AS league,count(*) FILTER(WHERE e.with_radio)::int AS radio,
      coalesce(round(avg(extract(epoch from e.last_seen-e.started_at)) FILTER (WHERE e.status='finished')),0)::int AS duration
    FROM (VALUES ('classic'),('101'),('canak'),('frekans')) AS m(mode)
    LEFT JOIN events e ON e.mode=m.mode GROUP BY m.mode`)
  return {
    source: process.env.MEGA_GAME_TABLES === '1' ? 'network' : 'mobile',
    asOf: new Date().toISOString(),
    games: rows,
  }
}

export async function pendingGameReports() {
  const { rows } = await getPostgresPool()
    .query(`SELECT r.id,r.hand_id AS hand,r.mode,r.reason,r.created_at AS created,
    r.reporter,r.player,r.reporter_guest AS "reporterGuest",r.player_guest AS "playerGuest",
    a.username AS "reporterName",b.username AS "playerName"
    FROM game_reports r
    LEFT JOIN users a ON NOT r.reporter_guest AND a.id=r.reporter
    LEFT JOIN users b ON NOT r.player_guest AND b.id=r.player
    WHERE r.reviewed_at IS NULL ORDER BY r.created_at,r.id LIMIT 50`)
  return rows
}
export async function reviewGameReport(id: string) {
  return (
    (
      await getPostgresPool().query(
        'UPDATE game_reports SET reviewed_at=now() WHERE id=$1 AND reviewed_at IS NULL',
        [id],
      )
    ).rowCount === 1
  )
}
export function registerGameRoutes(app: Express, requireAdmin: RequestHandler, read = gameTotals) {
  const limit = rateLimit({ windowMs: 60000, limit: 180, standardHeaders: true, legacyHeaders: false })
  app.get('/api/games/availability', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json({ tables: process.env.MEGA_GAME_TABLES === '1' })
  })
  if (process.env.MEGA_GAME_TABLES === '1')
    app.get('/api/games/table-audio', (_req, res) => {
      res
        .set({
          'Content-Security-Policy':
            "default-src 'none'; script-src 'unsafe-inline'; media-src blob:; frame-ancestors 'none'",
          'Cache-Control': 'no-store',
          'Permissions-Policy': 'camera=(), microphone=(self)',
        })
        .type('html')
        .send(voicePage)
    })
  app.post('/api/games/activity', limit, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const event: unknown = req.body
    if (!isGameActivity(event)) {
      res.status(400).json({ error: 'Invalid game event' })
      return
    }
    try {
      await recordGame(event)
      res.sendStatus(204)
    } catch {
      res.status(503).json({ error: 'Game activity unavailable' })
    }
  })
  let last: Awaited<ReturnType<typeof gameTotals>> | undefined
  let pending: Promise<Awaited<ReturnType<typeof gameTotals>>> | undefined
  let expires = 0
  app.get('/api/admin/games/reports', requireAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      res.json(await pendingGameReports())
    } catch {
      res.status(503).json({ error: 'Player reports unavailable' })
    }
  })
  app.post('/api/admin/games/reports/:id/review', requireAdmin, async (req, res) => {
    if (
      typeof req.params.id !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(req.params.id)
    ) {
      res.sendStatus(400)
      return
    }
    try {
      res.sendStatus((await reviewGameReport(req.params.id)) ? 204 : 404)
    } catch {
      res.status(503).json({ error: 'Could not update report' })
    }
  })
  app.get('/api/admin/games', requireAdmin, async (_req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try {
      if (!last || Date.now() >= expires) {
        pending ??= read().finally(() => {
          pending = undefined
        })
        last = await pending
        expires = Date.now() + 2500
      }
      res.json(last)
    } catch {
      res.status(503).json({ error: 'Game activity unavailable' })
    }
  })
}
