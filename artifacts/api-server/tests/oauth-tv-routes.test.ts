import { after, before, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import express from 'express';
import session from 'express-session';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const user = { _id: '507f1f77bcf86cd799439011', email: 'oauth-test@example.test', role: 'user', appleId: 'apple-fixture' };
const noop = async () => undefined;
const cache = { get: noop, set: noop, del: noop, clearByPattern: noop };
mock.module('../src/cache', { defaultExport: cache, namedExports: { CacheKeys: { userSocial: () => 'fixture' } } });
mock.module('../src/postgres-runtime', { namedExports: { getPostgresPool: () => { throw new Error('No database allowed in OAuth route tests'); } } });
mock.module('../src/utils/logger', { namedExports: { logger: { log() {}, error() {}, warn() {} } } });
mock.module('../src/auth/auth-event-logger', { namedExports: { logAuthEvent: noop } });
mock.module('../src/data/postgres-api-access-store', { namedExports: { pgListAuthEvents: noop } });
mock.module('../src/data/auth-token-store', { namedExports: { deleteUserAuthTokens: noop, findActiveAuthToken: noop, revokeAuthToken: noop } });
mock.module('../src/data/postgres-user-store', { namedExports: {
  userStore: 'postgres', newPublicUserId: () => user._id,
  pgCreateUser: noop, pgDeleteUser: noop, pgFindUserByEmail: noop, pgFindUserById: noop,
  pgFindUserByIdentity: async () => ({ ...user }), pgFindUserByResetToken: noop, pgResetUserPassword: noop,
  pgListUsers: noop, pgRecentUserActivity: noop, pgUpdateUser: noop, pgUserManagementDetail: noop,
  pgUserManagementStats: noop, pgUserSocialByEmail: noop, pgUserFollowState: noop, pgUserSlugExists: noop,
} });
mock.module('../src/services/user-engagement-service', { namedExports: { engagementStore: 'postgres', UserEngagementService: class {} } });
mock.module('../src/services/community-profiles', { namedExports: { invalidateCommunityProfiles: noop } });
mock.module('../src/data/postgres-engagement-store', { namedExports: { pgCommunityCardDetails: noop, pgFollowPage: noop, pgIsFollowing: noop, pgVisibleUserFavoriteCount: noop } });
mock.module('../src/data/postgres-notification-store', { namedExports: { notificationStore: 'postgres', pgCreateNotification: noop } });
mock.module('jose', { namedExports: { createRemoteJWKSet: () => ({}), jwtVerify: async (token: string) => ({
  payload: { sub: 'apple-fixture', email: user.email, nonce: token.split(':')[1] },
}) } });

const oldFrontend = process.env.FRONTEND_URL;
const oldSecret = process.env.SESSION_SECRET;
const oldCallback = process.env.GOOGLE_CALLBACK_URL;
const site = 'https://themegaradio.com';
const secret = 'fixture-oauth-state-secret';
let mode: 'success' | 'cancel' | 'error' = 'success';
let tokenFailure = false;
let lastSession: any;
let server: Server;
let base: string;
before(async () => {
  process.env.FRONTEND_URL = site;
  process.env.SESSION_SECRET = secret;
  const { registerUserAuthRoutes } = await import('../src/routes/user-auth-routes');
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  const browserSession = session({ secret, resave: false, saveUninitialized: false, cookie: { sameSite: 'lax' } });
  app.use((req: any, _res, next) => {
    if (req.headers['x-fixture-browser']) return browserSession(req, _res, () => {
      req.login = (_user: any, done: any) => req.session.regenerate(done);
      next();
    });
    req.session = lastSession = {
      oauthReturnTo: req.headers['x-fixture-return'], oauthReturnLang: 'de', appleOAuthState: 'valid-state',
      save: (done: any) => done(), destroy: (done: any) => done(),
    };
    req.login = (_user: any, done: any) => done();
    next();
  });
  app.get('/fixture/session', (req, res) => res.json({ userId: req.session.user?.userId || null }));
  const auth = (_req: any, _res: any, next: any) => next();
  registerUserAuthRoutes(app, {
    requireAuth: auth, requireAdmin: auth,
    generateAuthToken: async () => { if (tokenFailure) throw new Error('fixture token failure'); return 'fixture-token'; },
    getSocialAuthStatus: () => ({ google: true, apple: true }),
    passport: { authenticate: (_provider: string, options: any, callback: any) => async (req: any, res: any) => {
      if (!callback) {
        return options.state?.startsWith('web.')
          ? res.redirect('https://accounts.example/authorize?state=' + options.state)
          : res.status(200).end();
      }
      await callback(mode === 'error' ? new Error('fixture provider error') : null, mode === 'success' ? user : null);
    } },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server?.closeAllConnections();
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  if (oldFrontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = oldFrontend;
  if (oldSecret === undefined) delete process.env.SESSION_SECRET; else process.env.SESSION_SECRET = oldSecret;
  if (oldCallback === undefined) delete process.env.GOOGLE_CALLBACK_URL; else process.env.GOOGLE_CALLBACK_URL = oldCallback;
});
beforeEach(() => {
  mode = 'success'; tokenFailure = false;
  process.env.FRONTEND_URL = site;
  delete process.env.GOOGLE_CALLBACK_URL;
});
async function request(path: string, returnTo?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET', redirect: 'manual',
    headers: { 'content-type': 'application/json', ...(returnTo ? { 'x-fixture-return': returnTo } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { res, url: new URL(res.headers.get('location') || '/', site) };
}

test('callback diagnostics use the configured OAuth target rather than incoming proxy hosts', async () => {
  for (const callback of [undefined, 'https://api.example/api/auth/google/callback']) {
    if (callback) process.env.GOOGLE_CALLBACK_URL = callback; else delete process.env.GOOGLE_CALLBACK_URL;
    const response = await fetch(`${base}/api/auth/debug/callback-url`, { headers: { 'x-forwarded-host': 'untrusted.example' } });
    assert.equal(response.status, 200);
    const data = await response.json();
    const expected = new URL(callback || `${site}/api/auth/google/callback`);
    assert.equal(data.callbackUrl, expected.href);
    assert.equal(data.currentDomain, expected.origin);
    assert.deepEqual(data.allDomains, [expected.host]);
  }
});

test('real Google and Apple entry routes reject an external-looking returnTo before session storage', async () => {
  await request('/api/auth/google?returnTo=' + encodeURIComponent('/\\outside.example'));
  assert.equal(lastSession.oauthReturnTo, undefined);
  await request('/api/auth/apple?returnTo=' + encodeURIComponent('/%5Coutside.example'));
  assert.equal(lastSession.oauthReturnTo, undefined);
});

test('real Google cancellation/error routes preserve the TV pairing target for retry', async () => {
  for (const scenario of ['cancel', 'error'] as const) {
    mode = scenario;
    const { res, url } = await request('/api/auth/google/callback', '/tr/tv?code=123456');
    assert.equal(res.status, 302);
    assert.equal(url.pathname, '/tr/login');
    assert.equal(url.searchParams.get('returnTo'), '/tr/tv?code=123456');
    assert.equal(url.searchParams.has('auth_token'), false);
  }
});

test('Google cancelled sign-in still recovers the TV destination from signed state without a session return path', async () => {
  mode = 'cancel';
  const payload = Buffer.from(JSON.stringify({ r: '/en/tv?code=654321' })).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url').slice(0, 16);
  const { url } = await request(`/api/auth/google/callback?state=${payload}.${signature}`);
  assert.equal(url.pathname, '/en/login');
  assert.equal(url.searchParams.get('returnTo'), '/en/tv?code=654321');
});

test('real Google success and cookie-session fallback both retain code and locale', async () => {
  for (const failing of [false, true]) {
    tokenFailure = failing;
    const { res, url } = await request('/api/auth/google/callback', '/de/tv?code=123456');
    assert.equal(res.status, 302);
    assert.equal(url.pathname, '/de/tv');
    assert.equal(url.searchParams.get('code'), '123456');
    assert.equal(url.searchParams.get(failing ? 'success' : 'auth_token'), failing ? 'google_login' : 'fixture-token');
  }
});

test('real Apple cancel/state-error/token-error routes all retain a reachable TV login', async () => {
  for (const body of [{ error: 'user_cancelled_authorize' }, { id_token: 'fake', state: 'wrong' }, { id_token: 'fake', state: 'valid-state' }]) {
    tokenFailure = 'id_token' in body && body.state === 'valid-state';
    const { res, url } = await request('/api/auth/apple/callback', '/fr/tv?code=123456', body);
    assert.equal(res.status, 302);
    assert.equal(url.pathname, '/fr/login');
    assert.equal(url.searchParams.get('returnTo'), '/fr/tv?code=123456');
    assert.equal(url.searchParams.has('auth_token'), false);
  }
});

test('real token redirects from both providers cannot escape origin through a legacy session return path', async () => {
  for (const path of ['/api/auth/google/callback', '/api/auth/apple/callback']) {
    const { res, url } = await request(path, '/\\outside.example', path.includes('apple') ? { id_token: 'fake', state: 'valid-state' } : undefined);
    assert.equal(res.status, 302);
    assert.equal(url.origin, site);
    assert.equal(url.pathname, '/de/');
    assert.equal(url.searchParams.get('auth_token'), 'fixture-token');
  }
});

async function browser(path: string, cookie?: string, form?: Record<string, string>) {
  return fetch(base + path, {
    method: form ? 'POST' : 'GET',
    redirect: 'manual',
    headers: {
      'x-fixture-browser': '1',
      ...(cookie && { cookie }),
      ...(form && { 'content-type': 'application/x-www-form-urlencoded' }),
    },
    body: form ? new URLSearchParams(form) : undefined,
  });
}

test('browser Google verifies state and establishes a web cookie before navigating to the original page', async () => {
  const start = await browser('/api/auth/google?surface=web&returnTo=' + encodeURIComponent('/tr/istasyon/metro?x=1&y=2#player'));
  const state = new URL(start.headers.get('location')!).searchParams.get('state')!;
  const cookie = start.headers.get('set-cookie')!.split(';')[0];
  const callback = '/api/auth/google/callback?code=fixture&state=' + state;
  assert.equal((await browser(callback)).status, 303);
  assert.equal((await browser(callback.replace(/.$/, state.endsWith('A') ? 'B' : 'A'), cookie)).status, 303);
  const complete = await browser(callback, cookie);
  assert.equal(complete.status, 200);
  const html = await complete.text();
  assert.match(html, /href="\/tr\/istasyon\/metro\?x=1&amp;y=2#player"/);
  assert.doesNotMatch(html, /auth_token|fixture-token/);
  assert.match(complete.headers.get('cache-control')!, /no-store/);
  const sessionCookie = complete.headers.get('set-cookie')!;
  assert.match(sessionCookie, /HttpOnly; SameSite=Lax/);
  assert.notEqual(sessionCookie.split(';')[0], cookie);
  assert.deepEqual(await (await browser('/fixture/session', sessionCookie.split(';')[0])).json(), { userId: user._id });
  assert.equal((await browser(callback, sessionCookie.split(';')[0])).status, 303);
});

test('Apple retries a cross-site form once, then requires the initiating browser and provider nonce', async () => {
  const start = await browser('/api/auth/apple?surface=web&returnTo=%2Ftr');
  const params = new URL(start.headers.get('location')!).searchParams;
  const state = params.get('state')!;
  assert.equal(params.get('nonce'), state);
  assert.equal(params.get('response_mode'), 'form_post');
  const cookie = start.headers.get('set-cookie')!.split(';')[0];
  const form = { state, id_token: 'fixture:' + state };
  const bridge = await browser('/api/auth/apple/callback', undefined, form);
  assert.equal(bridge.status, 200);
  assert.match(await bridge.text(), /name="browser_retry" value="1"/);
  assert.match(bridge.headers.get('content-security-policy')!, /form-action 'self'/);
  const noSession = await browser('/api/auth/apple/callback', undefined, { ...form, browser_retry: '1' });
  assert.equal(noSession.status, 303);
  assert.match(noSession.headers.get('location')!, /apple_auth_failed/);
  const complete = await browser('/api/auth/apple/callback', cookie, { ...form, browser_retry: '1' });
  assert.equal(complete.status, 200);
  assert.match(await complete.text(), /href="\/tr"/);
  assert.deepEqual(await (await browser('/fixture/session', complete.headers.get('set-cookie')!.split(';')[0])).json(), { userId: user._id });

  const another = await browser('/api/auth/apple?surface=web&returnTo=%2Ftr');
  const newState = new URL(another.headers.get('location')!).searchParams.get('state')!;
  const wrongNonce = await browser('/api/auth/apple/callback', another.headers.get('set-cookie')!.split(';')[0], {
    state: newState, id_token: 'fixture:other_nonce',
  });
  assert.equal(wrongNonce.status, 303);
  assert.match(wrongNonce.headers.get('location')!, /apple_auth_failed/);
});
