import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import express from 'express';
import { retiredDiscoveryPage } from '../src/seo/retired-discovery';
import { isRetiredDiscoveryPage } from '@workspace/seo-shared/retired-pages';
import { pageById } from '@workspace/seo-shared/page-editor';
import { URL_TRANSLATIONS } from '@workspace/seo-shared/url-translations';
import { ACTIVE_SITEMAP_LANGUAGES, COUNTRY_TO_LANGUAGE, SEO_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { buildPublicSeoRouteMatchers, decodePublicSeoPath, resolveBareDiscoveryPath } from '../src/seo/public-route-matchers';
import { sendSeoNotFound } from '../src/seo/send-seo-not-found';
import { isKnownSpaShellRoute } from '../src/seo/spa-shell-route';
import { serveStatic } from '../src/serve-static';

const matchers = buildPublicSeoRouteMatchers();
const { retiredFaqPage, ...publishedMatchers } = matchers;
const eligible = (path: string) => Object.values(publishedMatchers).some(matcher => matcher.test(path));

test('public SSR never treats a slug prefix as a slashless locale', () => {
  for (const path of ['/sso', '/foo', '/ensso', '/enabout', '/trgenres', '/en/genresfake', '/genresfake', '/zz', '/zz/about', '/zz/station/real-fm', '/zz/blog']) {
    assert.equal(eligible(path), false, path);
  }
  for (const path of ['/', '/en', '/en/', '/en/about', '/about', '/cs/o', '/o', '/en/genres', '/en/genres/pop', '/genres/pop', '/en/station/real-fm', '/en/stations', '/en/country/germany']) {
    assert.equal(eligible(path), true, path);
  }
});

test('all existing translated public page segments retain SEO eligibility', () => {
  for (const [locale, translations] of Object.entries(URL_TRANSLATIONS)) {
    const prefix = locale.split('-')[0];
    for (const key of ['regions', 'genres', 'about', 'contact', 'privacy-policy', 'stations', 'station', 'terms-and-conditions', 'applications', 'users']) {
      const segment = translations[key];
      if (segment) assert.equal(eligible(`/${prefix}/${segment}`), true, `${locale}:${key}`);
    }
  }
});

test('matches retired FAQ URLs separately from published routes', () => {
  for (const path of ['/faq', '/tr/faq/', '/de/faq', '/en/faq']) {
    assert.equal(retiredFaqPage.test(path), true, path);
    assert.equal(eligible(path), false, path);
    assert.equal(isKnownSpaShellRoute(path), false, path);
  }
  assert.equal(retiredFaqPage.test('/en/station/faq'), false);
});

test('known language and country aliases remain valid, without inventing locales', () => {
  for (const locale of [...SEO_LANGUAGES.filter(language => language.enabled).map(language => language.code), ...Object.keys(COUNTRY_TO_LANGUAGE)]) {
    assert.equal(eligible(`/${locale}/about`), true, locale);
  }
});

test('community SSR covers exact roots in all14 languages, never private descendants', () => {
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    const root = URL_TRANSLATIONS[language]?.users || 'users';
    assert.equal(matchers.usersPage.test(`/${language}/${root}`), true, language);
    assert.equal(eligible(`/${language}/${root}/someone`), false, language);
    assert.equal(eligible(`/${language}/profile/settings`), false, language);
    assert.equal(eligible(`/${language}/favorites`), false, language);
  }
});

test('public discovery is eligible only at exact localized roots, never personal or arbitrary descendants', () => {
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    for (const key of ['trending']) {
      for (const root of new Set([key, URL_TRANSLATIONS[language]?.[key] || key])) {
        for (const prefix of ['', `/${language}`]) {
          const path = `${prefix}/${root}`;
          assert.equal(matchers.discoveryPage.test(path), true, path);
          assert.equal(matchers.discoveryPage.test(`${path}/`), true, path);
          assert.equal(matchers.discoveryPage.test(`${path}/someone`), false, path);
          assert.equal(matchers.discoveryPage.test(`${path}-unknown`), false, path);
        }
      }
    }
    for (const root of ['favorites', URL_TRANSLATIONS[language]?.favorites || 'favorites', 'profile', 'login']) {
      assert.equal(matchers.discoveryPage.test(`/${language}/${root}`), false);
    }
  }
});

