import type pg from 'pg';
import { getPostgresCoordinationPool } from '../postgres-runtime';
import { logger } from '../utils/logger';

// Each web worker keeps HTML and page-data in memory. PostgreSQL delivers
// notifications only after the admin transaction commits. No polling, text
// or other editorial data is sent over this channel.
export function listenForPagePublications(
  invalidate: () => void,
  pool: Pick<pg.Pool, 'connect'> = getPostgresCoordinationPool(),
) {
  let stopped = false;
  let retry: NodeJS.Timeout | undefined;
  let client: pg.PoolClient | undefined;

  function disconnect() {
    const current = client;
    client = undefined;
    // Never return a LISTEN session to unrelated tasks.
    current?.release(true);
  }

  function reconnect() {
    if (stopped || retry) return;
    logger.warn('SEO publication listener unavailable. Retrying in 5s.');
    retry = setTimeout(() => {
      retry = undefined;
      void connect();
    }, 5000);
    retry.unref();
  }

  async function connect() {
    let pending: pg.PoolClient | undefined;
    try {
      const session = (pending = await pool.connect());
      if (stopped) return session.release(true);
      client = session;
      const lost = () => {
        if (client !== session) return;
        disconnect();
        reconnect();
      };
      session.on('error', lost);
      session.on('end', lost);
      const { rows } = await session.query('SELECT current_schema() AS name');
      if (client !== session) return;
      session.on('notification', ({ channel, payload }) => {
        if (client === session && channel === 'megaradio_page_published' && payload === rows[0].name)
          invalidate();
      });
      await session.query('LISTEN megaradio_page_published');
      // Close the gap if any publications happened during a disconnect.
      if (client === session) invalidate();
    } catch {
      if (pending && client !== pending) return;
      disconnect();
      reconnect();
    }
  }

  const ready = connect();
  return {
    ready,
    stop() {
      stopped = true;
      if (retry) clearTimeout(retry);
      disconnect();
    },
  };
}
