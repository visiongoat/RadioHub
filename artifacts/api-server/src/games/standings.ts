import { getPostgresPool } from '../postgres-runtime'
import type { Mode } from './okey'
import { leagueChanges } from './leagueQueue'

export interface Competitor {
  id: string
  country: string | null
}
export const seasonKey = () => new Date().toISOString().slice(0, 7)
function handResult(
  hand: string,
  mode: Mode,
  players: (Competitor | null)[],
  winner: number,
  finish?: { joker: boolean; pot: number },
) {
  const changes = leagueChanges(
    players.map((p) => (p === null ? null : p.id)),
    winner,
    mode,
  )
  if (!changes) throw new Error('Invalid seats')
  const members = [...players.entries()].filter((pair): pair is [number, Competitor] => pair[1] !== null)
  const rows = members.map(([seat, player]) => {
    const won = seat === winner
    return {
      seat,
      id: player.id,
      country: player.country,
      delta: changes[seat],
      win: Number(won),
      joker: Number(won && !!finish?.joker),
      bowl: Number(won && mode === 'canak' && !!finish?.pot),
    }
  })

  return { hand: hand.toLowerCase(), mode, size: players.length, rows }
}
type Result = ReturnType<typeof handResult>

// A batch contains disjoint players in one mode and one season. Only freshly
// claimed hand ids may modify totals, even on recovery after a lost response.
async function settleGroup(month: string, hands: Result[]) {
  const db = await getPostgresPool().connect()
  const awards = new Map<string, number[]>()
  const mode = hands[0].mode
  try {
    await db.query('BEGIN')
    const insert = await db.query<{ hand_id: string }>(
      'INSERT INTO game_league_hands(hand_id) SELECT id FROM unnest($1::uuid[]) AS u(id) ORDER BY id ON CONFLICT DO NOTHING RETURNING hand_id',
      [hands.map((h) => h.hand)],
    )
    if (!insert.rowCount) {
      await db.query('ROLLBACK')
      return awards
    }
    const accepted = new Set(insert.rows.map((r) => r.hand_id))
    const rows = hands.flatMap(({ hand, size, rows }) => {
      if (!accepted.has(hand)) return []
      awards.set(hand, Array(size).fill(0))
      return rows.map((row) => ({ ...row, hand }))
    })
    // Always lock in user id order, regardless of seating order.
    const args = [month, mode, JSON.stringify(rows)]
    await db.query(
      `INSERT INTO game_league_totals(season,mode,user_id,country)
       SELECT $1,$2,id,country FROM jsonb_to_recordset($3::jsonb) AS a(id text,country text)
       ORDER BY id ON CONFLICT DO NOTHING`,
      args,
    )
    const result = await db.query<{ hand: string; seat: number; award: number }>(
      `WITH locked AS MATERIALIZED (
         SELECT t.user_id, a.*, greatest(-t.points, a.delta) AS award
         FROM game_league_totals t JOIN jsonb_to_recordset($3::jsonb)
           AS a(hand text,seat int,id text,country text,delta int,win int,joker int,bowl int) ON t.user_id=a.id
         WHERE t.season=$1 AND t.mode=$2 ORDER BY t.user_id FOR UPDATE OF t
       )
       UPDATE game_league_totals t SET games=t.games+1, wins=t.wins+l.win, points=t.points+l.award,
         joker_wins=t.joker_wins+l.joker, bowls=t.bowls+l.bowl, country=COALESCE(t.country,l.country)
       FROM locked l WHERE t.season=$1 AND t.mode=$2 AND t.user_id=l.user_id
       RETURNING l.hand,l.seat,l.award`,
      args,
    )
    if (result.rowCount !== rows.length) throw Error('Incomplete table settlement')

    for (const { hand, seat, award } of result.rows) awards.get(hand)![seat] = award
    await db.query('COMMIT')
    return awards
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}

// Bound simultaneous finals to 64 tables per transaction. Unrelated scores
// can share one database round trip per query. Never combine two changes to
// the same balance, because points are floored at zero after each hand.
function settlementsFor(mode: Result['mode']) {
  type Job = { result: Result; resolve: (awards?: number[]) => void; reject: (reason: unknown) => void }
  let pending: Job[] = []
  const players = new Set<string>()
  const hands = new Set<string>()
  let month = ''
  let immediate: ReturnType<typeof setImmediate> | undefined
  function flush() {
    if (immediate) clearImmediate(immediate)
    immediate = undefined
    const jobs = pending
    pending = []
    players.clear()
    hands.clear()
    const season = month
    void settleGroup(
      season,
      jobs.map((j) => j.result),
    ).then(
      (awards) => {
        for (const job of jobs) job.resolve(awards.get(job.result.hand))
      },
      (error) => {
        // Isolate a rejected record. Don't amplify a database outage by
        // retrying a connection or timeout error for every table.
        if (jobs.length > 1 && /^2[23]/.test(String(error?.code))) {
          for (const job of jobs)
            void settleGroup(season, [job.result]).then(
              (a) => job.resolve(a.get(job.result.hand)),
              job.reject,
            )
        } else for (const job of jobs) job.reject(error)
      },
    )
  }
  return (hand: string, members: (Competitor | null)[], winner: number, finish?: Parameters<typeof handResult>[4]) =>
    new Promise<number[] | undefined>((resolve, reject) => {
      const result = handResult(hand, mode, members, winner, finish)
      const now = seasonKey()
      if (
        pending.length &&
        (month !== now || hands.has(result.hand) || result.rows.some((row) => players.has(row.id)))
      )
        flush()
      month = now
      hands.add(result.hand)
      for (const row of result.rows) players.add(row.id)
      pending.push({ result, resolve, reject })
      if (pending.length >= 64) flush()
      else immediate ??= setImmediate(flush)
    })
}
const okeyQueues = {
  classic: settlementsFor('classic'),
  '101': settlementsFor('101'),
  canak: settlementsFor('canak'),
}

export async function settleHand(
  hand: string,
  mode: Mode | 'frekans',
  players: (Competitor | null)[],
  winner: number,
  finish?: { joker: boolean; pot: number },
) {
  if (mode !== 'frekans') return okeyQueues[mode](hand, players, winner, finish)
  const changes = leagueChanges(
    players.map((p) => (p === null ? null : p.id)),
    winner,
    mode,
  )
  if (!changes) throw new Error('Invalid seats')
  const members = [...players.entries()].filter((pair): pair is [number, Competitor] => pair[1] !== null)
  const db = await getPostgresPool().connect()
  const month = seasonKey()
  try {
    await db.query('BEGIN')
    const insert = await db.query(
      'INSERT INTO game_league_hands(hand_id) VALUES($1) ON CONFLICT DO NOTHING',
      [hand],
    )
    if (!insert.rowCount) {
      await db.query('ROLLBACK')
      return
    }
    const awards: number[] = [0, 0, 0, 0]
    for (const [seat, player] of members.sort((a, b) => a[1].id.localeCompare(b[1].id))) {
      const keys = [month, mode, player.id]
      const win = seat === winner
      const change = changes[seat]
      await db.query(
        'INSERT INTO game_league_totals(season,mode,user_id,country) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [...keys, player.country],
      )
      const score = await db.query(
        `SELECT points FROM game_league_totals WHERE season=$1 AND mode=$2 AND user_id=$3 FOR UPDATE`,
        keys,
      )
      awards[seat] = Math.max(0, score.rows[0].points + change) - score.rows[0].points
      await db.query(
        `UPDATE game_league_totals SET games=games+1,wins=wins+$4,points=points+$5,
        joker_wins=joker_wins+$6,bowls=bowls+$7,country=COALESCE(country,$8) WHERE season=$1 AND mode=$2 AND user_id=$3`,
        [
          ...keys,
          Number(win),
          awards[seat],
          Number(win && !!finish?.joker),
          0,
          player.country,
        ],
      )
    }
    await db.query('COMMIT')
    return awards
  } catch (e) {
    await db.query('ROLLBACK')
    throw e
  } finally {
    db.release()
  }
}

// A player can complete a missing profile after playing. A non-null
// season country is immutable even if the residence changes later.
export async function completeLeagueCountry(user: Profile) {
  if (user.private || user.guest || !user.country) return false
  const result = await getPostgresPool().query(
    `UPDATE game_league_totals t SET country = u.preferences->>'profileCountryCode'
       FROM users u WHERE t.season=$1 AND t.user_id=$2 AND u.id=t.user_id
         AND t.country IS NULL AND u.is_public_profile AND u.status='active'
         AND u.preferences->>'profileCountryCode' ~ '^[A-Z]{2}$'`,
    [seasonKey(), user.id],
  )
  return !!result.rowCount
}

export async function rankings(month: string) {
  const { rows } = await getPostgresPool().query(
    `SELECT u.id,u.username,u.avatar,t.country,t.mode,t.points,t.wins,t.games,t.joker_wins,t.bowls,
 (SELECT count(*)::int FROM user_follows f WHERE f.following_id=t.user_id) AS followers
 FROM game_league_totals t JOIN users u ON u.id=t.user_id
 WHERE t.season=$1 AND t.games > 0 AND u.status='active' AND u.is_public_profile=true AND coalesce(u.source->>'isActive','true')<>'false'`,
    [month],
  )
  const map = new Map<string, Profile>()
  for (const row of rows) {
    const person = map.get(row.id) ?? {
      id: row.id,
      name: row.username,
      avatar: row.avatar,
      followers: row.followers,
      country: row.country,
      photo: -1,
      stats: {} as Profile['stats'],
    }
    person.stats[row.mode as Mode | 'frekans'] = {
      country: row.country,
      wins: row.wins,
      jokerWins: row.joker_wins,
      bowls: row.bowls,
      games: row.games,
      points: row.points,
    }
    map.set(row.id, person)
  }
  return map
}
export type Profile = {
  premium?: boolean
  id: string
  name: string
  avatar?: string
  country: string | null
  photo: number
  followers: number
  guest?: boolean
  private?: boolean
  stats: Partial<
    Record<
      Mode | 'frekans',
      {
        country: string | null
        points: number
        wins: number
        games: number
        jokerWins: number
        bowls: number
      }
    >
  >
}
export async function relations(id: string) {
  const r = await getPostgresPool().query(
    `SELECT follower_id,following_id FROM user_follows WHERE follower_id=$1 OR following_id=$1`,
    [id],
  )
  return {
    follows: r.rows.filter((r) => r.follower_id === id).map((r) => String(r.following_id)),
    fans: r.rows.filter((r) => r.following_id === id).map((r) => String(r.follower_id)),
  }
}
type Activity = {
  hand: string
  mode: Mode | 'frekans'
  seats: number
  guests: number
  ranked: boolean
  radio: boolean
  status: 'playing' | 'left' | 'finished'
}

async function writeActivity(rows: Activity[]) {
  await getPostgresPool().query(
    `INSERT INTO game_activity(hand_id,mode,guest,status,network,seats,guests,ranked,with_radio)
     SELECT hand,mode,false,status,true,seats,guests,ranked,radio FROM jsonb_to_recordset($1::jsonb)
       AS a(hand uuid,mode text,status text,seats int,guests int,ranked boolean,radio boolean)
     ON CONFLICT(hand_id) DO UPDATE SET last_seen=now(),seats=excluded.seats,
       guests=excluded.guests,status=excluded.status,ranked=excluded.ranked,
       with_radio=game_activity.with_radio OR excluded.with_radio
     WHERE game_activity.network AND game_activity.status='playing'`,
    [JSON.stringify(rows)],
  )
}

export async function trackTable(
  hand: string,
  mode: Mode | 'frekans',
  seats: number,
  guests: number,
  ranked: boolean,
  radio: boolean,
  status: 'playing' | 'left' | 'finished',
) {
  await writeActivity([{ hand, mode, seats, guests, ranked, radio, status }])
}

// Activity is a current-state row per hand. Joining three seats in one tick
// should not queue three additional DB connections behind every game move.
export function tableActivity() {
  const pending = new Map<string, Activity>()
  let running: Promise<void> | undefined
  function record(row: Activity) {
    const prior = pending.get(row.hand)
    if (prior && prior.status !== 'playing') return
    pending.set(row.hand, prior?.radio ? { ...row, radio: true } : row)
    running ??= new Promise<void>((resolve) => setImmediate(resolve)).then(async () => {
      while (pending.size) {
        const batch: Activity[] = []
        for (const [id, event] of pending) {
          batch.push(event)
          pending.delete(id)
          if (batch.length === 64) break
        }
        try {
          await writeActivity(batch)
        } catch {
          console.warn('Game activity write unavailable')
        }
      }
      running = undefined
    })
  }
  return { record, flush: () => running ?? Promise.resolve() }
}
