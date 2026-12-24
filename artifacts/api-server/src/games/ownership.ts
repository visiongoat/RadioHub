import { setTimeout as wait } from 'node:timers/promises'
import { getPostgresCoordinationPool } from '../postgres-runtime'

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
