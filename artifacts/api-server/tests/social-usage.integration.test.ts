import { after, before, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { createNativePostgresFixture } from './helpers/native-postgres-fixture';

const url = process.env.PG_TEST_DATABASE_URL;
const id = (n: number) => n.toString(16).padStart(24, '0');
const actor = id(1), peer = id(2), other = id(3);
const mockPush = { sendToUserAllChannels: async () => false, sendFollowNotification: async () => false };
mock.module('../src/services/pushNotificationService', { namedExports: { PushNotificationService: mockPush } });
mock.module('../src/services/chat-photo-processing', { namedExports: { optimizeChatPhoto: async () => { throw Error('unused'); } } });
mock.module('../src/cache', { defaultExport: { clearByPattern: async () => {} }, namedExports: { CacheManager: { clearByPattern: async () => {} } } });
const events: { user: string; event: any }[] = [];
mock.module('../src/services/chat-service', { namedExports: { chatService: {
  isViewingConversation: () => false, isOnline: () => false,
  notifyUnreadMessagesChanged() {}, broadcastToUsers() {},
  sendToUser(user: string, event: any) { events.push({ user, event }); },
} } });
let fixture: Awaited<ReturnType<typeof createNativePostgresFixture>>;
let server: Server, base: string;
let store: typeof import('../src/data/postgres-engagement-store');
let messages: typeof import('../src/data/postgres-message-store');
let social: typeof import('../src/services/social-usage');
const request = async (user: string, path: string, body?: any) => {
  const r = await fetch(base + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-fixture-user': user, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() as any, cache: r.headers.get('cache-control') };
};
const send = (user: string, recipient: string) => request(user, 'messages/send', { toUserId: recipient, content: 'hello' });
const state = (user: string, recipient: string, action?: string) =>
  request(user, 'social/request/' + recipient, action && { action });
const create = () => request(actor, 'messages/groups', { name: 'Group', memberIds: [peer] });
const usage = (user = actor) => social.getSocialUsage(user);

describe('social entitlements, consent and atomic writes on local PostgreSQL', { skip: !url }, () => {
  before(async () => {
    assert.ok(['localhost','127.0.0.1','[::1]'].includes(new URL(url!).hostname));
    fixture = await createNativePostgresFixture('social_usage');
    await fixture.pool.query(`
      INSERT INTO users(id,username,full_name,email,is_public_profile)
      SELECT lpad(to_hex(n),24,'0'),'user_'||n,'User '||n,n||'@example.invalid',true FROM generate_series(1,160) n`);
    store = await import('../src/data/postgres-engagement-store');
    messages = await import('../src/data/postgres-message-store');
    social = await import('../src/services/social-usage');
    const { registerMessagesRoutes } = await import('../src/routes/messages-routes');
    const app = express(); app.use(express.json());
    const auth = (req: any, _res: any, next: Function) => {
      req.session = { user: { userId: req.headers['x-fixture-user'] } }; next();
    };
    registerMessagesRoutes(app, { on() {} } as any, { requireAuth: auth });
    const { userEngagementRouter: engagement } = await import('../src/routes/user-engagement');
    app.use('/api/engagement', auth, engagement);
    server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  });
  beforeEach(async () => {
    await fixture.pool.query('TRUNCATE user_follows,subscriptions,social_daily_usage,direct_chat_requests,direct_messages,direct_chat_blocks,chat_groups,user_notifications CASCADE');
    events.length = 0;
  });
  after(async () => {
    if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
    await fixture?.close(); mock.restoreAll();
  });
  it('resolves subscription access from authenticated account and UTC clock only', async () => {
    assert.equal((await state('', peer)).status, 401);
    assert.deepEqual((await usage()).remaining, social.socialLimits.free);
    assert.match((await usage()).resetsAt, /T00:00:00.000Z$/);
    await fixture.pool.query("INSERT INTO subscriptions(user_id,plan,is_active,expires_at) VALUES($1,'remove_ads',true,now()+interval '1 day')", [actor]);
    assert.equal((await usage()).premium, false);
    await fixture.pool.query("UPDATE subscriptions SET plan='premium_quarterly'");
    assert.deepEqual((await usage()).remaining, social.socialLimits.premium);
    assert.equal((await usage(peer)).premium, false);
    await fixture.pool.query("UPDATE subscriptions SET expires_at=now()-interval '1 second'");
    assert.equal((await usage()).premium, false);
  });
  it('serializes last daily follow, counts existing edges, exempts a follow-back only from the daily limit', async () => {
    const attempts = await Promise.allSettled(Array.from({ length: 11 }, (_, i) => store.pgSetFollow(actor, id(i+2), true)));
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 10);
    const failure = attempts.find(r => r.status === 'rejected') as PromiseRejectedResult;
    assert.equal(failure.reason.feature, 'follow');
    const denied = await request(actor, 'engagement/follow/' + id(44), {});
    assert.equal(denied.status, 403);
    assert.equal(denied.body.feature, 'follow');
    assert.equal(denied.body.usage.remaining.follow, 0);
    await store.pgSetFollow(id(44), actor, true);
    assert.equal((await store.pgSetFollow(actor, id(44), true)).usage.remaining.following, 139);
    await store.pgSetFollow(actor, id(44), false);
    assert.equal((await usage()).remaining.follow, 0);
    await fixture.pool.query(`INSERT INTO user_follows(follower_id,following_id)
      SELECT $1,id FROM users WHERE id<>$1 AND id<>$2
      AND id NOT IN(SELECT following_id FROM user_follows WHERE follower_id=$1) LIMIT 140`, [actor,id(44)]);
    await assert.rejects(store.pgSetFollow(actor,id(44),true), { feature: 'following' });
    await fixture.pool.query("UPDATE social_daily_usage SET day=day-1 WHERE user_id=$1", [actor]);
    assert.equal((await usage()).remaining.follow, 10);
    assert.equal((await usage()).remaining.following, 0);
    await store.pgSetFollow(actor, id(60), false);
    assert.equal((await store.pgSetFollow(actor,id(44),true)).usage.remaining.follow, 10);
  });
  it('permits a single request, recipient-only acceptance, and no leakage of usage to another user', async () => {
    await store.pgSetFollow(actor, peer, true);
    const sent = await Promise.all([send(actor, peer),send(actor, peer)]);
    const ok = sent.find(r => r.status === 200)!, pending = sent.find(r => r.status === 403)!;
    assert.equal(ok.body.requestState, 'outgoing');
    assert.equal(pending.body.code, 'REQUEST_PENDING');
    assert.ok(events.some(e => e.user === peer && e.event.type === 'chat:message' && !e.event.message.usage));
    assert.equal((await state(peer, actor)).body.state, 'incoming');
    assert.equal((await request(actor, 'messages/conversations')).body.conversations[0].requestState, 'outgoing');
    assert.equal((await request(peer, 'messages/conversation/'+actor)).body.requestState, 'incoming');
    assert.equal((await state(actor, peer, 'accept')).status, 403);
    assert.equal((await state(other, actor, 'accept')).status, 403);
    assert.equal((await state(peer, actor, 'accept')).body.state, 'accepted');
    assert.equal(events.filter(e => e.event.type === 'chat:permissions').length, 2);
    assert.equal((await send(actor, peer)).status, 200);
    assert.equal((await send(peer, actor)).status, 200);
  });
  it('preserves legacy two-way history and rolls back consent on failed inserts', async () => {
    await fixture.pool.query(`INSERT INTO direct_messages(id,from_user_id,to_user_id,content)
      VALUES('x',$1,$2,'test'),('y',$2,$1,'reply'),('z',$1,$3,'unanswered')`, [actor,peer,other]);
    assert.equal((await state(actor,peer)).body.state,'accepted');
    assert.equal((await state(actor,other)).body.state,'outgoing');
    const reply = await send(other,actor);
    assert.equal(reply.body.requestState,'accepted');
    await store.pgSetFollow(actor, id(4), true);
    await assert.rejects(messages.pgCreateMessage({ id:'x',fromUserId:actor,toUserId:id(4),content:'rollback',messageType:'text' }), { code:'23505' });
    assert.equal((await state(actor,id(4))).body.state,'none');
    assert.equal((await send(actor,peer)).status,200);
  });
  it('protects blocked and declined recipients and preserves consent across a Premium upgrade', async () => {
    await store.pgSetFollow(actor,peer,true);
    await send(actor,peer);
    await fixture.pool.query("INSERT INTO subscriptions(user_id,plan,is_active) VALUES($1,'premium_lifetime',true)", [actor]);
    assert.equal((await send(actor,peer)).body.code,'REQUEST_PENDING');
    assert.equal((await state(peer,actor,'decline')).body.state,'declined');
    assert.equal((await send(actor,peer)).body.code,'REQUEST_DECLINED');
    await fixture.pool.query('INSERT INTO direct_chat_blocks(user_id,blocked_user_id) VALUES($1,$2)',[peer,actor]);
    assert.equal((await state(actor,peer)).status,403);
    assert.equal((await send(actor,peer)).status,403);
    assert.equal((await create()).status,403);
    await store.pgSetFollow(actor,peer,false);
    await assert.rejects(store.pgSetFollow(actor,peer,true),{code:'CONTACT_UNAVAILABLE'});
  });
  it('preserves Premium follow limits without charging normal messages to the follow counter', async () => {
    await fixture.pool.query("INSERT INTO subscriptions(user_id,plan,is_active) VALUES($1,'premium_lifetime',true)", [actor]);
    await fixture.pool.query("INSERT INTO social_daily_usage(user_id,day,follows) VALUES($1,(now() AT TIME ZONE 'UTC')::date,49)", [actor]);
    const followed=await store.pgSetFollow(actor,peer,true);
    assert.equal(followed.usage.remaining.follow,0);
    await assert.rejects(store.pgSetFollow(actor,id(4),true),{feature:'follow'});
    assert.equal((await send(actor,peer)).status,200);
    assert.equal((await send(peer,actor)).status,200);
    assert.equal((await send(actor,peer)).status,200);
    assert.equal((await usage()).remaining.follow,0);
  });
});
