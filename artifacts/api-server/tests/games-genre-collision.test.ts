import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

// Production has a radio genre named "games". Exercise the warm catalog path.
mock.module('../src/seo/slug-existence', { namedExports: {
  isSlugExistenceReady: () => true,
  hasCountrySlug: () => false,
  hasGenreSlug: () => true,
} });
const { bareSlugRedirectMiddleware } = await import('../src/middleware/bare-slug-redirect');

test('a genre collision never redirects game lobby URLs', async t => {
  const app = express();
  app.use(bareSlugRedirectMiddleware);
  app.use((_req, res) => res.status(200).send('lobby'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const get = (path: string) => fetch('http://127.0.0.1:' + (server.address() as AddressInfo).port + path, { redirect: 'manual' });
  for (const path of ['/en/games', '/ja/games', '/tr/oyunlar', '/de/spiele?table=123', '/fr/jeux/', '/en/genres/games']) {
    assert.equal((await get(path)).status, 200, path);
  }
  for (const root of ['/games', '/games/']) {
    const direct = await get(root + '?from=radio');
    assert.equal(direct.status, 301);
    assert.equal(direct.headers.get('location'), '/en/games?from=radio');
  }
  assert.equal((await get('/games/clack1.wav')).status, 200);
  const genre = await get('/en/pop?from=radio');
  assert.equal(genre.status, 301);
  assert.equal(genre.headers.get('location'), '/en/genres/pop?from=radio');
});
