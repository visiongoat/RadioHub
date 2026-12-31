import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { authReadiness } from '../src/middleware/auth-readiness';

test('probes are shared, isolated from credentials and never replay a sign-in', async t => {
  let probes = 0, forwarded = 0;
  let healthy = false;
  const app = express();
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.closeAllConnections(); server.close(); });
  await new Promise(resolve => server.once('listening', () => resolve(null)));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  app.get('/readyz', (req, res) => {
    assert.equal(req.headers.cookie, undefined);
    assert.equal(req.headers.authorization, undefined);
    probes++;
    res.status(healthy && probes >= 3 ? 200 : 503).json({ ready: healthy && probes >= 3 });
  });
  app.post('/auth', express.json(), authReadiness(base, 500, 35), (req, res) => {
    forwarded++;
    assert.equal(req.body.id, req.headers.cookie);
    res.sendStatus(204);
  });
  const post = (id: string) => fetch(base + '/auth', { method: 'POST', headers: {
    cookie: id, authorization: 'Bearer fixture', 'content-type': 'application/json',
  }, body: JSON.stringify({id}) });
  healthy = true;
  const r = await Promise.all([post('one'), post('two')]);
  assert.deepEqual(r.map(x => x.status), [204, 204]);
  assert.equal(probes, 3);
  assert.equal(forwarded, 2);
  healthy = false;
  const unavailable = await post('three');
  assert.equal(unavailable.status, 503);
  assert.equal(forwarded, 2);
});
