import { after, before, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ACTIVE_SITEMAP_LANGUAGES, SEO_LANGUAGES } from '@workspace/seo-shared/seo-config';

let server: Server;
let baseUrl: string;
before(async () => {
  mock.module('../src/performance-cache', { namedExports: {
    performanceCache: { getUrlTranslations: async () => new Map() },
  } });
  mock.module('../src/seo/slug-existence', { namedExports: {
    getCanonicalStationSlug: () => null, getRedirectableStationSlug: () => null, isSlugExistenceReady: () => false,
  } });
  const { urlRedirectMiddleware } = await import('../src/url-redirect-middleware');
  const app = express();
  app.use(urlRedirectMiddleware);
  app.use((_req, res) => { res.status(204).end(); });
  server = await new Promise<Server>(resolve => {
    const value = app.listen(0, '127.0.0.1', () => resolve(value));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => {
  server?.closeAllConnections();
  if (server) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  mock.restoreAll();
});

for (const [accept, cookie, target] of [
  ['de-AT,de;q=0.9,en;q=0.8', '', 'de'],
  ['de-DE,de;q=0.9', '', 'de'],
  ['de-AT', 'preferredLanguage=tr', 'tr'],
  ['de-AT', 'preferredLanguage=en', 'en'],
  ['en-US', 'preferredLanguage=de', 'de'],
  ['zz-ZZ,de-DE;q=0.8,en;q=0.2', '', 'de'],
  ['en;q=0.3,de-AT;q=0.9', '', 'de'],
  ['de;q=0,en;q=0.5', '', 'en'],
  ['zz-ZZ', '', 'en'],
  ['de-DE', 'notpreferredLanguage=tr; preferredLanguage=invalid', 'de'],
  ['de-DE', 'preferredLanguage=trailing', 'de'],
  ['am', '', 'en'],
  ['am-ET,af-ZA;q=0.9,de-AT;q=0.8', '', 'de'],
  ['am;q=1,de;q=0,en;q=0.5', 'preferredLanguage=af', 'en'],
  ['am', 'preferredLanguage=de', 'de'],
  ['de-DE', 'preferredLanguage=am', 'de'],
  ['de-DE', 'preferredLanguage=%61%66', 'de'],
  ['de-DE', 'preferredLanguage=%E0%A4%A', 'de'],
  ['*', '', 'en'],
  ['', '', 'en'],
  ...ACTIVE_SITEMAP_LANGUAGES.map(language => [language, '', language]),
]) {
  test(`root selects ${target} for ${accept} / ${cookie || 'no cookie'}, independent of IP country`, async () => {
    const response = await fetch(baseUrl + '/?utm_source=iphone%26test', {
      redirect: 'manual', headers: { 'accept-language': accept, cookie, 'cf-ipcountry': 'US' },
    });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), `/${target}?utm_source=iphone%26test`);
    assert.match(response.headers.get('cache-control') || '', /private/);
    assert.match(response.headers.get('cache-control') || '', /no-store/);
    assert.match(response.headers.get('vary') || '', /Cookie/i);
    assert.match(response.headers.get('vary') || '', /Accept-Language/i);
    assert.match(response.headers.get('vary') || '', /User-Agent/i);
  });
}

for (const path of SEO_LANGUAGES.filter(language => language.enabled).map(language => `/${language.code}`)) {
  test(`explicit ${path} never follows a saved/device/IP language`, async () => {
    const response = await fetch(baseUrl + path, { redirect: 'manual', headers: {
      cookie: 'preferredLanguage=de', 'accept-language': 'de-AT', 'cf-ipcountry': 'US',
    } });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('location'), null);
  });
}

test('bare content canonicalization remains deterministic English', async () => {
  const response = await fetch(baseUrl + '/station/example', { redirect: 'manual', headers: {
    cookie: 'preferredLanguage=de', 'accept-language': 'de-AT',
  } });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('location'), '/en/station/example');
});

test('bot root remains deterministic and cannot poison a user redirect cache', async () => {
  const response = await fetch(baseUrl + '/?utm_source=gsc%26test', { redirect: 'manual', headers: {
    'user-agent': 'Googlebot', 'accept-language': 'am-ET', cookie: 'preferredLanguage=tr',
  } });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('location'), '/en?utm_source=gsc%26test');
  assert.match(response.headers.get('cache-control') || '', /private/);
  assert.match(response.headers.get('cache-control') || '', /no-store/);
  assert.match(response.headers.get('vary') || '', /Cookie/i);
  assert.match(response.headers.get('vary') || '', /Accept-Language/i);
  assert.match(response.headers.get('vary') || '', /User-Agent/i);
});

test('explicit legacy lang query remains URL canonicalization, not automatic preference', async () => {
  const response = await fetch(baseUrl + '/en?lang=am&utm_source=test', { redirect: 'manual', headers: {
    cookie: 'preferredLanguage=de', 'accept-language': 'de-AT',
  } });
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('location'), '/am?utm_source=test');
});

test('admin deep links preserve the template locale, station and preview on reload', async () => {
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    for (const key of ['lang', 'locale']) {
      const url = baseUrl + '/admin/pages/station?' + key + '=' + language + '&preview=1&sample=kral-fm';
      const response = await fetch(url, { redirect: 'manual' });
      assert.equal(response.status, 204, url);
      assert.equal(response.headers.get('location'), null);
    }
  }
  const station = await fetch(baseUrl + '/station/kral-fm?lang=tr', { redirect: 'manual' });
  assert.equal(station.status, 301);
  assert.match(station.headers.get('location')!, /^\/tr\/(?:station|istasyon)\/kral-fm$/);
});
