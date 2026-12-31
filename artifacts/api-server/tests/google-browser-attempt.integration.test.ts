import { test } from 'node:test';
import assert from 'node:assert/strict';
import session from 'express-session';
import express from 'express';
import pg from 'pg';
import { randomBytes } from 'node:crypto';
import { PostgresSessionStore } from '../src/data/postgres-session-store';
import { beginBrowserOAuth, consumeBrowserOAuth } from '../src/auth/browser-oauth';

const connectionString = process.env.PG_TEST_DATABASE_URL;
test('browser proofs survive new sessions, isolate tabs and expire atomically', { skip: !connectionString }, async () => {
  const target = new URL(connectionString!);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname));
  assert.equal(target.pathname, '/radiohub_test');
  assert.ok(!target.search && !target.hash);
  const pool = new pg.Pool({ connectionString, max: 1 });
  await pool.query('CREATE TEMP TABLE user_sessions (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamptz NOT NULL)');
  const app = express();
  app.use(session({ secret: randomBytes(32).toString('hex'), store: new PostgresSessionStore(pool),
    saveUninitialized: false, resave: false }));
  app.get('/start', async (req, res) => res.json(await beginBrowserOAuth(req, 'google', 'tr')));
  app.get('/finish', async (req, res) => {
    const attempt = await consumeBrowserOAuth(req, 'google', req.query.state);
    res.sendStatus(attempt ? 200 : 403);
  });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', () => resolve(null)));
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const base = 'http://127.0.0.1:' + addr.port;
    const start = async () => {
      const result = await fetch(base + '/start');
      const cookie = result.headers.get('set-cookie')!;
      assert.match(cookie, /Max-Age=600.*HttpOnly.*SameSite=Lax/);
      return { cookie: cookie.split(';')[0], state: (await result.json()).state };
    };
    const finish = async (state: string, cookie = '') =>
      (await fetch(base + '/finish?state=' + state, { headers: { cookie } })).status;
    const a = await start(), b = await start();
    assert.equal(await finish(a.state), 403);
    assert.equal(await finish(a.state, b.cookie), 403);
    const both = a.cookie + '; ' + b.cookie;
    assert.deepEqual((await Promise.all([finish(a.state, both), finish(a.state, both)])).sort(), [200, 403]);
    assert.equal(await finish(b.state, both), 200);
    const c = await start();
    await pool.query("UPDATE pg_temp.user_sessions SET expire = now() - interval '1 minute'");
    assert.equal(await finish(c.state, c.cookie), 403);
  } finally {
    server.close();
    await pool.end();
  }
});
