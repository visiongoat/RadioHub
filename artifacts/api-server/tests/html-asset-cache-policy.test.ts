import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { HTML_CACHE_CONTROL, serveStatic } from '../src/serve-static';
import { redirectToAppDownload } from '../src/routes/app-download-redirect';
import { markSeoTemporarilyUnavailable } from '../src/seo/temporary-unavailable';

let fixtureDirectory: string;
let server: Server;
let baseUrl: string;
const immutable = 'public, max-age=31536000, immutable';

before(async () => {
  fixtureDirectory = await mkdtemp(path.join(os.tmpdir(), 'radiohub-static-cache-'));
  await mkdir(path.join(fixtureDirectory, 'assets'));
  await writeFile(path.join(fixtureDirectory, 'index.html'), '<!doctype html><html><body><main>Current application shell</main></body></html>');
  await writeFile(path.join(fixtureDirectory, 'assets', 'current-AbCd1234.js'), 'console.log("current build");');
  await writeFile(path.join(fixtureDirectory, 'assets', 'current-AbCd1234.css'), 'body { color: white; }');
  const app = express();
  app.use((req, res, next) => {
    if (req.path.startsWith('/assets/')) {
      // Production index-web applies this before static lookup. Missing
      // chunks must explicitly remove it; existing chunks must retain it.
      res.set('Cache-Control', immutable);
      res.set('Expires', new Date(Date.now() + 31536000 * 1000).toUTCString());
    }
    if (req.path === '/temporary-failure') markSeoTemporarilyUnavailable(res);
    if (req.path === '/profile') res.set('Cache-Control', 'no-store');
    next();
  });
  app.get('/sitemap-index.xml', (_req, res) => res.type('application/xml').send('<sitemapindex/>'));
  app.get('/app', redirectToAppDownload);
  serveStatic(app, fixtureDirectory);
  server = await new Promise<Server>(resolve => {
    const value = app.listen(0, '127.0.0.1', () => resolve(value));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  if (fixtureDirectory) {
    const resolved = path.resolve(fixtureDirectory);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.match(path.basename(resolved), /^radiohub-static-cache-[a-z0-9]+$/i);
    await rm(resolved, { recursive: true, force: true });
  }
});

for (const pathname of ['/', '/index.html', '/en', '/tr/istasyon/example', '/admin/dashboard']) {
  test(`successful HTML requires browser/CDN revalidation: ${pathname}`, async () => {
    const response = await fetch(baseUrl + pathname);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /text\/html/);
    assert.equal(response.headers.get('cache-control'), HTML_CACHE_CONTROL);
    assert.ok(response.headers.get('etag'), 'retains conditional validation support');
  });
}

test('HTML conditional requests can reuse the current representation via 304', async () => {
  const first = await fetch(baseUrl + '/en');
  const etag = first.headers.get('etag');
  assert.ok(etag);
  await first.text();
  // Node fetch otherwise adds Cache-Control:no-cache to explicit conditional
  // requests, which deliberately forces Express to return a full response.
  const second = await fetch(baseUrl + '/en', { headers: { 'If-None-Match': etag, 'Cache-Control': 'max-age=0' } });
  assert.equal(second.status, 304);
  assert.equal(second.headers.get('cache-control'), HTML_CACHE_CONTROL);
});

for (const asset of ['current-AbCd1234.js', 'current-AbCd1234.css']) {
  test(`existing hashed asset keeps its immutable policy: ${asset}`, async () => {
    const response = await fetch(baseUrl + '/assets/' + asset);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), immutable);
    assert.doesNotMatch(response.headers.get('content-type') || '', /text\/html/);
  });
}

for (const asset of ['removed-OldHash.js', 'removed-OldHash.css', 'removed-OldHash.js?v=old']) {
  test(`missing build asset returns uncached 404, never the SPA: ${asset}`, async () => {
    const response = await fetch(baseUrl + '/assets/' + asset);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('expires'), null);
    assert.match(response.headers.get('content-type') || '', /text\/plain/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(await response.text(), 'Not found');
  });
}

