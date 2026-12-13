import assert from 'node:assert/strict';
import test from 'node:test';
import {
  campaignCopy, cancelPushCampaign, configuredCampaignTargets, listCampaignTargets,
  listPushCampaigns, parseCampaignDraft, savePushDraft, schedulePushCampaign, sendNextCampaign,
} from '../src/services/admin-push-campaigns';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';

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
    for (const owner of ['owner-a', 'owner-b', 'other-owner']) await fixture.insert('users', { id: owner, username: owner, email: owner + '@example.invalid', fullName: owner });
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
  } finally {
    if (previous === undefined) delete process.env.PUSH_CAMPAIGN_TEST_DEVICES;
    else process.env.PUSH_CAMPAIGN_TEST_DEVICES = previous;
    await fixture.close();
  }
});
