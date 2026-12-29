import { it } from 'node:test';
import { visitorAddress } from '../src/middleware/unique-visitor-tracking';
import assert from 'node:assert/strict';
import { adminMemberSummary } from '../src/utils/admin-profile-discovery';
import { adminMemberProduct } from '../src/utils/admin-member-product';
import { memberPresence, noteMemberActivity } from '../src/auth/member-presence';
import { loginCountry, networkCountry } from '../src/auth/admin-device-history';
import type { Request } from 'express';

it('uses native region or trusted login network without inferring from language, requests or stations', () => {
  const headers: Record<string, unknown> = {
    'accept-language': 'de-AT', 'x-country-code': 'GR', 'x-megaradio-region': 'TR',
    'cf-ipcountry': 'de', 'cf-connecting-ip': '8.8.8.8'
  };
  const req = { headers, socket: { remoteAddress: '10.1.1.2' }, app: { get: () => () => true },
    body: { country: 'UK' } } as unknown as Request;
  assert.deepEqual(loginCountry(req), { source: 'network', code: 'DE' });
  headers['x-megaradio-platform'] = 'ios';
  assert.deepEqual(loginCountry(req), { source: 'device', code: 'TR' });
  headers['x-megaradio-platform'] = 'android';
  headers['x-megaradio-region'] = 'at';
  assert.deepEqual(loginCountry(req), { source: 'device', code: 'AT' });
  headers['x-megaradio-region'] = 'XX';
  assert.deepEqual(loginCountry(req), { source: 'network', code: 'DE' });
  headers['cf-ipcountry'] = 'T1';
  assert.equal(loginCountry(req), null);
  headers['cf-ipcountry'] = 'TR';
  delete headers['cf-connecting-ip'];
  assert.equal(loginCountry(req), null);
  assert.equal(adminMemberSummary({ loginCountryCode: 'ZZ', loginCountrySource: 'device' }).loginCountryCode, null);
  assert.equal(adminMemberSummary({ loginCountryCode: 'DE', loginCountrySource: 'station' }).loginCountryCode, null);
});

it('keeps profile countries distinct from mobile reports and never guesses from a language or radio', () => {
  const member = adminMemberSummary({
    preferences: { profileCountryCode: 'TR', language: 'en' }, deviceCountryCode: 'at',
    location: 'Germany', passwordHash: 'secret', subscription: { plan: 'remove_ads', purchaseToken: 'secret' },
  });
  assert.equal(member.profileCountryCode, 'TR');
  assert.equal(member.deviceCountryCode, 'AT');
  assert.ok(!JSON.stringify(member).includes('secret'));
  assert.equal(adminMemberSummary({ location: 'Germany' }).profileCountryCode, 'DE');
  assert.equal(adminMemberSummary({ location: 'Türkiye' }).profileCountryCode, 'TR');
  const unknown = adminMemberSummary({ location: 'Global', deviceCountryCode: 'XX', preferences: { language: 'it', country: 'GB' } });
  assert.equal(unknown.profileCountryCode, null);
  assert.equal(unknown.deviceCountryCode, null);
});

it('grants No Ads for one year and clamps premium expiry to the last calendar day', () => {
  function expiry(plan: string, start: string) {
    const grant = adminMemberProduct(plan, new Date(start));
    assert.ok(grant && 'expiresAt' in grant && grant.expiresAt instanceof Date);
    assert.equal(grant.renewsAt, null);
    assert.equal(grant.isTrial, false);
    return grant.expiresAt.toISOString();
  }
  assert.equal(expiry('remove_ads', '2028-02-29T22:30Z'), '2029-02-28T22:30:00.000Z');
  assert.equal(expiry('premium_monthly', '2027-01-31T12:05Z'), '2027-02-28T12:05:00.000Z');
  assert.equal(expiry('premium_quarterly', '2027-11-30T00:00Z'), '2028-02-29T00:00:00.000Z');
  assert.equal(expiry('premium_yearly', '2027-05-01T12:00Z'), '2028-05-01T12:00:00.000Z');
  for (const invalid of ['none', 'premium_lifetime', 'unknown', { plan: 'remove_ads' }]) {
    assert.equal(adminMemberProduct(invalid), null);
  }
});

it('looks up direct public IPv4 locally and ignores non-public or malformed addresses', () => {
  for (const ip of ['bad', 'localhost', '127.0.0.1', '::ffff:10.2.3.4', '100.65.1.1', '192.0.2.2', '::1'])
    assert.equal(networkCountry(ip), null);
  const req = { headers: {}, ip: '::ffff:8.8.8.8' } as unknown as Request;
  assert.deepEqual(loginCountry(req), { source: 'network', code: 'US' });
});

it('limits presence to requested IDs, prioritizes connections and expires activity', () => {
  noteMemberActivity('alice', 1000);
  noteMemberActivity('bob', 1000);
  noteMemberActivity('not-on-page', 1000);
  const connected = (id: string) => id === 'alice';
  const page = ['alice', 'bob', 'bob', 'inactive'];
  assert.deepEqual(memberPresence(page, connected, 90999), { online: ['alice'], active: ['bob'] });
  assert.deepEqual(memberPresence(page, connected, 91000), { online: ['alice'], active: [] });
});

it('uses the single Railway client IP, never the outer proxy or arbitrary XFF/CF values', () => {
  const prior = process.env.RAILWAY_ENVIRONMENT_ID;
  process.env.RAILWAY_ENVIRONMENT_ID = 'test';
  try {
    const headers: Record<string,string> = { 'x-real-ip': '8.8.8.8',
      'x-forwarded-for': '1.1.1.1, 8.8.8.8, 9.9.9.9', 'cf-connecting-ip': '1.1.1.1', 'cf-ipcountry': 'CH' };
    const req = { ip: '9.9.9.9', headers, socket: { remoteAddress: '::ffff:10.1.1.1' },
      app: { get: () => () => true } } as unknown as Request;
    assert.equal(visitorAddress(req)?.ip, '8.8.8.8');
    assert.equal(loginCountry(req)?.code, 'US');
    for (const bad of ['', '8.8.8.8, 9.9.9.9', 'fd00::1', 'not-an-ip']) {
      headers['x-real-ip'] = bad;
      assert.equal(loginCountry(req), null);
    }
    headers['x-real-ip'] = '8.8.8.8';
    assert.equal(visitorAddress({ ...req, socket: {remoteAddress:'1.1.1.1'} } as Request)?.ip, '1.1.1.1');
  } finally {
    if (prior === undefined) delete process.env.RAILWAY_ENVIRONMENT_ID;
    else process.env.RAILWAY_ENVIRONMENT_ID = prior;
  }
});

it('supports local IPv6 range lookups and skips documentation prefixes', () => {
  assert.equal(networkCountry('2001:db8:0::1'), null);
  assert.match(networkCountry('2606:4700:4700::1111') ?? '', /^[A-Z]{2}$/);
});
