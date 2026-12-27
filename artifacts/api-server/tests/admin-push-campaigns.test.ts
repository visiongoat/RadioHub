import assert from 'node:assert/strict';
import test from 'node:test';
import {
  campaignCopy, cancelPushCampaign, configuredCampaignTargets, listCampaignAudiences, listCampaignTargets,
  listPushCampaigns, normalizePushLocale, parseCampaignDraft, recordCampaignOpen, savePushDraft, schedulePushCampaign, sendNextCampaign,
} from '../src/services/admin-push-campaigns';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';
import { drainPushReceipts } from '../src/services/push-receipts';

const draft = {
  name: 'Test', fallbackLanguage: 'en', stationId: null,
  translations: { en: { title: 'Test', body: 'Test device' }, tr: { title: 'Deneme', body: 'Test cihazı' } },
};
const configs = [
  { id: 'ios-test', userId: 'owner-a', label: 'iOS QA' },
  { id: 'android-test', userId: 'owner-b', label: 'Android QA' },
];

test('requires complete localized copy and selects exact, base or fallback language', () => {
  assert.deepEqual(parseCampaignDraft(draft), draft);
  assert.equal(parseCampaignDraft({ ...draft, fallbackLanguage: 'de' }), null);
  assert.equal(parseCampaignDraft({ ...draft, stationId: 'https://other.invalid/' }), null);
  assert.equal(parseCampaignDraft({ ...draft, translations: { en: { title: '', body: 'text' } } }), null);
  assert.equal(campaignCopy(draft, 'TR-tr').title, 'Deneme');
  assert.equal(campaignCopy(draft, 'de-AT').title, 'Test');
  assert.equal(campaignCopy(draft, 'constructor').title, 'Test');
  assert.equal(normalizePushLocale(' TR_tr '), 'tr-tr');
  assert.equal(normalizePushLocale('Türkiye'), '');
  assert.equal(normalizePushLocale('tr;q=0.1'), '');
});

test('language campaigns target only confirmed locales and count an open once for its owner', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('pushlanguage');
  try {
    for (const owner of ['owner-a', 'owner-b', 'opted-out']) {
      await fixture.insert('users', { id: owner, username: owner, email: owner + '@example.invalid', fullName: owner,
        source: { notificationSettings: { campaignPushEnabled: true, pushEnabled: owner !== 'opted-out' } } });
    }
    const devices = [
      { id: 'regional-tr', userId: 'owner-a', language: 'tr_TR' },
      { id: 'tr-changed', userId: 'owner-a', language: 'tr' },
      { id: 'tr-reassigned', userId: 'owner-a', language: 'tr' },
      { id: 'english', userId: 'owner-b', language: 'en' },
      { id: 'turkey-unknown', userId: 'owner-b', language: '', country: 'TR' },
      { id: 'opted-out-tr', userId: 'opted-out', language: 'tr' },
    ];
    for (const device of devices) {
      await fixture.insert('push_tokens', { ...device, platform: 'ios', tokenType: 'expo', token: `ExpoPushToken[${device.id}]` });
    }
    const { languages, unknown } = await listCampaignAudiences();
    assert.deepEqual(languages, [{ language: 'en', devices: 1 }, { language: 'tr', devices: 3 }]);
    assert.equal(unknown, 1);
    const { id } = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(id, { language: 'fr', expectedCount: 1 }, new Date()), 'missing-translation');
    assert.equal(await schedulePushCampaign(id, { language: 'tr', expectedCount: 2 }, new Date()), 'audience-changed');
    assert.equal(await schedulePushCampaign(id, { language: 'tr', expectedCount: 3 }, new Date()), 'scheduled');
    await fixture.pool.query("UPDATE push_tokens SET language='en' WHERE id='tr-changed'");
    await fixture.pool.query("UPDATE push_tokens SET user_id='owner-b' WHERE id='tr-reassigned'");
    await fixture.pool.query("UPDATE push_tokens SET language='tr' WHERE id='turkey-unknown'");

    await sendNextCampaign(async (_action, payload: any) => {
      assert.equal(payload.length, 1);
      const { to, title, data } = payload[0];
      assert.equal(to, 'ExpoPushToken[regional-tr]');
      assert.equal(title, 'Deneme');
      assert.equal(data.campaignId, id);
      assert.equal(data.type, 'admin_push_campaign');
      assert.equal(await recordCampaignOpen(id, data.deliveryId, 'owner-b'), true);
      assert.equal((await listPushCampaigns())[0].openedCount, 0);
      await Promise.all([recordCampaignOpen(id, data.deliveryId, 'owner-a'), recordCampaignOpen(id, data.deliveryId, 'owner-a')]);
      return { data: [{ status: 'ok', id: 'language-ticket' }] };
    });
    const [result] = await listPushCampaigns();
    assert.equal(result.audienceLanguage, 'tr');
    assert.equal(result.targetCount, 3);
    assert.equal(result.acceptedCount, 1);
    assert.equal(result.failedCount, 2);
    assert.equal(result.openedCount, 1);
  } finally { await fixture.close(); }
});

