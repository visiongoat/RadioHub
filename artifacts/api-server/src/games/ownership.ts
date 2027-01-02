import { setTimeout as wait } from 'node:timers/promises'
import type pg from 'pg'
import { getPostgresCoordinationPool, getPostgresPool } from '../postgres-runtime'

// HTTP can overlap during a rolling release. The websocket game loop cannot:
// the successor must read the predecessor's final, flushed room snapshots.
export async function acquireGameWriter(onLoss: () => void, waitMs = 5500) {
  const client = await getPostgresCoordinationPool().connect()
  let lost = false
  let acquired = false
  const onError = () => {
    lost = true
    if (acquired) onLoss()
  }
  client.on('error', onError)
  function release() {
    acquired = false
    client.off('error', onError)
    // Destroy the physical session. Never put a session-level lock back in a pool.
    client.release(true)
  }
  try {
    const until = Date.now() + waitMs
    do {
      const result = await client.query<{ held: boolean }>(
        "select pg_try_advisory_lock(hashtext(current_database()), hashtext('megaradio:game-writer')) as held",
      )
      if (!lost && result.rows[0].held) {
        acquired = true
        return release
      }
      if (lost || Date.now() >= until) break
      await wait(120)
    } while (!lost)
    throw Error('Game handover in progress')
  } catch (error) {
    release()
    throw error
  }
}

// Deployment readiness only. A lobby connection can hold the writer lock with
// no rooms. Conversely, a crashed writer can leave resumable rooms behind.
// Wait only for live rooms AND their writer, without taking the lock ourselves.
export async function previousGameWriterBusy(db: pg.Pool | pg.PoolClient = getPostgresPool()) {
  const { rows } = await db.query<{ busy: boolean }>(`
    SELECT EXISTS (SELECT 1 FROM game_checkpoints WHERE expires_at > now())
       AND EXISTS (
         SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
           AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
           AND classid = hashtext(current_database())::oid
           AND objid = hashtext('megaradio:game-writer')::oid AND objsubid = 2
       ) AS busy
  `)
  return rows[0].busy
}
