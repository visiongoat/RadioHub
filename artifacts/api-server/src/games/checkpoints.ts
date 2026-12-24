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
  readySeats?: number[]
  rematchUntil?: number
  awards?: number[]
  history?: import('./tableResults').TableHistory
  unscored?: boolean
  quickLeague?: boolean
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
  // At most one ready operation per room (enforced by pending below).
  // Share one commit across independent rooms that update in the same event
  // loop iteration. Never delay the response until a batch fills.
  type Write = { id: string; body: string; done: () => void; fail: (err: unknown) => void }
  let writes: Write[] = []
  async function commit(batch: Write[]) {
    try {
      const params: string[] = []
      const values = batch.map(({ id, body }) => {
        params.push(id, body)
        return `($${params.length - 1},$${params.length},now()+interval '55 seconds')`
      })
      await getPostgresPool().query(
        `insert into game_checkpoints(room,payload,expires_at) values ${values.join(',')}
         on conflict(room) do update set payload=excluded.payload,expires_at=excluded.expires_at`,
        params,
      )
      for (const row of batch) row.done()
    } catch (error) {
      // A malformed snapshot must never prevent recovery at another table.
      // Retry only data/constraint errors, never amplify a database outage.
      const code = error instanceof Error && 'code' in error ? String(error.code) : ''
      if (batch.length > 1 && (code.startsWith('22') || code.startsWith('23'))) {
        for (const row of batch) void commit([row])
      } else for (const row of batch) row.fail(error)
    }
  }
  function enqueue(id: string, body: string) {
    return new Promise<void>((done, fail) => {
      if (!writes.length)
        setImmediate(() => {
          const ready = writes
          writes = []
          for (let i = 0; i < ready.length; i += 32) void commit(ready.slice(i, i + 32))
        })
      writes.push({ id, body, done, fail })
    })
  }
  // The checkpoint contains the entire state. Coalesce only writes which
  // have not started yet; all their callers still wait for the newest commit.
  const queued = new Map<string, { body: string | null }>()
  function save(id: string, data?: Snapshot) {
    const body = data ? JSON.stringify(data) : null
    const slot = queued.get(id)
    if (slot) {
      slot.body = body
      return pending.get(id)!
    }
    const job = { body }
    queued.set(id, job)
    const next = (pending.get(id) ?? Promise.resolve())
      .then(async () => {
        queued.delete(id)
        if (!job.body) await getPostgresPool().query('delete from game_checkpoints where room=$1', [id])
        else await enqueue(id, job.body)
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