for (const sitemap of ['/news-sitemap.xml', '/page-sitemap.xml', '/post-sitemap.xml', '/sitemap_index.xml', '/sitemap1.xml', '/de/sitemap-missing.xml?probe=1']) {
  test(`unknown sitemap never returns a successful HTML shell: ${sitemap}`, async () => {
    const response = await fetch(baseUrl + sitemap);
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.match(response.headers.get('content-type') || '', /text\/plain/);
    assert.equal(await response.text(), 'Sitemap not found');
  });
}

test('registered XML sitemap routes are not intercepted by the fallback', async () => {
  const response = await fetch(baseUrl + '/sitemap-index.xml');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /application\/xml/);
  assert.equal(await response.text(), '<sitemapindex/>');
});

test('HEAD on a missing chunk returns the same uncached 404 without a body', async () => {
  const response = await fetch(baseUrl + '/assets/removed-OldHash.js', { method: 'HEAD' });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), '');
});

test('temporary failure status and strict no-store policies survive SPA fallback', async () => {
  const failure = await fetch(baseUrl + '/temporary-failure');
  assert.equal(failure.status, 503);
  assert.equal(failure.headers.get('cache-control'), 'no-store');
  assert.equal(failure.headers.get('retry-after'), '60');
  const privateShell = await fetch(baseUrl + '/profile');
  assert.equal(privateShell.status, 200);
  assert.equal(privateShell.headers.get('cache-control'), 'no-store');
});

test('invented page families are real uncached404s for browsers, crawlers and HEAD', async () => {
  for (const pathname of ['/en/not-a-real-page', '/not-a-real-page', '/tr/boyle-bir-sayfa-yok', '/mcp', '/en/applications/unknown', '/tr/uygulamalar/unknown']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await fetch(baseUrl + pathname, { method, headers: { 'User-Agent': method === 'HEAD' ? 'Googlebot' : 'Mozilla/5.0' } });
      assert.equal(response.status, 404, `${method} ${pathname}`);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, follow');
      if (method === 'HEAD') assert.equal(await response.text(), '');
    }
  }
});

test('translated profile, auth, TV and developer flows retain their SPA responses', async () => {
  for (const pathname of ['/tr/profil/mesajlar/example', '/de/profil/einstellungen', '/auth/callback', '/activate/ABCD', '/premium/success', '/api-docs/stations', '/api-user', '/cast-receiver']) {
    assert.equal((await fetch(baseUrl + pathname)).status, 200, pathname);
  }
});

test('both production SSR response branches use the same HTML policy', async () => {
  const source = await readFile(path.resolve(import.meta.dirname, '../src/index-web.ts'), 'utf8');
  assert.match(source, /'Cache-Control': HTML_CACHE_CONTROL,[\s\S]*?'X-SEO-Cache': 'HIT'/);
  assert.match(source, /'Cache-Control': \(stationNotFound \|\| stationDbError\)[\s\S]*?\? 'no-store'[\s\S]*?: HTML_CACHE_CONTROL,[\s\S]*?'X-SEO-Cache': 'MISS'/);
  assert.doesNotMatch(source, /s-maxage=86400, stale-while-revalidate=3600/);
});

test('the app link redirects per device and cannot cache a device-specific destination', async () => {
  const apple = 'https://apps.apple.com/app/id6759302561';
  const android = 'https://play.google.com/store/apps/details?id=com.megaradio';
  const cases = [
    { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile/15E148 Instagram' }, expected: apple },
    { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Mobile/15E148 Safari/604.1' }, expected: apple },
    { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Instagram' }, expected: android },
    { headers: { 'Sec-CH-UA-Platform': '"Android"' }, expected: android, method: 'HEAD' },
    { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', 'Accept-Language': 'tr-TR,de;q=0.8' }, expected: '/tr/uygulamalar' },
    { headers: { 'User-Agent': 'facebookexternalhit/1.1', 'Accept-Language': 'nl-NL' }, expected: '/en/applications' },
  ] satisfies Array<{ headers: Record<string, string>; expected: string; method?: string }>;

  for (const { headers, expected, method } of cases) {
    const response = await fetch(baseUrl + '/app/?next=https://example.invalid/', { headers, method, redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), expected);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const vary = response.headers.get('vary')?.toLowerCase().split(/,\s*/);
    for (const key of ['user-agent', 'sec-ch-ua-platform', 'accept-language']) assert.ok(vary?.includes(key));
    if (method === 'HEAD') assert.equal(await response.text(), '');
  }
});
