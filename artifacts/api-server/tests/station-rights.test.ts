import { once } from 'node:events';
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import express from 'express';
import pg from 'pg';
import { stationCaseInput } from '@workspace/api-zod';
import { requireAdmin } from '../src/middleware/auth';
import { homepageDomain, reserveContactNotice } from '../src/data/postgres-station-requests';
import { registerStationRequestRoutes } from '../src/routes/station-request-routes';
import { processStationMail, stationMail } from '../src/services/station-request-mail';
import * as runtime from '../src/postgres-runtime';

const claim = {
  stationId: 'demo',
  kind: 'claim',
  email: 'Desk@Radio.Test',
  name: 'Test Desk',
  details: 'I represent this station.',
  attested: true,
};
test('only updates accept nonempty, bounded changes to public metadata', () => {
  const update = { ...claim, kind: 'update', details: '' };
  assert.ok(stationCaseInput.safeParse({ ...update, changes: { genres: ['pop', 'acoustic'], bitrate: 128 } }).success);
  assert.ok(!stationCaseInput.safeParse({ ...claim, changes: { name: 'Radio' } }).success);
  for (const changes of [
    undefined, {}, { sourceUrl: 'https://radio.test' }, { votes: 800 }, { name: '  ' },
    { logoUrl: 'javascript:example' }, { streamUrl: 'https://pass@radio.test' },
    { bitrate: -2 }, { genres: [] }, { genres: ['pop', 'pop'] },
  ]) assert.ok(!stationCaseInput.safeParse({ ...update, changes }).success);
});

test('station submissions accept no self-asserted approval, domain or contact verification', () => {
  assert.equal(stationCaseInput.parse(claim).email, 'desk@radio.test');
  for (const extra of [
    { status: 'approved' },
    { domain_match: true },
    { emailVerified: true },
    { attested: false },
    { email: 'example' },
    { details: 'no null bytes\0' },
  ])
    assert.equal(stationCaseInput.safeParse({ ...claim, ...extra }).success, false);
  assert.equal(homepageDomain('https://www.Radio.test/contact'), 'radio.test');
  assert.equal(homepageDomain('https://radio.test@wrong.test'), null);
  assert.equal(homepageDomain('javascript:alert(1)'), null);
  const footer = { ...claim, kind: 'rights', stationId: undefined, contentUrl: 'https://radio.test/program' };
  assert.ok(stationCaseInput.safeParse(footer).success);
  assert.equal(stationCaseInput.safeParse({ ...footer, kind: 'claim' }).success, false);
  for (const contentUrl of [
    'file:///tmp/x',
    'https://user:pass@example.com',
    'javascript:void(0)',
    undefined,
  ])
    assert.equal(stationCaseInput.safeParse({ ...footer, contentUrl }).success, false);
  assert.notEqual(homepageDomain('https://radio.test.wrong.test'), 'radio.test');
});

test('station request endpoints require an admin session and reject tampered challenges before storage', async (t) => {
  const app = express();
  app.use(express.json());
  registerStationRequestRoutes(app, requireAdmin);
  process.env.SESSION_SECRET = randomUUID();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const list = await fetch(base + '/api/admin/station-requests');
  assert.equal(list.status, 401);
  assert.match(list.headers.get('cache-control')!, /no-store/);
  assert.equal(
    (await fetch(base + '/api/admin/station-requests/' + randomUUID(), { method: 'PATCH' })).status,
    401,
  );
  const challenge = await fetch(base + '/api/station-rights/challenge').then((r) => r.json());
  const result = await fetch(base + '/api/station-rights', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input: claim, challenge: challenge.challenge, answer: '99' }),
  });
  assert.equal(result.status, 400);
  assert.equal((await result.json()).error, 'challenge');
});