test('all-language campaigns include eligible older devices, apply platform filters and retain provider receipts', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('pushbroadcast');
  try {
    for (const owner of ['listener', 'opted-out']) {
      await fixture.insert('users', { id: owner, username: owner, email: owner + '@example.invalid', fullName: owner,
        source: { notificationSettings: { campaignPushEnabled: true, pushEnabled: owner !== 'opted-out' } } });
    }
    for (const device of [
      { id: 'legacy-ios', platform: 'ios', language: '', userId: 'listener' },
      { id: 'turkish-android', platform: 'android', language: 'tr', userId: 'listener' },
      { id: 'opted-out-ios', platform: 'ios', language: 'tr', userId: 'opted-out' },
    ]) await fixture.insert('push_tokens', { ...device, token: `ExpoPushToken[${device.id}]`, tokenType: 'expo' });
    assert.deepEqual((await listCampaignAudiences()).platforms, [
      { platform: 'android', language: 'tr', devices: 1 }, { platform: 'ios', language: null, devices: 1 },
    ]);

    const appleDraft = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(appleDraft.id, { platform: 'ios', language: null, expectedCount: 2 }, new Date()), 'audience-changed');
    assert.equal(await schedulePushCampaign(appleDraft.id, { platform: 'ios', language: null, expectedCount: 1 }, new Date()), 'scheduled');
    await sendNextCampaign(async (_action, payload: any) => {
      assert.deepEqual(payload.map((row: any) => [row.to, row.title]), [['ExpoPushToken[legacy-ios]', 'Test']]);
      return { data: [{ status: 'ok', id: 'ios-only-ticket' }] };
    });

    const broadcast = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(broadcast.id, { platform: 'all', language: null, expectedCount: 2 }, new Date()), 'scheduled');
    await sendNextCampaign(async (_action, payload: any) => {
      assert.deepEqual(payload.map((row: any) => [row.to, row.title]).sort(), [
        ['ExpoPushToken[legacy-ios]', 'Test'], ['ExpoPushToken[turkish-android]', 'Deneme'],
      ]);
      return { data: payload.map((row: any) => ({ status: 'ok', id: row.to })) };
    });
    await fixture.pool.query('UPDATE push_receipts SET next_check_at=now()');
    await drainPushReceipts(async (action, payload: any) => {
      assert.equal(action, 'getReceipts');
      return { data: Object.fromEntries(payload.ids.map((id: string) => [id, id.includes('turkish-android')
        ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' }])) };
    });
    const campaign = (await listPushCampaigns()).find(item => item.id === broadcast.id);
    assert.equal(campaign.targetCount, 2);
    assert.equal(campaign.acceptedCount, 2);
    assert.equal(campaign.providerAcceptedCount, 1);
    assert.equal(campaign.providerFailedCount, 1);
    assert.equal(campaign.providerPendingCount, 0);
    assert.equal((await fixture.pool.query("SELECT is_active FROM push_tokens WHERE id='turkish-android'")).rows[0].is_active, false);
  } finally { await fixture.close(); }
});

test('rejects invalid or ambiguous allowlists without creating an audience', () => {
  assert.deepEqual(configuredCampaignTargets('[]'), []);
  assert.deepEqual(configuredCampaignTargets('{"everyone":true}'), []);
  assert.deepEqual(configuredCampaignTargets(JSON.stringify([configs[0], configs[0]])), []);
  assert.deepEqual(configuredCampaignTargets(JSON.stringify(configs)), configs);
});

test('scheduled delivery claims a draft once and rechecks the exact recipients at send time', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const url = new URL(process.env.PG_TEST_DATABASE_URL!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/radiohub_test');
  assert.equal(url.search, '');
  const fixture = await createNativePostgresFixture('pushcampaign');
  const previous = process.env.PUSH_CAMPAIGN_TEST_DEVICES;
  process.env.PUSH_CAMPAIGN_TEST_DEVICES = JSON.stringify(configs);
  try {
    for (const owner of ['owner-a', 'owner-b', 'other-owner']) await fixture.insert('users', { id: owner, username: owner, email: owner + '@example.invalid', fullName: owner, source: { notificationSettings: { campaignPushEnabled: true } } });
    const data = [
      ['ios-test', 'owner-a', 'ios', 'tr'],
      ['android-test', 'owner-b', 'android', 'en'],
      ['not-enrolled', 'owner-a', 'android', 'en'],
    ];
    for (const [id, userId, platform, language] of data) {
      await fixture.insert('push_tokens', { id, userId, platform, language, tokenType: 'expo', token: `ExpoPushToken[${id}]` });
    }
    const targets = await listCampaignTargets();
    assert.deepEqual(targets.map(device => device.id), ['ios-test', 'android-test']);
    assert.ok(!JSON.stringify(targets).includes('ExpoPushToken'));
    const { id } = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(id, ['not-enrolled'], new Date()), 'unavailable-target');
    assert.equal(await schedulePushCampaign(id, ['ios-test', 'android-test'], new Date()), 'scheduled');
    assert.equal(await schedulePushCampaign(id, ['ios-test'], new Date()), 'conflict');
    await fixture.pool.query(`UPDATE push_tokens SET user_id='other-owner' WHERE id='android-test'`);
    const submissions: unknown[] = [];
    const send = async (action: string, payload: any) => {
      assert.equal(action, 'send');
      assert.deepEqual(payload.map((message: any) => [message.to, message.title, message.data.recipientUserId]),
        [['ExpoPushToken[ios-test]', 'Deneme', 'owner-a']]);
      submissions.push(payload);
      return { data: [{ status: 'ok', id: 'campaign-test-ticket' }] };
    };
    await Promise.all([sendNextCampaign(send), sendNextCampaign(send)]);
    assert.equal(submissions.length, 1);
    const [result] = await listPushCampaigns();
    assert.equal(result.state, 'sent');
    assert.equal(result.acceptedCount, 1);
    assert.equal(result.failedCount, 1);

    const later = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(later.id, ['ios-test'], new Date(Date.now() + 60_000)), 'scheduled');
    await sendNextCampaign(send);
    assert.equal(submissions.length, 1);
    assert.equal(await cancelPushCampaign(later.id), true);
    assert.equal(await cancelPushCampaign(later.id), false);
    assert.equal(await schedulePushCampaign(later.id, ['ios-test'], new Date(), true), 'conflict');
    const rehearsal = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(rehearsal.id, ['ios-test'], new Date(Date.now() + 60_000), true), 'scheduled');
    const campaigns = await listPushCampaigns();
    assert.equal(campaigns.find(campaign => campaign.id === rehearsal.id)?.state, 'draft');
    assert.equal(campaigns.find(campaign => campaign.name === 'Test · Test')?.state, 'scheduled');
  } finally {
    if (previous === undefined) delete process.env.PUSH_CAMPAIGN_TEST_DEVICES;
    else process.env.PUSH_CAMPAIGN_TEST_DEVICES = previous;
    await fixture.close();
  }
});

