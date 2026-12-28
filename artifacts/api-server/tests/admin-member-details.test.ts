import { it } from 'node:test';
import assert from 'node:assert/strict';
import { adminMemberSummary } from '../src/utils/admin-profile-discovery';
import { adminMemberProduct } from '../src/utils/admin-member-product';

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