test('SSR decoding preserves segment boundaries and ignores query payloads', () => {
  for (const path of ['/en/station%2Freal-fm', '/en/station%5Creal-fm', '/en/station/real%2Ffm', '/en/users%3Fpage=2', '/en/users%23part', '/en/%00about', '/en/%E0%A4%A', '/%65n/about', '/%61bout', '/%2565n/about']) {
    assert.equal(decodePublicSeoPath(path), null, path);
  }
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    const root = URL_TRANSLATIONS[language]?.users || 'users';
    const decoded = decodePublicSeoPath(`/${language}/${encodeURIComponent(root)}`);
    assert.equal(decoded, `/${language}/${root}`);
    assert.equal(matchers.usersPage.test(decoded!), true);
  }
  assert.equal(decodePublicSeoPath('/en/login?token=a%2Fb%23c&return=%2Fen'), '/en/login');
  assert.equal(decodePublicSeoPath('/en/station%252Freal-fm'), '/en/station%2Freal-fm');
  assert.equal(eligible(decodePublicSeoPath('/en/station%252Freal-fm')!), false);
});

test('bare Unicode discovery roots share a single-decode contract with SSR without accepting encoded route boundaries', () => {
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    for (const key of ['trending', 'recommendations', 'favorites']) {
      const root = URL_TRANSLATIONS[language]?.[key] || key;
      for (const path of [`/${root}`, `/${encodeURIComponent(root)}`]) {
        assert.equal(decodePublicSeoPath(path), `/${root}`, path);
        assert.equal(resolveBareDiscoveryPath(path)?.cleanPath, `/${key}`, path);
        assert.equal(matchers.discoveryPage.test(decodePublicSeoPath(path)!), key === 'trending', path);
      }
    }
  }
  for (const path of ['/%65n', '/%61bout', '/%74rending', '/%2Frecommendations',
    '/recommendations%2F', '/%2558', '/%25E6%258E%25A8%25E8%258D%2590',
    '/en/station/public-radio', '/en/station/%E6%8E%A8%E8%8D%90', '/recommendations/unknown']) {
    assert.equal(resolveBareDiscoveryPath(path), undefined, path);
  }
  assert.equal(decodePublicSeoPath('/en/station/%E6%8E%A8%E8%8D%90'), '/en/station/推荐');
});

test('unprefixed translated SPA roots are recognized without another decoding pass', () => {
  for (const language of ['tr', 'de']) {
    for (const key of ['login', 'users', 'profile', 'notifications']) {
      const root = URL_TRANSLATIONS[language]?.[key];
      assert.ok(root, `${language}:${key}`);
      assert.equal(isKnownSpaShellRoute(`/${root}`), true, `${language}:${key}`);
    }
  }
  for (const path of ['/en/station%252Freal-fm', '/en/station%25252Freal-fm']) {
    assert.equal(isKnownSpaShellRoute(path), false, path);
  }
});