// Opt in only with a disposable local PostgreSQL socket. No default connection.
const socket = process.env.MEGA_STATION_TEST_SOCKET;
test(
  'real PostgreSQL verification, concurrent decisions and independent rights reports',
  { skip: !socket },
  async (t) => {
    assert.match(socket!, /^\/(?:private\/)?tmp\/[\w.-]+$/);
    const schema = 'owner_test_' + randomUUID().replaceAll('-', '');
    const pool = new pg.Pool({
      host: socket,
      port: 54792,
      database: 'postgres',
      user: process.env.USER,
      options: '-c search_path=' + schema,
    });
    await pool.query('CREATE SCHEMA ' + schema);
    t.after(async () => {
      await pool.query('DROP SCHEMA ' + schema + ' CASCADE');
      await pool.end();
    });
    const old = process.env.DATABASE_URL;
    process.env.DATABASE_URL = `postgresql://${process.env.USER}@localhost:54792/postgres?host=${encodeURIComponent(socket!)}&options=${encodeURIComponent('-c search_path=' + schema)}`;
    process.env.POSTGRES_SSL = 'disable';
    process.env.SESSION_SECRET = randomUUID();
    t.after(async () => {
      await runtime.getPostgresPool().end();
      if (old) process.env.DATABASE_URL = old;
      else delete process.env.DATABASE_URL;
    });
    await pool.query(
      "CREATE TABLE stations(id text primary key,name text,homepage text,slug text); INSERT INTO stations VALUES ('demo','Radio','https://www.radio.test','radio')",
    );
    await pool.query(
      await readFile(
        new URL('../../../lib/db/migrations/0093_station_requests.sql', import.meta.url),
        'utf8',
      ),
    );
    await pool.query(
      'CREATE TABLE station_blacklist(id text primary key, source jsonb, deleted_at timestamptz NOT NULL DEFAULT now())',
    );
    await pool.query(
      await readFile(
        new URL('../../../lib/db/migrations/0094_station_request_followup.sql', import.meta.url),
        'utf8',
      ),
    );
    await pool.query(await readFile(
      new URL('../../../lib/db/migrations/0102_station_request_changes.sql', import.meta.url), 'utf8',
    ));
    const app = express(),
      codes = new Map<string, string>();
    app.use(express.json());
    app.use((req, res, next) => {
      Object.assign(req, { session: { adminAuth: { role: 'admin', username: 'reviewer' } } });
      next();
    });
    const notice = mock.fn(async (_id: string) => {});
    registerStationRequestRoutes(
      app,
      requireAdmin,
      async (_email, code, id) => {
        codes.set(id, code);
      },
      notice,
    );
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const url = base + '/api/station-rights',
      admin = base + '/api/admin/station-requests';
    const send = (url: string, body: unknown, method = 'POST') =>
      fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const start = async (
      input: Omit<typeof claim, 'stationId'> & { stationId?: string; contentUrl?: string },
      language = 'tr',
    ) => {
      const { question, challenge } = await fetch(url + '/challenge').then((r) => r.json());
      const answer = String(
        question
          .split(' + ')
          .map(Number)
          .reduce((a: number, b: number) => a + b),
      );
      return send(url, { challenge, answer, input, language });
    };
    const first = await start(claim);
    assert.equal(first.status, 202);
    const { id } = await first.json();
    assert.equal((await start(claim)).status, 429);
    const verify = (id: string, input: typeof claim, code = codes.get(id)) =>
      send(url + '/verify', { id, input, code });
    assert.equal((await verify(id, claim, '000000')).status, 400);
    assert.equal((await verify(id, { ...claim, kind: 'remove' })).status, 400);
    assert.equal((await fetch(admin).then((r) => r.json())).total, 0);
    assert.equal((await pool.query('SELECT id FROM station_request_mail')).rowCount, 0);
    const both = await Promise.all([verify(id, claim), verify(id, claim)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 400]);
    const [item] = (await fetch(admin).then((r) => r.json())).requests;
    assert.equal(item.domain_match, true);
    assert.equal(item.status, 'pending');
    const decide = (id: string, status: string, version: number, authorityChecked = true) =>
      send(
        admin + '/' + id,
        {
          status,
          version,
          note: 'Evidence reviewed',
          authorityChecked,
          ...(status !== 'review' && { publicReason: 'İlgili resmî kayıtlar incelendi.' }),
        },
        'PATCH',
      );
    assert.equal(
      (
        await send(
          admin + '/' + id,
          {
            status: 'rejected',
            version: 0,
            note: 'Internal only',
            authorityChecked: false,
          },
          'PATCH',
        )
      ).status,
      400,
    );
    assert.equal((await decide(id, 'approved', 0, false)).status, 400);
    assert.equal((await decide(id, 'review', 0)).status, 200);
    assert.equal((await pool.query('SELECT id FROM station_request_mail')).rowCount, 1);
    assert.equal((await decide(id, 'approved', 0)).status, 409);
    assert.equal((await decide(id, 'approved', 1)).status, 200);
    const sent: ReturnType<typeof stationMail>[] = [];
    const deliver = async (mail: ReturnType<typeof stationMail>) => {
      sent.push(mail);
      return 'provider-' + mail.id;
    };
    let failedId = '';
    await processStationMail(async (mail) => {
      failedId = mail.id;
      throw Error('fake provider downtime');
    });
    assert.equal(await processStationMail(deliver), false, 'do not skip over a retrying receipt');
    await pool.query('UPDATE station_request_mail SET next_attempt_at=now()');
    await Promise.all([processStationMail(deliver), processStationMail(deliver)]);
    while (await processStationMail(deliver)) {
      /* drain the local outbox */
    }
    assert.equal(sent.length, 2);
    assert.equal(sent[0].id, failedId);
    assert.equal(sent[0].recipient, 'desk@radio.test');
    assert.match(sent[0].body, /Başvurunuzu aldık/);
    assert.match(sent[1].body, /resmî kayıtlar/);
    assert.match(sent[1].body, /themegaradio\.com\/tr\/contact/);
    assert.ok(sent.every((m) => !m.body.includes('Evidence reviewed') && !m.body.includes(claim.details)));
    const personal = { ...claim, email: 'office@other.test' };
    const second = await start(personal).then((r) => r.json());
    assert.equal((await verify(second.id, personal)).status, 201);
    assert.equal((await decide(second.id, 'approved', 0)).status, 409);
    assert.equal((await reserveContactNotice(second.id))?.email, 'desk@radio.test');
    assert.equal(await reserveContactNotice(second.id), undefined);
    assert.equal((await decide(id, 'revoked', 2)).status, 200);
    assert.equal((await decide(second.id, 'approved', 0)).status, 200);
    const report = await start({ ...claim, kind: 'rights' });
    assert.equal(report.status, 201);
    assert.equal(codes.size, 2);
    assert.equal(notice.mock.callCount(), 2);
    const reportRow = (await fetch(admin + '?kind=rights').then((r) => r.json())).requests[0];
    assert.equal(reportRow.email_verified_at, null);
    assert.equal(await reserveContactNotice(reportRow.id), undefined);
    const removal = { ...claim, kind: 'remove', email: 'remove@example.test' };
    // A reporter can supply an unverified email. It must not spend that
    // address's verification quota or prevent a legitimate removal request.
    const reportInput = { ...removal, kind: 'rights' };
    const same = await Promise.all([start(reportInput), start(reportInput)]);
    assert.deepEqual(same.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await same.find((r) => r.status === 409)!.json()).error, 'duplicate');
    assert.equal(
      (await start({ ...reportInput, details: 'New evidence for a different rights issue.' })).status,
      201,
    );
    assert.equal((await fetch(admin + '?kind=rights').then((r) => r.json())).total, 3);
    assert.equal(
      (
        await pool.query(
          `SELECT 1 FROM station_request_mail m JOIN station_requests r ON m.request_id=r.id
        WHERE r.email=$1 AND m.event='receipt' AND m.next_attempt_at>now()`,
          [removal.email],
        )
      ).rowCount,
      1,
    );
    const third = await start(removal).then((r) => r.json());
    assert.equal(third.verify, true);
    assert.equal((await verify(third.id, removal)).status, 201);
    assert.equal((await decide(third.id, 'approved', 0)).status, 200);
    const removalRow = (await fetch(admin + '?kind=remove').then((r) => r.json())).requests[0];
    const confirm = (caseId: string) => send(admin + '/' + caseId + '/confirm-removal', {});
    assert.equal((await confirm(id)).status, 409);
    assert.equal((await confirm(third.id)).status, 409);
    assert.equal(removalRow.history[0].actor, 'reviewer');
    assert.equal(removalRow.history[0].authorityChecked, true);
    assert.equal(removalRow.history[0].note, 'Evidence reviewed');
    assert.deepEqual((await pool.query('SELECT * FROM stations')).rows, [
      { id: 'demo', name: 'Radio', homepage: 'https://www.radio.test', slug: 'radio' },
    ]);
    const update = { ...claim, kind: 'update', email: 'update@example.test' };
    const fourth = await start(update).then((r) => r.json());
    for (let i = 0; i < 5; i++) assert.equal((await verify(fourth.id, update, '000000')).status, 400);
    assert.equal((await verify(fourth.id, update)).status, 400);
    const changes = { genres: ['acoustic', 'pop'], name: 'Radio Acoustic', streamUrl: 'https://radio.test/new' };
    const correction = { ...update, email: 'correction@radio.test', details: '', changes };
    const fifth = await start(correction).then((r) => r.json());
    const changed = { ...correction, changes: { name: 'Swapped' } };
    assert.equal((await verify(fifth.id, changed)).status, 400);
    assert.equal((await verify(fifth.id, correction)).status, 201);
    const [proposal] = (await fetch(admin + '?kind=update').then(r => r.json())).requests;
    assert.deepEqual(proposal.proposed_changes, changes);
    assert.equal(proposal.status, 'pending');
    assert.equal((await decide(fifth.id, 'approved', 0)).status, 200);
    const direct = await start(
      { ...claim, stationId: undefined, kind: 'rights', contentUrl: 'https://example.test/clip' },
      'de',
    );
    assert.equal(direct.status, 201);
    const directId = (await direct.json()).id;
    assert.equal((await decide(directId, 'rejected', 0, false)).status, 200);
    assert.equal((await fetch(admin + '?search=example.test%2Fclip').then((r) => r.json())).total, 1);
    assert.equal((await pool.query('SELECT name FROM stations WHERE id=$1', ['demo'])).rows[0].name, 'Radio');

    // Simulate the independent catalog action. The case and its audit trail
    // must survive even if a different station later takes the same name.
    await pool.query("DELETE FROM stations WHERE id='demo'");
    await pool.query("INSERT INTO stations VALUES ('replacement','Radio','https://other.test','other')");
    const archived = (await fetch(admin + '?kind=remove').then((r) => r.json())).requests[0];
    assert.equal(archived.listed, false);
    assert.equal(archived.station_id, 'demo');
    assert.equal(archived.homepage, 'https://www.radio.test');
    assert.deepEqual(archived.history, removalRow.history);
    assert.equal((await confirm(third.id)).status, 409, 'missing station alone is not proof');
    await pool.query(
      `INSERT INTO station_blacklist VALUES ('merge','{"_id":"demo","mergeAudit":{"survivorId":"other"}}',now())`,
    );
    assert.equal((await confirm(third.id)).status, 409);
    await pool.query(`INSERT INTO station_blacklist VALUES ('actual','{"_id":"demo"}',now())`);
    const concurrent = await Promise.all([confirm(third.id), confirm(third.id)]);
    assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
    while (await processStationMail(deliver)) {
      /* no network */
    }
    const completed = (await fetch(admin + '?kind=remove').then((r) => r.json())).requests[0];
    assert.equal(completed.removal_record.actor, 'reviewer');
    assert.equal(completed.removal_record.blacklistId, 'actual');
    assert.deepEqual(
      completed.mail.map((m: { event: string }) => m.event),
      ['receipt', 'approved', 'removed'],
    );
    assert.ok(completed.mail.every((m: { acceptedAt: string }) => m.acceptedAt));
    // The German report reused a recipient. Neither the delayed receipt nor
    // its decision should be sent until that address is eligible again.
    assert.ok(!sent.some((m) => m.id.includes(directId)));
    await pool.query(
      "UPDATE station_request_mail SET next_attempt_at=now() WHERE request_id=$1 AND event='receipt'",
      [directId],
    );
    while (await processStationMail(deliver)) {
      /* advance the test queue */
    }
    const replies = sent.filter((m) => m.id.includes(directId));
    assert.equal(replies.length, 2);
    assert.match(replies[1].body, /Einspruch/);
    assert.match(replies[1].body, /\/de\/contact/);
    assert.ok(replies.every((m) => !m.body.includes('example.test/clip')));
  },
);
