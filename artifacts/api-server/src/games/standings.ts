import { getPostgresPool } from '../postgres-runtime'
import type { Mode } from './okey'
import { leagueChanges } from './leagueQueue'

export interface Competitor {
  id: string
  country: string | null
}
export const seasonKey = () => new Date().toISOString().slice(0, 7)
export async function settleHand(
  hand: string,
  mode: Mode | 'frekans',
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
          Number(win && mode === 'canak' && !!finish?.pot),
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
