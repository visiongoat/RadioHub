import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessLegacyNoindexContentRepair, assessLegacyNoindexRecovery, createRecoveryIdentityIndex, type RecoveryStation } from '../src/seo/legacy-noindex-recovery';
import { descriptionLocaleProtected } from '../src/services/description-repair-policy';

const row: RecoveryStation = { id: 'a', name: 'Fixture Radio', slug: 'fixture-radio', country: 'Germany', countryCode: 'DE',
  url: 'https://example.invalid/stream', urlResolved: null, stationuuid: '00000000-0000-4000-8000-000000000001',
  noIndex: true, redirectToSlug: null, manualEditFields: {}, automaticNoIndex: null,
  lastCheckOk: false, lastCheckTime: null, lastCheckOkTime: null, completeLanguageCount: 0,
  rowVersion: '1', sourceIsObject: true, journalIsObject: true };

test('content repair reviews missing prose without authorizing SEO recovery or changing the completeness evidence', () => {
  const index = createRecoveryIdentityIndex(); index.add(row);
  const before = structuredClone(row);
  assert.equal(assessLegacyNoindexContentRepair(row, index, Date.now()).reason, 'eligible-for-content-repair');
  assert.equal(assessLegacyNoindexContentRepair(row, index, Date.now()).candidate, undefined);
  assert.equal(assessLegacyNoindexRecovery(row, index, Date.now()).reason, 'incomplete-english-description');
  assert.deepEqual(row, before);
});

test('content repair retains all identity, duplicate, manual, redirect and test-feed guards', () => {
  for (const patch of [{ countryCode: null }, { manualEditFields: { noIndex: false } }, { redirectToSlug: 'target' },
    { name: 'Radio Test Stream' }, { noIndex: false }, { url: 'ftp://example.invalid' }]) {
    const candidate = { ...row, ...patch };
    const index = createRecoveryIdentityIndex(); index.add(candidate);
    assert.notEqual(assessLegacyNoindexContentRepair(candidate, index, Date.now()).reason, 'eligible-for-content-repair', JSON.stringify(patch));
  }
  const index = createRecoveryIdentityIndex(); index.add(row);
  index.add({ ...row, id: 'peer', slug: 'fixture-radio-1', noIndex: false });
  assert.equal(assessLegacyNoindexContentRepair(row, index, Date.now()).reason, 'plausible-identity-peer');
});

test('unknown or nested manual protection is preserved rather than interpreted as automatic permission', () => {
  for (const manual of [null, [], { descriptions: true }, { descriptions: {} }, { 'descriptions.de': 'true' }, { 'descriptions.de.meta': true }]) {
    assert.ok(descriptionLocaleProtected(manual, 'de'));
  }
  assert.equal(descriptionLocaleProtected({ descriptions: false, 'descriptions.de': false }, 'de'), false);
});
