import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import express from 'express';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';
import { createAuthToken } from '../src/data/auth-token-store';
import { pgPushDevices } from '../src/data/postgres-push-store';
import { listCampaignAudiences, listPushCampaigns, savePushDraft, schedulePushCampaign, sendNextCampaign } from '../src/services/admin-push-campaigns';
import { drainPushReceipts } from '../src/services/push-receipts';

const draft = { name: 'Announcements', fallbackLanguage: 'en', stationId: 'metro',
  translations: { en: { title: 'Hello', body: 'Radio' }, tr: { title: 'Merhaba', body: 'Radyo' } } };

test('guest delivery requires consent and rechecks the installation, token, language, account and opt-out', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('guestpush');
  const app = express();
  app.use(express.json());
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const { registerMobilePushRoutes } = await import('../src/routes/mobile-push-routes');
    const { registerAdminPushCampaignRoutes } = await import('../src/routes/admin-push-campaign-routes');
    registerMobilePushRoutes(app, (_req, res) => { res.sendStatus(401); });
    registerAdminPushCampaignRoutes(app, (_req, _res, next) => next());
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const call = async (path: string, data: object, bearer = '', method = 'POST') =>
      (await fetch(`http://127.0.0.1:${address.port}/api/${path}`, { method, body: JSON.stringify(data),
        headers: { 'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
      })).status;
    for (const id of ['listener','other','off']) await fixture.insert('users', {
      id, username: id, email: id + '@example.invalid', fullName: id,
      source: { notificationSettings: { campaignPushEnabled: true, pushEnabled: id !== 'off' } },
    });
    const bearer = await createAuthToken('listener');
    const reg = 'mobile/guest-push', bind = 'user/push-token', release = 'mobile/push-release';
    const guest = { installKey: 'a'.repeat(64), platform: 'android', language: 'tr_TR',
      token: 'ExpoPushToken[guest]', consent: true };
    const rotated = { ...guest, token: 'ExpoPushToken[rotated]' };
    const second = { ...guest, installKey: 'b'.repeat(64), token: 'ExpoPushToken[second]' };
    const member = { platform: 'ios', token: 'ExpoPushToken[legacy]', language: '' };
    assert.equal(await call(reg, { ...guest, consent: false }), 400);
    assert.equal(await call(reg, { ...guest, token: 'bad' }), 400);
    assert.equal(await call(reg, { ...guest, installKey: 'bad' }), 400);
    assert.equal(await call(reg, guest, bearer), 400);
    assert.equal(await call(bind, member, 'expired'), 401);
    assert.equal(await call(bind, { ...member, token: 'ExpoPushToken[anonymous]' }), 200);
    assert.equal(await call(bind, { ...member, token: 'ExpoPushToken[disabled]' }, await createAuthToken('off')), 200);
    assert.equal(await call(bind, member, bearer), 200);

    // Updating the app preserves an older anonymous Expo token. Only a new
    // consent should promote it to a reachable device in the admin audience.
    const eligibleGuests = async () => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/admin/push-campaigns`);
      assert.equal(response.status, 200);
      const { audiences } = await response.json() as { audiences: Awaited<ReturnType<typeof listCampaignAudiences>> };
      return audiences.segments.filter(row => row.kind === 'guests' && row.status === 'eligible');
    };
    assert.equal(await call(bind, { platform: guest.platform, token: guest.token, language: 'tr' }), 200);
    assert.deepEqual(await eligibleGuests(), []);
    assert.equal(await call(reg, guest), 204);
    assert.equal(await call(reg, guest), 204);
    assert.deepEqual(await eligibleGuests(), [
      { iosBuild: null, kind: 'guests', status: 'eligible', language: 'tr', platform: 'android', devices: 1 },
    ]);
    assert.equal(await call(reg, { ...guest, installKey: second.installKey }), 409);
    assert.equal(await call(reg, { ...guest, token: member.token }), 409);
    assert.deepEqual(await Promise.all([call(reg, rotated), call(reg, rotated)]), [204,204]);
    const audience = await listCampaignAudiences();
    assert.deepEqual(audience.platforms, [
      { platform: 'android', language: 'tr', devices: 1 }, { platform: 'ios', language: null, devices: 1 },
    ]);
    assert.deepEqual(audience.segments.map(row => row.status).sort(), ['disabled','eligible','eligible','inactive','unconfirmed']);
    assert.deepEqual((await Array.fromAsync(pgPushDevices())).map(d => d.token), [member.token]);

    const { id } = await savePushDraft(draft);
    const schedule = (kind: string) => call('admin/push-campaigns/' + id + '/schedule', {
      audience: { language: null, kind, expectedCount: 2, platform: 'all' }, scheduledAt: new Date().toISOString(),
    });
    assert.equal(await schedule('any'), 400);
    assert.equal(await schedule('members'), 409);
    assert.equal(await schedule('all'), 200);
    let deliveries: any[] = [];
    await sendNextCampaign(async (_method, batch: any) => {
      deliveries = batch;
      return { data: batch.map((m: any) => ({ status: 'ok', id: m.data.deliveryId })) };
    });
    assert.equal(deliveries.length, 2);
    const message = deliveries.find(d => d.to === rotated.token);
    assert.equal(message.title, 'Merhaba');
    assert.equal(message.data.stationId, 'metro');
    assert.equal(message.data.type, 'admin_push_guest');
    assert.equal('recipientUserId' in message.data, false);
    assert.equal(JSON.stringify(message).includes(guest.installKey), false);
    assert.equal(deliveries.find(d => d.to === member.token).title, 'Hello');
    const open = (installKey: string) => call('mobile/guest-push-open', { ...message.data, installKey });
    await open(second.installKey);
    assert.equal((await listPushCampaigns())[0].openedCount, 0);
    await Promise.all([open(guest.installKey), open(guest.installKey)]);
    await fixture.pool.query("UPDATE push_receipts SET next_check_at=now()");
    await drainPushReceipts(async () => ({ data: { [message.data.deliveryId]: { status: 'ok' } } }));
    const history = (await listPushCampaigns())[0];
    assert.equal(history.openedCount, 1);
    assert.deepEqual(history.delivery.find((d: any) => d.kind === 'guests'), {
      platform: 'android', iosBuild: null, kind: 'guests', language: 'tr', targeted: 1, opened: 1, accepted: 1, errors: 0,
    });
    assert.equal(await call(reg, second), 204);
    const planned = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(planned.id, { kind:'guests', language:'tr', platform:'android', expectedCount:2 }, new Date()), 'scheduled');
    assert.equal(await call(release, { installKey: second.installKey }), 204);
    assert.equal(await call(bind, rotated, bearer), 200);
    assert.equal(await call(reg, rotated), 409);
    assert.equal(await call(reg, guest), 409);
    assert.equal(await call(release, { installKey: guest.installKey }), 204);
    assert.equal(await call(bind, {token: rotated.token}, '', 'DELETE'), 404);
    await sendNextCampaign(async () => assert.fail('Changed owner or revoked consent must prevent delivery'));
    assert.equal((await listCampaignAudiences()).segments.filter(r => r.status === 'eligible' && r.kind === 'guests').length, 0);
    assert.equal((await Array.fromAsync(pgPushDevices({ userId: 'listener' }))).length, 2);
    assert.equal(await call(bind, rotated, await createAuthToken('other')), 200);
    assert.equal(await call(bind, { token: rotated.token, logout: true }, bearer, 'DELETE'), 404);
    assert.equal((await Array.fromAsync(pgPushDevices({ userId:'other' }))).length, 1);
    await call(release, { installKey: guest.installKey, owner: 'other' });
    assert.equal((await Array.fromAsync(pgPushDevices({ userId:'other' }))).length, 0);
    assert.equal(await call(reg, rotated), 204);
    for (const reason of ['permission', 'guest-off']) {
      assert.equal(await call(release, { installKey: guest.installKey, reason }), 204);
      assert.ok((await listCampaignAudiences()).segments.some(r => r.status === reason && r.kind === 'guests'));
      assert.equal(await call(reg, rotated), 204);
    }
  } finally {
    server.close();
    await fixture.close();
  }
});

test('mixed campaigns paginate by device and recheck consent between batches', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('pushbatches');
  try {
    await fixture.insert('users', { id: 'owner', username: 'owner', email: 'owner@example.invalid', fullName:'Owner', source: { notificationSettings: { campaignPushEnabled: true } } });
    await fixture.pool.query(`INSERT INTO push_tokens
      (id, token, platform, token_type, user_id, installation_hash, guest_opt_in_at, language)
      SELECT n::text,'ExpoPushToken[t'||n||']',CASE WHEN n%2=0 THEN 'ios' ELSE 'android' END,
      'expo', CASE WHEN n%3=0 THEN 'owner' END, 'install-'||n,CASE WHEN n%3<>0 THEN now() END,
      CASE WHEN n%5=0 THEN 'tr' ELSE '' END FROM generate_series(1,205) n`);
    const { id } = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(id, { language:null, kind:'all', expectedCount:205 }, new Date()), 'scheduled');
    const batches: number[] = [];
    const unique = new Set<string>();
    let removed: string | undefined;
    await sendNextCampaign(async (_method, batch: any) => {
      batches.push(batch.length);
      for (const message of batch) {
        assert.ok(!unique.has(message.to));
        unique.add(message.to);
      }
      if (!removed) {
        const { rows } = await fixture.pool.query(`UPDATE push_tokens SET guest_opt_in_at=NULL WHERE id=(
          SELECT push_token_id FROM admin_push_campaign_recipients WHERE campaign_id=$1 AND user_id IS NULL
          ORDER BY id DESC LIMIT 1) RETURNING token`, [id]);
        removed = rows[0].token;
      }
      return {data:batch.map((m:any)=>({status:'ok',id:m.data.deliveryId}))};
    });
    assert.ok(removed && !unique.has(removed));
    assert.deepEqual(batches, [100,100,4]);
    assert.equal(unique.size,204);
    assert.equal((await listPushCampaigns())[0].skippedCount,1);
    await sendNextCampaign(async () => assert.fail('Repeated worker execution must not duplicate sends'));
  } finally { await fixture.close(); }
});

test('member announcements need a separate choice, recheck both switches and keep chat devices registered', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('memberconsent');
  const app = express();
  app.use(express.json());
  const { registerMobilePushRoutes } = await import('../src/routes/mobile-push-routes');
  const { requireAuth } = await import('../src/middleware/auth');
  registerMobilePushRoutes(app, requireAuth);
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    for (const id of ['listener', 'other']) await fixture.insert('users', {
      id, username: id, email: id + '@example.invalid', fullName: id,
      source: { notificationSettings: { pushEnabled: true, followers: false } },
    });
    for (const platform of ['ios', 'android']) await fixture.insert('push_tokens', {
      id: platform, userId: 'listener', tokenType: 'expo', token: 'ExpoPushToken[' + platform + ']', platform,
    });
    const bearer = await createAuthToken('listener');
    const call = (choice?: object, token = bearer) => fetch('http://127.0.0.1:' + address.port + '/api/user/campaign-push', {
      method: choice ? 'PATCH' : 'GET', body: JSON.stringify(choice),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    });
    const count = async () => (await listCampaignAudiences()).platforms.reduce((n, p) => n + p.devices, 0);
    assert.equal((await call(undefined,'invalid')).status, 401);
    assert.deepEqual(await (await call()).json(), { enabled: null, pushEnabled: true });
    assert.equal(await count(), 0);
    for (const invalid of [{enabled: true}, {enabled:'yes', previous:null}, {enabled:true, previous:null, userId:'other'}])
      assert.equal((await call(invalid)).status, 400);
    assert.equal((await call({enabled:false, previous:null})).status, 200);
    assert.equal((await call({enabled:true, previous:null})).status, 409);
    assert.equal(await count(), 0);
    assert.deepEqual(await (await call({enabled:true, previous:false})).json(), { enabled:true, pushEnabled:true });
    assert.equal(await count(), 2);
    assert.deepEqual(await (await call(undefined, await createAuthToken('other'))).json(), { enabled:null, pushEnabled:true });
    const { id } = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(id, {kind:'all',language:null,expectedCount:2}, new Date()), 'scheduled');
    assert.equal((await call({enabled:false,previous:true})).status, 200);
    await sendNextCampaign(async () => { throw Error('Must not send after opt-out'); });
    assert.equal((await listPushCampaigns())[0].skippedCount, 2);
    assert.equal((await Array.fromAsync(pgPushDevices({userId:'listener'}))).length, 2);
    const { rows:[row] } = await fixture.pool.query("SELECT source->'notificationSettings' AS settings FROM users WHERE id='listener'");
    assert.equal(row.settings.followers, false);
    assert.equal(row.settings.campaignPushConsentVersion, 1);
    assert.ok(Date.parse(row.settings.campaignPushChangedAt));
    await fixture.pool.query("UPDATE users SET source=jsonb_set(source,'{notificationSettings,pushEnabled}','false') WHERE id='listener'");
    assert.equal((await call({enabled:true,previous:false})).status, 409);
    assert.equal(await count(), 0);
  } finally { server.close(); await fixture.close(); }
});