test('iOS version filter uses the native build, never estimates an unknown version and rechecks upgrades', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('pushversions');
  const { iosPushBuild, registerMobilePush } = await import('../src/data/mobile-push-registration');
  try {
    assert.equal(iosPushBuild('ios','MegaRadio/51 CFNetwork/3896.200.61 Darwin/27.2.0'), 51);
    assert.equal(iosPushBuild('android','MegaRadio/51 CFNetwork/3896.200.61 Darwin/27.2.0'), null);
    for (const ua of [undefined, 'MegaRadio/51', 'Other/51 CFNetwork/123', 'MegaRadio/1.0.80 CFNetwork/234']) {
      assert.equal(iosPushBuild('ios', ua), null);
    }
    await fixture.insert('users', { id: 'ios-user', username: 'ios-user', email: 'ios@example.invalid', fullName: 'iOS', source: { notificationSettings: { campaignPushEnabled: true } } });
    const register = (id: string, iosBuild: number | null) => registerMobilePush({
      token: 'ExpoPushToken[' + id + ']', userId: 'ios-user', platform: 'ios', tokenType: 'expo', language: 'tr', iosBuild,
    });
    for (const b of [9,51,52,60,101,null]) await register('ios-' + b, b);
    const { id } = await savePushDraft(draft);
    const selection = { platform: 'ios' as const, language: 'tr', beforeIosBuild: 52, expectedCount: 2 };
    assert.equal(await schedulePushCampaign(id, selection, new Date()), 'scheduled');
    await register('ios-9', 60);
    await register('ios-null', 51);
    await sendNextCampaign(async (_action, payload: any) => {
      assert.deepEqual(payload.map((p: any) => p.to), ['ExpoPushToken[ios-51]']);
      return { data: [{ status: 'ok', id: 'ios-51-ticket' }] };
    });
    const [result] = await listPushCampaigns();
    assert.equal(result.beforeIosBuild, 52);
    assert.equal(result.skippedCount, 1);
    assert.equal(result.remainingIos, null);
    assert.deepEqual(result.delivery.map((d: any) => d.iosBuild), [9,51]);
  } finally { await fixture.close(); }
});

