import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeGaListening } from '../src/services/ga4-listening-report';

function day(date: string, seconds: number) {
  return { dimensionValues: [{ value: date }], metricValues: [{ value: String(seconds) }] };
}

test('preserves the requested period and exposes the first measured day separately', () => {
  const report = summarizeGaListening({
    metadata: { timeZone: 'Europe/Vienna' },
    rowCount: 3,
    rows: [day('20261212', 7200), day('20261111', 0), day('20261112', 1800)],
  }, new Date('2026-12-12T23:15:00Z'));
  assert.deepEqual(report, {
    source: 'google-analytics',
    allTimeSeconds: 9000,
    recentSeconds: 9000,
    recentStartsOn: '2026-09-13',
    throughDate: '2026-12-12',
    today: { date: '2026-12-13', seconds: null },
    firstRecordedDate: '2026-11-12',
    partial: false,
  });
});

test('excludes older days from the recent total and surfaces sampling', () => {
  const report = summarizeGaListening({
    metadata: { timeZone: 'Europe/Vienna', samplingMetadatas: [{}] },
    rowCount: 3,
    rows: [day('20261127', 5), day('20261128', 15.5), day('20270227', 60)],
  }, new Date('2027-02-28T13:00:00Z'));
  assert.equal(report.recentStartsOn, '2026-11-28');
  assert.equal(report.allTimeSeconds, 80.5);
  assert.equal(report.recentSeconds, 75.5);
  assert.equal(report.partial, true);
});


test('includes available listening for the current property day exactly once', () => {
  const report = summarizeGaListening({
    metadata: { timeZone: 'Europe/Vienna' },
    rowCount: 2,
    rows: [day('20261212', 7200), day('20261213', 204.337)],
  }, new Date('2026-12-12T23:15:00Z'));
  assert.ok(Math.abs(report.allTimeSeconds - 7404.337) < 1e-9);
  assert.ok(Math.abs(report.recentSeconds - 7404.337) < 1e-9);
  assert.equal(report.throughDate, '2026-12-13');
  assert.deepEqual(report.today, { date: '2026-12-13', seconds: 204.337 });
  assert.throws(() => summarizeGaListening({
    metadata: { timeZone: 'Europe/Vienna' },
    rows: [day('20261214', 1)],
  }, new Date('2026-12-12T23:15:00Z')), /Unexpected listening report date/);
});
