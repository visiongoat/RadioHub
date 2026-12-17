import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { listenerContext, registerListenerSuggestions } from '../src/routes/listener-suggestions';
import { createNativePostgresFixture, type NativePostgresFixture } from './helpers/native-postgres-fixture';

it('requires an exact listener surface, context and bounded page size', () => {
  for (const query of [
    {}, { surface: 'nearby' }, { surface: 'station' }, { surface: 'station', stationId: '1 OR 1=1' },
    { surface: 'genre' }, { surface: 'genre', genre: 'all' }, { surface: 'genre', genre: ['pop', 'rock'] },
    { surface: 'genre', genre: 'a'.repeat(81) }, { surface: 'catalog', limit: '1.5' },
  ]) assert.equal(listenerContext(query), null);
  assert.deepEqual(listenerContext({ surface: 'home', limit: '99', viewerId: 'spoofed' }), { surface: 'home', limit: 32 });
  assert.deepEqual(listenerContext({ surface: 'genre', genre: ' Türkü ' }), { surface: 'genre', genre: 'Türkü', limit: 32 });
});

describe('listener suggestions through the HTTP route and native PostgreSQL', { skip: !process.env.PG_TEST_DATABASE_URL }, () => {
  let db: NativePostgresFixture;
  let server: Server;
  let origin: string;

  before(async () => {
    db = await createNativePostgresFixture('listener_suggestions');
    await db.pool.query(`
      INSERT INTO users (id,username,email,full_name,status,is_public_profile,source)
      SELECT id,id,id||'@example.test',upper(id),CASE WHEN id='suspended' THEN 'suspended' ELSE 'active' END,
        id<>'private', '{"profileImageUrl":"public-photo","privateData":"secret"}'::jsonb
      FROM unnest(ARRAY['viewer','close','other','private','suspended','followed','db1','db2','sb1','sb2',
        'missing','followers','off','old','hidden','no-duration','secondary','no-favorite','k-pop','turku']) id;
      INSERT INTO auth_tokens (id,token,user_id,last_used_at,expires_at) VALUES
        ('token','valid','viewer',now(),now()+interval '1 hour'),
        ('stale','expired','viewer',now(),now()-interval '1 hour');
      INSERT INTO stations (id,station_uuid,name,url,tags_raw,is_list_visible)
      SELECT id,id||'-uuid',upper(id),'https://radio.test/'||id,id,id<>'hidden' FROM unnest(ARRAY['arabesk','jazz','hidden','other']) id;
      INSERT INTO station_genres(station_id,genre_slug) VALUES ('arabesk','arabesk');
      INSERT INTO user_follows(follower_id,following_id) VALUES ('viewer','followed'),('close','viewer');
      INSERT INTO direct_chat_blocks(user_id,blocked_user_id) VALUES ('viewer','db1'),('db2','viewer');
      INSERT INTO station_chat_blocks(user_id,blocked_user_id) VALUES ('viewer','sb1'),('sb2','viewer');
      INSERT INTO user_favorites(user_id,station_id) SELECT id,'arabesk' FROM users
        WHERE id NOT IN ('no-favorite','other','hidden');
      INSERT INTO user_favorites(user_id,station_id) VALUES ('other','jazz'),('viewer','jazz'),('close','jazz'),('hidden','hidden');
      UPDATE user_favorites SET created_at=now()-interval '2 days' WHERE user_id='followers';
      INSERT INTO subscriptions(user_id,plan,is_active,expires_at) VALUES
        ('close','premium_monthly',true,now()+interval '1 day'),('other','premium_monthly',true,now()-interval '1 hour');
      INSERT INTO listening_activity(user_id,audience,revision)
        SELECT id,CASE WHEN id IN ('off','followers') THEN id ELSE 'everyone' END,'test' FROM users WHERE id<>'missing';
      INSERT INTO listening_history(id,user_id,session_id,station_id,station_name,genre,listen_duration,interaction_type,listened_at)
      SELECT id,id,'session',CASE WHEN id='hidden' THEN 'hidden' ELSE 'arabesk' END,'name',
        CASE WHEN id='k-pop' THEN 'K-Pop' WHEN id='turku' THEN 'Türkü' WHEN id='close' THEN 'unknown' ELSE 'Arabesk' END,
        CASE WHEN id='no-duration' THEN 0 ELSE 60 END,'listen',CASE WHEN id='old' THEN now()-interval '31 days' ELSE now() END FROM users;
      INSERT INTO listening_history(id,user_id,session_id,station_id,station_name,genre,listen_duration,interaction_type,listened_at)
        VALUES ('jazz','secondary','session','jazz','name','Jazz',150,'listen',now());`);
    const app = express();
    app.use((req, _res, next) => {
      if (req.get('cookie') === 'test=session') (req as any).session = { user: { userId: 'viewer' } };
      next();
    });
    registerListenerSuggestions(app);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/users/listener-suggestions?surface=';
  });

  after(async () => {
    server?.close();
    await db?.close();
  });

  async function get(query: string, auth = 'valid') {
    const headers: Record<string, string> = {};
    if (auth === 'cookie') headers.cookie = 'test=session';
    else if (auth) headers.authorization = 'Bearer ' + auth;
    const response = await fetch(origin + query, { headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('vary')!, /Authorization.*Cookie/);
    const body = await response.json() as {
      users: any[]; stationId?: string; genre?: string; stationMatch?: 'favorite' | 'regular' | 'similar' | null;
    };
    assert.ok(!/secret|@example|station_id|listened_at|audience|profileCountryCode|score/.test(JSON.stringify(body)));
    return { ...body, ids: body.users.map(user => user._id) };
  }

  it('ranks shared favorites, respects both block types, outgoing follows, active status, visibility and identity', async () => {
    for (const surface of ['home', 'catalog', 'station&stationId=arabesk']) {
      const result = await get(surface);
      assert.equal(result.ids[0], 'close');
      assert.equal(new Set(result.ids).size, result.ids.length);
      for (const id of ['viewer','private','suspended','followed','db1','db2','sb1','sb2','hidden']) assert.ok(!result.ids.includes(id), id);
      const first = result.users[0];
      assert.equal(first.sharedFavoriteCount, 2);
      assert.equal(first.followsYou, true);
      assert.equal(first.isPremium, true);
      assert.equal(first.avatar, 'public-photo');
      assert.equal(first.topRecentGenre, 'arabesk');
      assert.equal((await get(surface + '&limit=1', 'cookie')).users.length, 1);
    }
    assert.equal((await get('home')).users.find(u => u._id === 'other')?.isPremium, false);
  });

  it('requires an actual visible favorite, honors aliases and never substitutes listening history', async () => {
    const result = await get('station&stationId=arabesk-uuid');
    assert.equal(result.stationId, 'arabesk-uuid');
    assert.ok(result.ids.includes('off'));
    assert.ok(result.ids.indexOf('off') < result.ids.indexOf('followers'), 'preserves recency for tied scores');
    assert.equal(result.users.find(u => u._id === 'off')?.topRecentGenre, undefined);
    for (const id of ['no-favorite', 'other']) assert.ok(!result.ids.includes(id));
    for (const id of ['unknown', 'hidden']) assert.deepEqual((await get('station&stationId=' + id)).users, []);
  });

  it('requires public listening permission and the exact recent top genre for both guests and members', async () => {
    const result = await get('genre&genre=arabesk');
    assert.equal(result.genre, 'arabesk');
    assert.deepEqual(result.ids.sort(), ['close','no-favorite','other']);
    for (const auth of ['', 'valid']) {
      const suggestions = await get('genre&genre=arabesk', auth);
      for (const id of ['missing','followers','off','old','no-duration','secondary','private','suspended','hidden']) assert.ok(!suggestions.ids.includes(id));
      assert.deepEqual((await get('genre&genre=pop', auth)).ids, []);
      assert.deepEqual((await get('genre&genre=k-pop', auth)).ids, ['k-pop']);
      for (const genre of ['turku', 'Türkü', 'turkish-folk', 'halk']) {
        assert.deepEqual((await get('genre&genre=' + genre, auth)).ids, ['turku']);
      }
      for (const genre of ['jazz', 'Caz']) {
        assert.deepEqual((await get('genre&genre=' + genre, auth)).ids, ['secondary']);
      }
    }
  });

  it('never trusts client-supplied viewer IDs or downgrades expired tokens to guest access', async () => {
    const guest = await get('station&stationId=arabesk&viewerId=viewer', '');
    assert.ok(guest.ids.includes('viewer'));
    assert.ok(guest.users.every(u => !('sharedFavoriteCount' in u || 'followsYou' in u)));
    for (const authorization of ['Bearer expired', 'Bearer invalid', 'Basic invalid']) {
      assert.equal((await fetch(origin + 'home', { headers: { authorization, cookie: 'test=session' } })).status, 401);
    }
  });

  it('reflects privacy changes and unfavorites immediately without writing auth activity', async () => {
    const tokenRevision = async () => (await db.pool.query("SELECT xmin FROM auth_tokens WHERE token='valid'")).rows[0].xmin;
    const before = await tokenRevision();
    await db.pool.query("UPDATE listening_activity SET audience='off' WHERE user_id='close'; DELETE FROM user_favorites WHERE user_id='close' AND station_id='arabesk'");
    assert.ok(!(await get('genre&genre=arabesk')).ids.includes('close'));
    assert.ok(!(await get('station&stationId=arabesk')).ids.includes('close'));
    assert.equal(before, await tokenRevision());
  });

  describe('opt-in station audiences', () => {
    const tiered = (station: string, auth = 'valid') => get('station&stationId=' + station + '&tiers=1', auth);

    before(async () => {
      await db.pool.query(`
        INSERT INTO users (id,username,email,full_name,is_public_profile)
        SELECT id,id,id||'@example.test',upper(id),true FROM unnest(ARRAY[
          'tier-fan','tier-regular','tier-eligible','tier-short','tier-zero','tier-repeat','tier-stale',
          'tier-skip','tier-split','tier-neighbor','tier-other','tier-generic','tier-country','tier-prefix','tier-invisible'
        ]) id;
        INSERT INTO listening_activity(user_id,audience,revision)
        SELECT id,CASE WHEN id='tier-fan' THEN 'off' ELSE 'everyone' END,'tier'
        FROM users WHERE id LIKE 'tier-%';
        INSERT INTO stations (id,station_uuid,name,url,country,country_code,is_list_visible)
        SELECT id,id||'-uuid',upper(id),'https://radio.test/'||id,'Türkiye','TR',id<>'tier-hidden'
        FROM unnest(ARRAY['tier-main','tier-test','tier-similar','tier-soul','tier-other','tier-generic',
          'tier-prefix','tier-hidden','tier-empty']) id;
        INSERT INTO station_genres(station_id,genre_slug)
        SELECT id,'soul' FROM unnest(ARRAY['tier-similar','tier-soul','tier-hidden']) id
        UNION ALL SELECT id,'funk' FROM unnest(ARRAY['tier-main','tier-soul']) id
        UNION ALL SELECT 'tier-prefix','neo-soul'
        UNION ALL SELECT 'tier-other','news'
        UNION ALL SELECT id,slug FROM unnest(ARRAY['tier-similar','tier-generic','tier-empty']) id
          CROSS JOIN unnest(ARRAY['music','radio','other']) slug;
        INSERT INTO user_favorites(user_id,station_id,created_at) VALUES
          ('tier-fan','tier-main',now()), ('tier-neighbor','tier-soul',now()-interval '2 days'),
          ('tier-neighbor','tier-other',now()), ('tier-other','tier-soul',now()),
          ('tier-generic','tier-generic',now()), ('tier-country','tier-other',now()),
          ('tier-prefix','tier-prefix',now()), ('tier-invisible','tier-hidden',now());
        INSERT INTO listening_history(id,user_id,session_id,station_id,station_name,listen_duration,interaction_type,listened_at)
        SELECT 'main-'||n,'tier-regular','main-'||n,'tier-main','Main',600,'listen',now()-n*interval '24 hours'
        FROM generate_series(1,3) n;

        -- None of these direct favorites, regular listeners or related favorites may outrank an eligible user.
        INSERT INTO user_favorites(user_id,station_id)
        SELECT id,station FROM unnest(ARRAY['viewer','private','suspended','followed','db1','db2','sb1','sb2']) id
        CROSS JOIN unnest(ARRAY['tier-test','tier-soul']) station;
        INSERT INTO listening_history(id,user_id,session_id,station_id,station_name,listen_duration,interaction_type,listened_at)
        SELECT 'test-'||id||n,id,'test-'||id||n,
          CASE WHEN id='tier-split' AND n=3 THEN 'tier-other' ELSE 'tier-test' END,'Test',
          CASE WHEN id='tier-short' AND n=3 THEN 599 WHEN id='tier-zero' THEN CASE WHEN n=3 THEN 0 ELSE 900 END ELSE 600 END,
          CASE WHEN id='tier-skip' AND n=3 THEN 'skip' ELSE 'listen' END,
          (date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '12 hours' -
          CASE WHEN n<3 THEN n*interval '24 hours'
               WHEN id='tier-repeat' THEN interval '47 hours'
               WHEN id='tier-stale' THEN interval '31 days'
               ELSE interval '696 hours' END
        FROM unnest(ARRAY['viewer','private','suspended','followed','db1','db2','sb1','sb2','missing','followers','off',
          'tier-eligible','tier-short','tier-zero','tier-repeat','tier-stale','tier-skip','tier-split']) id
        CROSS JOIN generate_series(1,3) n;
      `);
    });

    it('keeps one public favorite ahead of regulars and similar favorites, then falls back as permissions change', async () => {
      const legacy = await get('station&stationId=tier-main');
      assert.deepEqual(legacy.ids, ['tier-fan']);
      assert.ok(!('stationMatch' in legacy));
      for (const auth of ['valid', '']) {
        const fans = await tiered('tier-main', auth);
        assert.equal(fans.stationMatch, 'favorite');
        assert.deepEqual(fans.ids, ['tier-fan']);
      }
      await db.pool.query("UPDATE users SET is_public_profile=false WHERE id='tier-fan'");
      assert.deepEqual((await get('station&stationId=tier-main')).ids, []);
      const regular = await tiered('tier-main-uuid', 'cookie');
      assert.equal(regular.stationId, 'tier-main-uuid');
      assert.equal(regular.stationMatch, 'regular');
      assert.deepEqual(regular.ids, ['tier-regular']);
      const guest = await tiered('tier-main', '');
      assert.equal(guest.stationMatch, 'similar');
      assert.ok(guest.ids.includes('tier-neighbor') && !guest.ids.includes('tier-regular'));
      await db.pool.query("UPDATE listening_activity SET audience='off' WHERE user_id='tier-regular'");
      const next = await tiered('tier-main');
      assert.equal(next.stationMatch, 'similar');
      assert.deepEqual(next.ids.sort(), ['tier-neighbor','tier-other']);
    });

    it('requires public listening, 1800 seconds and three distinct UTC dates in 30 days on this station', async () => {
      const result = await tiered('tier-test');
      assert.equal(result.stationMatch, 'regular');
      assert.deepEqual(result.ids, ['tier-eligible']);
      assert.doesNotMatch(JSON.stringify(result.users), /listen_duration|listenDuration|listenedAt|session_id/);
    });

    it('names the specific visible favorite with an exact genre match, even with a newer unrelated favorite', async () => {
      const result = await tiered('tier-similar');
      assert.equal(result.stationMatch, 'similar');
      assert.deepEqual(result.ids.sort(), ['tier-neighbor','tier-other']);
      for (const user of result.users) assert.equal(user.matchedStationName, 'TIER-SOUL');
    });

    it('applies the genre sample limit after station visibility and profile exclusions', async () => {
      await db.pool.query(`
        INSERT INTO stations (id,station_uuid,name,url,is_list_visible)
        SELECT 'early-'||n,'early-uuid-'||n,'Other','https://radio.test/'||n,n%2=0 FROM generate_series(1,220) n;
        INSERT INTO station_genres(station_id,genre_slug) SELECT id,'soul' FROM stations WHERE id LIKE 'early-%';
        INSERT INTO user_favorites(user_id,station_id)
        SELECT CASE WHEN is_list_visible THEN 'private' ELSE 'tier-invisible' END,id
        FROM stations WHERE id LIKE 'early-%';
      `);
      const result = await tiered('tier-similar');
      assert.deepEqual(result.ids.sort(), ['tier-neighbor','tier-other']);
    });

    it('does not fall back on generic genres, country alone, hidden or unknown stations', async () => {
      for (const station of ['tier-empty','tier-hidden','tier-missing']) {
        for (const auth of ['valid', '']) {
          const result = await tiered(station, auth);
          assert.equal(result.stationMatch, null, station);
          assert.deepEqual(result.users, [], station);
        }
      }
    });
  });
});
