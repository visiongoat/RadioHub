import { createHash } from 'node:crypto'
import { getPostgresPool } from '../postgres-runtime'
import type { Game } from './okey'

export const seatKey = (secret: string) => createHash('sha256').update(secret).digest('hex')
export type Snapshot = {
  id: string
  hand: string
  game: Game | import('./frekans').CardHand
  rev: number
  host: number
  public: boolean
  ranked: boolean
  until: number | null
  clock?: string
  offers?: import('./friendInvites').Offer[]
  lateOffers?: import('./friendInvites').Offer[]
  botsAfter?: number
  active: boolean
  changedSeats?: boolean
  acted: string[]
  station: { id: string; name: string } | null
  seats: ({
    id: string
    key: string
    account: string
    private?: boolean
    guest?: boolean
    country: string | null
    until?: number
    blocks: string[]
  } | null)[]
}

// Same-origin game worker. Serializing operations per room prevents a late
// heartbeat from resurrecting an exited room or overwriting a newer turn.
export function checkpoints() {
  const pending = new Map<string, Promise<void>>()
  function save(id: string, data?: Snapshot) {
    const db = getPostgresPool()
    const body = data ? JSON.stringify(data) : null
    const next = (pending.get(id) ?? Promise.resolve())
      .then(async () => {
        if (!body) await db.query('delete from game_checkpoints where room=$1', [id])
        else
          await db.query(
            `insert into game_checkpoints(room,payload,expires_at)
      values ($1,$2,now()+interval '55 seconds') on conflict(room) do update
      set payload=excluded.payload,expires_at=excluded.expires_at`,
            [id, body],
          )
      })
      .catch(() => {
        console.warn('Game checkpoint write unavailable')
      })
      .finally(() => {
        if (pending.get(id) === next) pending.delete(id)
      })
    pending.set(id, next)
    return next
  }
  async function restore() {
    const db = getPostgresPool()
    await db.query('delete from game_checkpoints where expires_at<=now()')
    return (
      await db.query<{ payload: Snapshot; expires_at: Date }>(
        'select payload,expires_at from game_checkpoints where expires_at>now()',
      )
    ).rows
  }
  return { save, restore, flush: () => Promise.all([...pending.values()]) }
}
