import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { it } from 'node:test';
import pg from 'pg';

const connection = process.env.PG_TEST_DATABASE_URL;

it('isolates member activity, revokes banned sessions and serializes admin gifts', { skip: !connection }, async () => {
  const url = new URL(connection!);
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/radiohub_test');
  assert.equal(url.search, '');
  const schema = 'members_' + randomBytes(9).toString('hex');
  const db = new pg.Client({ connectionString: connection, ssl: false });
  await db.connect();
  url.searchParams.set('options', '-c search_path=' + schema + ',public');
  process.env.DATABASE_URL = url.toString();
  process.env.POSTGRES_SSL = 'disable';
  const { getPostgresPool, closePostgres } = await import('../src/postgres-runtime');
  const { pgAdminMemberDetails, pgAdminMemberSection } = await import('../src/data/admin-member-details');
  const { pgAssignMemberProduct } = await import('../src/data/postgres-billing-store');
  const { pgSetMemberBan } = await import('../src/data/admin-member-access');
  const pool = getPostgresPool();
  try {
    await db.query('CREATE SCHEMA ' + schema);
    const root = new URL('../../../lib/db/migrations/', import.meta.url);
    for (const file of (await readdir(root)).filter(name => /^\d+.*\.sql$/.test(name)).sort()) {
      await pool.query(await readFile(new URL(file, root), 'utf8'));
    }
    await pool.query(`
      INSERT INTO users(id,username,full_name,email,role,source) VALUES
        ('a','a','Demo A','a@example.invalid','user','{"totalListeningTime":12}'),
        ('b','b','Demo B','b@example.invalid','admin','{}');
      INSERT INTO auth_tokens(id,token,user_id,last_used_at,expires_at) VALUES('t','demo','a',now(),now()+interval '1 day');
      INSERT INTO user_sessions VALUES ('s','{"user":{"userId":"a"}}',now()+interval '1 day');
      INSERT INTO stations(id,station_uuid,name,url) VALUES('s','s','Demo FM','https://example.invalid');
      INSERT INTO user_favorites(user_id,station_id) VALUES('a','s');
      INSERT INTO listening_history(id,user_id,session_id,station_id,station_name,listen_duration,interaction_type,listened_at)
      VALUES ('1','a','t','s','Demo FM',300,'listen',now()), ('2','a','t','s','Demo FM',850,'click',now()),
             ('3','b','t','s','Demo FM',2000,'listen',now());`);
    const summary = await pgAdminMemberDetails('a');
    assert.equal(summary?.seconds, 720);
    assert.equal(summary?.loginCountryCode, null);
    assert.equal(summary?.signInChannel, 'mobile');
    await pool.query(`
      INSERT INTO qualified_visitor_presence(ip_address, country_code) VALUES ('8.8.8.8','AT');
      INSERT INTO auth_event_logs(id,method,event,ok,user_id,ip,ts) VALUES
        ('failed','email','token_issued',false,'b','8.8.8.8',now()),
        ('stale','email','token_issued',true,'b','8.8.8.8',now()-interval '31 days'),
        ('bad','email','token_issued',true,'b','1.2.3.999',now()),
        ('old','apple','token_issued',true,'a','8.8.8.8',now())`);
    const historical = await pgAdminMemberDetails('a');
    assert.equal(historical?.loginCountryCode, null);
    assert.equal(historical?.loginCountrySource, null);
    assert.ok(!JSON.stringify(historical).includes('8.8.8.8'));
    assert.equal((await pgAdminMemberDetails('b'))?.loginCountryCode, null);
    await pool.query("DELETE FROM qualified_visitor_presence WHERE ip_address='8.8.8.8'");
    const localLookup = await pgAdminMemberDetails('a');
    assert.equal(localLookup?.loginCountryCode, null);
    assert.ok(!JSON.stringify(localLookup).includes('8.8.8.8'));
    const { observeLoginDevice, recordRegistrationCountry } = await import('../src/auth/admin-device-history');
    const request = (region?: string) => ({
      headers: { 'x-megaradio-platform': 'ios', 'x-megaradio-region': region }
    } as unknown as import('express').Request);
    await observeLoginDevice('a', request(), 'mobile');
    await observeLoginDevice('a', request('TR'), 'mobile');
    await observeLoginDevice('a', request('XX'), 'mobile');
    const mobile = await pgAdminMemberDetails('a');
    assert.equal(mobile?.loginCountryCode, 'TR');
    assert.equal(mobile?.loginCountrySource, 'device');
    assert.equal(mobile?.profileCountryCode, null);
    await pool.query("INSERT INTO user_login_devices VALUES ('b','ios',now(),'CH','network',now())");
    assert.equal((await pgAdminMemberDetails('b'))?.loginCountryCode, null);
    const connected = (code: string) => ({
      headers: { 'cf-connecting-ip': '8.8.8.8', 'cf-ipcountry': code, 'x-megaradio-platform': 'ios', 'x-megaradio-region': 'TR' },
      socket: { remoteAddress: '10.0.0.1' }, app: { get: () => () => true }
    } as unknown as import('express').Request);
    await recordRegistrationCountry('a', connected('DE'));
    await recordRegistrationCountry('a', connected('CH'));
    await observeLoginDevice('a', connected('AT'), 'mobile');
    const changed = await pgAdminMemberDetails('a');
    assert.equal(changed?.registrationCountryCode, 'DE');
    assert.equal(changed?.networkCountryCode, 'AT');
    assert.equal(changed?.deviceCountryCode, 'TR');
    assert.equal(changed?.loginCountryCode, 'DE');
    assert.equal(changed?.profileCountryCode, null);
    assert.deepEqual(summary?.topStations, [{ name: 'Demo FM', seconds: 300 }]);
    assert.equal((await pgAdminMemberSection('a', 'listening', 1))?.items.length, 1);
    assert.equal((await pgAdminMemberSection('b', 'favorites', 1))?.items.length, 0);
    assert.equal(await pgSetMemberBan('b', true, 'admin'), false);
    assert.equal(await pgSetMemberBan('a', true, 'admin'), true);
    assert.equal((await pgAdminMemberDetails('a'))?.banned, true);
    assert.equal(await pgAssignMemberProduct('a', 'remove_ads', 'admin'), false);
    assert.equal(await pgSetMemberBan('a', false, 'admin'), true);
    assert.equal((await pool.query("SELECT is_revoked FROM auth_tokens WHERE id='t'")).rows[0].is_revoked, true);
    assert.equal((await pool.query("SELECT sid FROM user_sessions WHERE sid='s'")).rowCount, 0);
    const grant = () => pgAssignMemberProduct('a', 'remove_ads', 'admin');
    assert.deepEqual((await Promise.all([grant(), grant()])).sort(), [false, true]);
    assert.equal(await pgAssignMemberProduct('a', 'premium_yearly', 'admin'), false);
    assert.equal(await pgAssignMemberProduct('missing', 'premium_yearly', 'admin'), false);
    assert.equal((await pgAdminMemberDetails('a'))?.subscription?.plan, 'remove_ads');
    assert.equal((await pgAdminMemberSection('a', 'logins', 1))?.items.length, 4);
  } finally {
    await closePostgres();
    await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await db.end();
  }
});
