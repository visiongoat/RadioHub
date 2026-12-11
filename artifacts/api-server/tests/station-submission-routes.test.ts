import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { mock, test } from 'node:test';
import express from 'express';
import sharp from 'sharp';

const saved: Record<string, unknown>[] = [];
const uploaded: string[] = [];
const removed: string[] = [];
let failPersistence = false;

mock.module('../src/data/postgres-content-store', { namedExports: {
  pgSaveFeedback: async (_id: null, input: Record<string, unknown>) => {
    if (failPersistence) throw new Error('test persistence failure');
    saved.push(input);
  },
} });
mock.module('../src/services/s3-storage', { namedExports: {
  uploadToS3: async (key: string, file: Buffer) => {
    assert.equal((await sharp(file).metadata()).format, 'webp');
    uploaded.push(key);
    return `https://assets.example.invalid/${key}`;
  },
  deleteFromS3: async (key: string) => { removed.push(key); },
} });
mock.module('../src/utils/logger', { namedExports: { logger: { error() {} } } });
const { registerStationSubmissionRoutes } = await import('../src/routes/station-submission-routes');

async function withServer(run: (url: string) => Promise<void>) {
  saved.length = uploaded.length = removed.length = 0;
  failPersistence = false;
  const app = express();
  app.use(express.json());
  registerStationSubmissionRoutes(app);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/station-submissions`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

test('stores the listener email and keeps older requests without an address compatible', async () => {
  await withServer(async submissionUrl => {
    const url = new URL('/api/station-requests', submissionUrl);
    const send = (body: object) => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal((await send({ name: 'Test Radyo', email: ' listener@example.invalid ', stream_url: 'https://radio.example.invalid', country: 'Turkey', description: 'A new station.' })).status, 201);
    assert.deepEqual(saved, [{ type: 'general', subject: 'Station request: Test Radyo',
      message: 'Station URL: https://radio.example.invalid\nCountry: Turkey\nA new station.', email: 'listener@example.invalid', status: 'open' }]);
    assert.equal((await send({ name: 'Invalid address', email: 'invalid address', stream_url: 'https://radio.example.invalid' })).status, 400);
    assert.equal((await send({ name: 'Test Radyo', stream_url: 'ftp://radio.example.invalid' })).status, 400);
    assert.equal((await send({ name: 'Older client', stream_url: 'https://radio.example.invalid' })).status, 201);
    assert.equal(saved.length, 2);
    assert.equal(saved[1].email, undefined);
  });
});

function submission(overrides: Record<string, string> = {}) {
  const values = {
    name: 'Test Radyo', email: 'broadcaster@example.invalid', stream_url: 'https://radio.example.invalid/live',
    genre: 'Folk', website: '', country: 'Turkey', state: 'Ankara',
    ...overrides,
  };
  const form = new FormData();
  for (const [field, value] of Object.entries(values)) form.append(field, value);
  return form;
}

async function png(width: number) {
  const bytes = await sharp({ create: { width, height: 100, channels: 3, background: '#ff4199' } }).png().toBuffer();
  return new Blob([new Uint8Array(bytes)], { type: 'image/png' });
}

test('persists submitted broadcaster data and normalized logo in the existing review queue', async () => {
  await withServer(async url => {
    const body = submission();
    body.append('logo', await png(300), 'logo.png');
    const response = await fetch(url, { method: 'POST', body });
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { success: true });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(uploaded.length, 1);
    assert.deepEqual(saved, [{
      type: 'general',
      subject: 'Station submission: Test Radyo',
      email: 'broadcaster@example.invalid',
      message: [
        'Stream URL: https://radio.example.invalid/live', 'Genre: Folk', 'Country: Turkey', 'City: Ankara',
        `Logo: https://assets.example.invalid/${uploaded[0]}`,
      ].join('\n'),
      status: 'open',
    }]);
    assert.equal((await fetch(url)).status, 404);
  });
});

test('rejects invalid fields and invalid or oversized logos before saving', async () => {
  await withServer(async url => {
    const invalidFields = await fetch(url, {
      method: 'POST', body: submission({ name: ' ', stream_url: 'ftp://example.invalid' }),
    });
    assert.equal(invalidFields.status, 400);
    assert.deepEqual(Object.keys((await invalidFields.json()).errors).sort(), ['name', 'stream_url']);

    const invalidFiles = [
      await png(301),
      new Blob([new Uint8Array(500_001)], { type: 'image/png' }),
      new Blob(['not a PNG'], { type: 'image/png' }),
    ];
    for (const file of invalidFiles) {
      const body = submission();
      body.append('logo', file, 'logo.png');
      const response = await fetch(url, { method: 'POST', body });
      assert.equal(response.status, 400);
      assert.ok((await response.json()).errors.logo);
    }
    assert.equal(uploaded.length, 0);
    assert.equal(saved.length, 0);
  });
});

test('accepts a submission without a logo and cleans up an uploaded logo when saving fails', async () => {
  await withServer(async url => {
    assert.equal((await fetch(url, { method: 'POST', body: submission() })).status, 201);
    assert.equal(uploaded.length, 0);
    failPersistence = true;
    const body = submission();
    body.append('logo', await png(250), 'logo.png');
    const response = await fetch(url, { method: 'POST', body });
    assert.equal(response.status, 503);
    assert.deepEqual(removed, uploaded);
    assert.equal(removed.length, 1);
    assert.equal(saved.length, 1);
  });
});