test('one iOS follow-up excludes everyone already targeted, Android and guests without consent', {
  skip: !process.env.PG_TEST_DATABASE_URL,
}, async () => {
  const fixture = await createNativePostgresFixture('pushextend');
  const { extendIosCampaign } = await import('../src/services/admin-push-campaigns');
  const { registerMobilePush } = await import('../src/data/mobile-push-registration');
  const send = async (_action: string, batch: any) => ({
    data: batch.map((m: any) => ({ status: 'ok', id: m.data.deliveryId })),
  });
  try {
    await fixture.insert('users', { id:'already', username:'already', fullName:'Already', email:'a@example.invalid', source: { notificationSettings: { campaignPushEnabled: true } } });
    const member = { userId: 'already', platform: 'ios' as const, tokenType:'expo', token:'ExpoPushToken[first]' };
    await registerMobilePush(member);
    const { id } = await savePushDraft(draft);
    assert.equal(await schedulePushCampaign(id, { platform:'ios', language:null, expectedCount:1 }, new Date()), 'scheduled');
    await sendNextCampaign(send);
    await registerMobilePush({ ...member, token:'ExpoPushToken[second-phone]' });
    const guest = { ...member, userId:null, token:'ExpoPushToken[guest]', installation:'a'.repeat(64), guestOptIn:true };
    await registerMobilePush(guest);
    await registerMobilePush({ ...guest, token:'ExpoPushToken[other]', installation:'b'.repeat(64), platform:'android' });
    await registerMobilePush({ ...guest, token:'ExpoPushToken[off]', installation:'c'.repeat(64), guestOptIn:false });
    assert.equal((await listPushCampaigns())[0].remainingIos, 1);
    assert.equal(await extendIosCampaign(id, 2), false);
    assert.deepEqual((await Promise.all([extendIosCampaign(id,1),extendIosCampaign(id,1)])).sort(), [false,true]);
    await sendNextCampaign(async (action, batch: any) => {
      assert.deepEqual(batch.map((m: any) => [m.to,m.data.type,m.body]), [[guest.token,'admin_push_guest','Test device']]);
      return send(action, batch);
    });
    const results = await listPushCampaigns();
    assert.equal(results.length, 2);
    assert.equal(results.find(row => row.id === id).remainingIos, 0);
    assert.equal(results.find(row => row.continuationOf === id).acceptedCount, 1);
  } finally { await fixture.close(); }
});
