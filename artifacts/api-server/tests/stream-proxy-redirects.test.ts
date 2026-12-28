import { after, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import express from 'express';
import nodeFetch from 'node-fetch';

// Exercise both outbound transports against the same local-only radio fixture.
const app = express();
const server = app.listen(0, '127.0.0.1');
let local: string;
const standard = 'http://radio.test';
const cdn = 'https://fixture.streamabc.net';
const lookalike = 'https://fake-streamabc.net';
const calls: { path: string; ua: string; range?: string }[] = [];
const checks: string[] = [];
mock.module(new URL('../src/utils/safe-fetch.ts', import.meta.url).href, {
  namedExports: {
    validateOutboundUrl: async (target: string) => {
      checks.push(target);
      return [local, standard, cdn, lookalike].includes(new URL(target).origin)
        ? { ok: true, url: new URL(target) } : { ok: false, reason: 'blocked' };
    },
  },
});
mock.module('node-fetch', {
  defaultExport: (target: string, opts: Parameters<typeof nodeFetch>[1]) => {
    const { origin, pathname, search } = new URL(target);
    assert.ok([standard, cdn, lookalike].includes(origin));
    assert.equal(opts?.redirect, 'manual');
    if (origin === cdn) {
      const agent = opts?.agent;
      assert.equal(typeof agent === 'function' && agent(new URL(target)), false);
    } else {
      assert.ok(!opts?.insecureHTTPParser);
    }
    return nodeFetch(local + pathname + search, opts);
  },
});
const { registerStreamProxyRoutes, getActiveStreamCount, getStreamRegistrySize } =
  await import('../src/routes/stream-proxy-routes');

before(async () => {
  if (!server.listening) await once(server, 'listening');
  local = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  registerStreamProxyRoutes(app, {});
  app.get('/fixture/:mode', (req, res) => {
    const ua = req.get('user-agent') ?? '';
    calls.push({ path: req.originalUrl, ua, range: req.get('range') });
    const mode = req.params.mode;
    if (mode === 'lf') {
      // Mirror StreamABC's LF-only status line and headers on a local socket.
      return res.socket!.end('HTTP/1.1 200 OK\nContent-Type: audio/mpeg\nConnection: close\nContent-Length: 7\n\nfixture');
    }
    if (mode === 'start') return res.redirect('/fixture/live?sig=a%2Bb');
    if (mode === 'blocked') return res.redirect('https://untrusted.invalid/stream');
    if (mode === 'loop' || (mode === 'live' && ua.startsWith('VLC/'))) {
      return res.redirect(301, 'icyx://other.invalid/do-not-follow');
    }
    res.type('audio/mpeg').send(Buffer.from('fixture'));
  });
});
after(() => server.close());

async function stream(origin: string, mode: string) {
  calls.length = checks.length = 0;
  const path = Buffer.from(origin + '/fixture/' + mode).toString('base64url');
  const res = await fetch(local + '/api/stream/' + path, { headers: { Range: 'bytes=0-' } });
  const body = await res.text();
  assert.equal(getActiveStreamCount(), 0);
  assert.equal(getStreamRegistrySize(), 0);
  return { status: res.status, body };
}

for (const transport of ['direct', 'shoutcast']) {
  test(transport + ' retries the validated HTTP URL once without VLC on an icyx redirect', async () => {
    const origin = transport === 'direct' ? standard : local;
    assert.deepEqual(await stream(origin, 'start'), { status: 200, body: 'fixture' });
    assert.deepEqual(calls.map(c => c.path), ['/fixture/start', '/fixture/live?sig=a%2Bb', '/fixture/live?sig=a%2Bb']);
    assert.match(calls[1].ua, /^VLC\//);
    assert.equal(calls[2].ua, 'MegaRadio/1.0');
    if (transport === 'direct') assert.equal(calls[2].range, 'bytes=0-');
    assert.equal(checks.filter(c => c === origin + '/fixture/live?sig=a%2Bb').length, 2);
    assert.ok(!checks.some(c => c.startsWith('icyx:')));
  });
  test(transport + ' still rejects repeated icyx and untrusted redirects and resets on the next play', async () => {
    const origin = transport === 'direct' ? standard : local;
    assert.ok((await stream(origin, 'loop')).status >= 400);
    assert.equal(calls.length, 2);
    assert.ok((await stream(origin, 'blocked')).status >= 400);
    assert.equal(calls.length, 1);
    assert.equal(checks.at(-1), 'https://untrusted.invalid/stream');
    assert.equal((await stream(origin, 'ok')).status, 200);
    assert.equal(calls.length, 1);
    assert.match(calls[0].ua, /^VLC\//);
  });
}

test('StreamABC accepts LF-only responses on a fresh socket without affecting other hosts', async () => {
  assert.deepEqual(await stream(cdn, 'lf'), { status: 200, body: 'fixture' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].ua, 'MegaRadio/1.0');
  assert.equal((await stream(lookalike, 'ok')).status, 200);
  assert.match(calls[0].ua, /^VLC\//);
});
