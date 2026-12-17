import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityShortlists, rankHomeCandidates } from '../src/utils/home-popularity';

const idle = { listeners: 0, seconds: 0, today: 0, yesterday: 0, favorites: 0 };
test('five weights use normalized activity, damp one-off rises and preserve editorial order in a cold market', () => {
  const active = {listeners: 100, seconds: 8000, today: 20, yesterday: 0, favorites: 12};
  const rows = [{id:'lifetime', votes:30000}, {id:'today',votes:0}, {id:'single', votes:1}];
  const scores = rankHomeCandidates(rows, new Map([
    ['today',active], ['single',{...idle, listeners:1, today:1, seconds:30}],
  ]));
  assert.deepEqual(scores.get('today'), {score: .77, rise:.8});
  assert.equal(scores.get('lifetime')?.score, .2);
  assert.equal(scores.get('single')?.rise, 0);
  assert.equal(rows[0].id,'today');
  rankHomeCandidates(rows,new Map());
  assert.equal(rows[0].id,'today');
});

test('one activity snapshot isolates countries and includes rising and historically popular candidates', () => {
  const entries = new Map(Array.from({length:400},(_,i) => [String(i),{...idle,country:'Austria',votes:1,listeners:2,seconds:60}]));
  entries.set('historic',{...idle,country:'Austria',listeners:1,seconds:59,votes:10000});
  entries.set('new',{...idle,country:'Austria',listeners:2,seconds:60,votes:0,today:2});
  entries.set('de',{...idle,country:'Germany',votes:50,seconds:31,listeners:1});
  const snapshot = new Map(activityShortlists(entries));
  const austria = new Map(snapshot.get('austria'));
  assert.ok(austria.size<=200);
  assert.ok(austria.has('new') && austria.has('historic'));
  assert.ok(!austria.has('de'));
  assert.ok(new Map(snapshot.get('')).has('new'));
  assert.deepEqual(snapshot.get('germany')?.map(([id])=>id),['de']);
});