test('web SSR uses the tested matchers and unknown SSO probes reach a real404', async () => {
  const source = readFileSync(new URL('../src/index-web.ts', import.meta.url), 'utf8');
  assert.match(source, /\.\.\.buildPublicSeoRouteMatchers\(\)/);
  assert.match(source, /const decodedPath = decodePublicSeoPath\(url\)/);
  assert.match(source, /if \(decodedPath === null\)/);
  assert.match(source, /const cleanUrlForMatching = getRetiredLocaleFromPath\(req.path\)/);
  assert.match(source, /isApplicationsPage \|\| isUsersPage/);
  assert.match(source, /const isDiscoveryPage = SEO_PRECOMPILED_REGEX\.discoveryPage\.test\(cleanUrlForMatching\)/);
  assert.match(source, /const isSeoEligiblePage = [^;]*\bisDiscoveryPage\b/);
  assert.match(source, /req.method !== 'GET' && req.method !== 'HEAD'/);
  const app = express();
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.sendStatus(405);
    if (decodePublicSeoPath(req.originalUrl) === null) return sendSeoNotFound(res, 'Not found');
    next();
  });
  const directory = mkdtempSync(join(tmpdir(), 'public-route-matchers-'));
  writeFileSync(join(directory, 'index.html'), '<!doctype html><title>Mega Radio</title>');
  serveStatic(app, directory);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  try {
    const address = server.address() as { port: number };
    for (const path of ['/sso', '/sso/', '/en/sso', '/zz', '/zz/about', '/en/station%2Freal-fm', '/en/station%5Creal-fm', '/en/station%252Freal-fm', '/en/station%25252Freal-fm', '/%65n/about', '/%61bout', '/%2565n/about']) {
      assert.equal(eligible(path), false, path);
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get('x-robots-tag'), 'noindex, follow', path);
      assert.equal(response.headers.get('cache-control'), 'no-store', path);
      await response.text();
      const head = await fetch(`http://127.0.0.1:${address.port}${path}`, { method: 'HEAD' });
      assert.equal(head.status, 404, path);
      assert.equal(head.headers.get('x-robots-tag'), 'noindex, follow', path);
      assert.equal(await head.text(), '');
    }
    const post = await fetch(`http://127.0.0.1:${address.port}/en/users`, { method: 'POST' });
    assert.equal(post.status, 405);
    await post.text();
    for (const path of ['/en/login?token=a%2Fb', '/en/profile/settings', '/auth/login', '/tv', '/en/tv', '/activate/success']) {
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`);
      assert.equal(response.status, 200, path);
      await response.text();
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(directory, { recursive: true, force: true });
  }
});

test('retired page roots cannot become editable, indexable, or resolve as a SPA shell', async () => {
  for (const key of ['search', 'recommendations']) {
    assert.equal(pageById(key), undefined);
    for (const language of ACTIVE_SITEMAP_LANGUAGES) {
      for (const root of new Set([key, URL_TRANSLATIONS[language]?.[key] || key])) {
        for (const prefix of ['', '/' + language]) {
          const path = prefix + '/' + root;
          assert.equal(eligible(path), false, path);
          assert.equal(isKnownSpaShellRoute(path), false, path);
          assert.equal(isRetiredDiscoveryPage(path + '/?q=rock'), true, path);
          assert.equal(isRetiredDiscoveryPage(prefix + '/' + encodeURIComponent(root)), true, path);
        }
      }
    }
  }
  for (const path of ['/en/genres/search','/tr/istasyon/recommendations','/api/users/search',
    '/api/recommendations/pool','/en/searching','/en/trending','/en/search%2Fmore','/de/%ZZ','/en?next=/search']) {
    assert.equal(isRetiredDiscoveryPage(path), false, path);
  }
  const app = express();
  app.get(/.*/, retiredDiscoveryPage, (_req, res) => res.sendStatus(200));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    for (const url of ['/en/search?q=rock','/recommendations','/tr/tavsiyeler/','/zh/%E6%8E%A8%E8%8D%90']) {
      for (const method of ['GET','HEAD']) {
        const response = await fetch(base + url, { method });
        assert.equal(response.status, 410, url);
        assert.equal(response.headers.get('x-robots-tag'), 'noindex, follow');
        assert.equal(response.headers.get('location'), null);
        await response.text();
      }
    }
    assert.equal((await fetch(base + '/en/station/search')).status, 200);
  } finally { server.close(); }
});

test('retired links keep 410, a usable local home and matching robots on all 14 editions', async () => {
  const { sendJunkGone } = await import('../src/seo/send-junk-gone');
  const app = express();
  app.get(/.*/, retiredDiscoveryPage, (_req, res) => sendJunkGone(res));
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>(resolve => server.once('listening', resolve));
    const base = 'http://127.0.0.1:' + (server.address() as any).port;
    const titles = new Set<string>();
    for (const lang of ACTIVE_SITEMAP_LANGUAGES) {
      for (const route of ['search', 'recommendations', 'station/gone-example']) {
        const url = `${base}/${lang}/${route}?q=untrusted-value`;
        const headers = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };
        const res = await fetch(url, { headers, redirect: 'manual' });
        assert.equal(res.status, 410);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.equal(res.headers.get('x-robots-tag'), 'noindex, follow');
        assert.match(res.headers.get('content-type')!, /^text\/html/);
        const html = await res.text();
        assert.ok(html.includes(`<html lang="${lang}" dir="${lang === 'he' || lang === 'ar' ? 'rtl' : 'ltr'}">`));
        assert.ok(html.includes(`href="/${lang}"`));
        assert.match(html, /<meta name="robots" content="noindex, follow">/);
        assert.match(html, /<meta name="viewport"/);
        assert.match(html, /<h1>[^<]+<\/h1>/);
        titles.add(html.match(/<h1>([^<]+)/)![1]);
        assert.doesNotMatch(html, /canonical|hreflang|<script|untrusted-value/);
        const head = await fetch(url, { method: 'HEAD', headers });
        assert.equal(head.status, 410);
        assert.equal(await head.text(), '');
        assert.equal(head.headers.get('content-length'), res.headers.get('content-length'));
      }
    }
    assert.equal(titles.size, ACTIVE_SITEMAP_LANGUAGES.length);
    assert.equal(await (await fetch(base + '/en/station/gone-example')).text(), '410 Gone');
  } finally { server.close(); }
});
