import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { beforeEach, mock, test, type TestContext } from 'node:test';
import express from 'express';

const totals = { native: 5, clipboard: 3, todayNative: 1, todayClipboard: 2, startedAt: '2026-03-11T12:15:00.000Z' };
const write = mock.fn(async (id: string, _event: unknown) => id !== 'missing');
const read = mock.fn(async () => totals);
mock.module('../src/data/postgres-station-shares', { namedExports: {
  pgRecordStationShare: write, pgStationShareTotals: read,
} });
const { registerStationShareRoutes } = await import('../src/routes/station-share-routes');
beforeEach(() => { write.mock.resetCalls(); read.mock.resetCalls(); });

async function fixture(t: TestContext) {
  const app = express();
  app.use(express.json());
  registerStationShareRoutes(app, (req, res, next) => {
    if (req.get('authorization') === 'Bearer admin') next();
    else res.sendStatus(403);
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); }));
  await once(server, 'listening');
  const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  return {
    post: (event: unknown, id = 'radio', headers = {}) => fetch(`${api}/stations/${id}/share`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(event),
    }),
    admin: (token = '') => fetch(api + '/admin/station-shares', { headers: { Authorization: 'Bearer ' + token } }),
  };
}

const native = { eventId: randomUUID(), method: 'native', platform: 'web' };
test('guests and members report separate completed actions without identity or headers reaching storage', async t => {
  const { post } = await fixture(t);
  const copy = { ...native, eventId: randomUUID(), method: 'clipboard' };
  const guest = await post(native);
  assert.equal(guest.status, 200);
  assert.deepEqual(await guest.json(), { success: true });
  assert.equal((await post(copy, 'radio', { authorization: 'Bearer member' })).status, 200);
  assert.deepEqual(write.mock.calls.map(call => call.arguments), [['radio', native], ['radio', copy]]);
  assert.equal((await post(native, 'missing')).status, 404);
});

test('rejects invalid IDs, spoofed fields, unsupported events and non-JSON requests before storage', async t => {
  const { post } = await fixture(t);
  for (const body of [
    {}, [native], { ...native, eventId: 'invalid' }, { ...native, eventId: [native.eventId] },
    { ...native, method: 'open' }, { ...native, method: 'cancel' }, { ...native, platform: 'ios' },
    { ...native, userId: 'member' }, { ...native, recordedAt: '2020-01-01' },
  ]) assert.equal((await post(body)).status, 400);
  assert.equal((await post(native, 'bad%2Fid')).status, 400);
  assert.equal((await post(native, 'radio', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post({ ...native, padding: 'x'.repeat(1024) })).status, 413);
  assert.equal(write.mock.callCount(), 0);
});

test('rate limit applies across station IDs even with new event IDs', async t => {
  const { post } = await fixture(t);
  for (let n = 0; n < 30; n++) assert.equal((await post({ ...native, eventId: randomUUID() }, 'radio-' + n)).status, 200);
  assert.equal((await post(native)).status, 429);
  assert.equal(write.mock.callCount(), 30);
});

test('only admins may read the private dashboard totals', async t => {
  const { admin } = await fixture(t);
  assert.equal((await admin()).status, 403);
  assert.equal((await admin('member')).status, 403);
  assert.equal(read.mock.callCount(), 0);
  const result = await admin('admin');
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await result.json(), totals);
});

test('database failures report unavailability without exposing errors or fabricating totals', async t => {
  const { admin, post } = await fixture(t);
  const fail = async () => { throw new Error('private database details'); };
  write.mock.mockImplementationOnce(fail);
  read.mock.mockImplementationOnce(fail);
  for (const response of [await post(native), await admin('admin')]) {
    assert.equal(response.status, 503);
    assert.doesNotMatch(await response.text(), /private database details|todayNative/);
  }
});
