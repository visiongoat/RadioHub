import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { buildCommunityPageSeo } from '@workspace/seo-shared/community-page-seo-templates';
import { URL_TRANSLATIONS } from '@workspace/seo-shared/url-translations';
import { buildLocalizedUrl } from '../src/seo/url-helpers';

const origin = 'https://themegaradio.com';
const pageCache = new Map<string, any>();
const urlMap = new Map(Object.entries(URL_TRANSLATIONS).flatMap(([language, values]) =>
  Object.entries(values).map(([key, value]) => [`${language}:${key}`, value] as [string, string])));
let translations: Record<string, string> = {};
let metadata: Record<string, any> | null = null;
let unexpectedReads = 0;
let publicPoolReads = 0;
mock.module('../src/services/recommendation-pool', { namedExports: {
  getRecommendationPool: async (scope: unknown) => {
    publicPoolReads++;
    assert.deepEqual(scope, { country: null, genres: [] }, 'SSR uses only the anonymous global pool');
    return { stations: [{ _id: 'public-radio', slug: 'public-radio', name: 'Public Radio',
      url: 'https://stream.invalid/live', noIndex: false, isListVisible: true }] };
  },
} });
const forbiddenRead = () => { unexpectedReads++; throw new Error('Community SSR must not read private profiles or a real database'); };
mock.module('../src/postgres-runtime', { namedExports: { getPostgresPool: forbiddenRead } });
mock.module('../src/data/postgres-seo-read-store', { namedExports: { pgSeoCatalog: () => ({
  find: forbiddenRead, findOne: forbiddenRead, count: forbiddenRead, groupCount: forbiddenRead,
}) } });
mock.module('../src/performance-cache', { namedExports: { performanceCache: {
  getPageData: (key: string) => pageCache.get(key),
  setPageData: (key: string, value: any) => pageCache.set(key, value),
  getTranslations: () => translations,
  getUrlTranslations: async () => urlMap,
} } });
mock.module('../src/data/postgres-content-store', { namedExports: { pgSeoMetadata: async () => metadata } });
mock.module('../src/services/home-genre-navigation', { namedExports: { getHomeGenreNavigation: () => undefined } });
mock.module('../src/services/precomputed-genres', { namedExports: { PrecomputedGenresService: {} } });
mock.module('../src/seo/qualified-languages', { namedExports: {
  getCachedQualifiedLanguages: async () => [...ACTIVE_SITEMAP_LANGUAGES],
} });
mock.module('../src/utils/logger', { namedExports: { logger: { log() {}, warn() {}, error() {} } } });
const { SeoRenderer } = await import('../src/seo-renderer');
const renderer = new SeoRenderer();

beforeEach(() => { pageCache.clear(); translations = {}; metadata = null; unexpectedReads = 0; publicPoolReads = 0; });
afterEach(() => assert.equal(unexpectedReads, 0, 'Even swallowed real/private database reads must fail the fixture'));
const decode = (text: string) => text.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const communityH1 = (language: string) => buildCommunityPageSeo('users', language, translations).title
  .split(' \u2014 ')[0].replace(/\s*\|\s*Mega\s+Radio\s*$/i, '').trim();
function renderBody(page: any) {
  return renderer.generateHtmlBody({ pageType: page.pageData.pageType, language: page.language,
    translations: page.translations, seoTags: page.seoTags, cleanPath: page.cleanPath,
    urlTranslations: page.urlTranslations, additionalData: page.pageData.additionalData });
}

for (const language of ACTIVE_SITEMAP_LANGUAGES) {
  test(`${language}: only the community directory root receives its localized community H1`, async () => {
    const path = buildLocalizedUrl('/users', language, undefined, urlMap);
    const page = await renderer.renderStaticPage(path, origin);
    assert.equal(page.pageData.pageType, 'users');
    assert.equal(page.cleanPath, '/users');
    assert.equal(page.seoTags.canonical, origin + path);
    assert.equal(page.seoTags.robots, 'index, follow');
    assert.notEqual(page.seoTags.noIndex, true);
    assert.ok(page.seoTags.hreflangs.some((entry: any) => entry.lang === language && entry.url === origin + path));
    const body = renderBody(page);
    assert.equal((body.match(/<h1\b/g) || []).length, 1);
    assert.equal(decode(/<h1[^>]*>(.*?)<\/h1>/s.exec(body)![1]), communityH1(language));
    assert.doesNotMatch(body, /Mega Radio: Listen to Free Live Radio &amp; Music<\/h1>/);
    assert.match(body, /class="users-intro"/);
    assert.equal(unexpectedReads, 0);
    assert.equal(await renderer.renderStaticPage(path, origin), page, 'cached directory metadata/body are unchanged');
  });

  test(`${language}: personal profile paths remain noindex without reading profile data`, async () => {
    metadata = { noIndex: false };
    for (const cleanPath of ['/users/private-listener', '/users/private-listener/favorites', '/profile/settings',
      '/profile/favorites', '/favorites']) {
      const path = buildLocalizedUrl(cleanPath, language, undefined, urlMap);
      const page = await renderer.renderStaticPage(path, origin);
      assert.equal(page.pageData.pageType, 'utility', path);
      assert.equal(page.seoTags.noIndex, true, path);
      assert.equal(page.seoTags.robots, 'noindex, follow', path);
      assert.deepEqual(page.seoTags.hreflangs, [], path);
      assert.doesNotMatch(renderBody(page), /class="users-intro"/);
    }
    assert.equal(unexpectedReads, 0, 'neither public nor private profile data is fetched by generic SEO rendering');
    assert.equal(publicPoolReads, 0, 'personal pages do not substitute a public list');
  });

  test(`${language}: retired routes never load discovery or advertise a canonical`, async () => {
    metadata = { noIndex: false };
    for (const root of ['/recommendations', '/search']) {
      const path = buildLocalizedUrl(root, language, undefined, urlMap);
      const page = await renderer.renderStaticPage(path, origin);
      assert.equal(page.pageData.pageType, 'retired');
      assert.equal(page.pageData.notFound, true);
      assert.equal(page.seoTags.noIndex, true);
      assert.equal(page.seoTags.canonical, undefined);
      assert.deepEqual(page.seoTags.hreflangs, []);
    }
    assert.equal(unexpectedReads, 0);
    assert.equal(publicPoolReads, 0);
  });
}

test('community H1 uses existing localized community translations and is escaped once', async () => {
  translations = { users_page_title: 'Listeners <&> "Curators" | Mega Radio',
    users_page_description: 'Public community directory description.', hero_worlds_best_radio: 'Wrong homepage heading' };
  const page = await renderer.renderStaticPage('/en/users', origin);
  const body = renderBody(page);
  assert.match(body, /<h1>Listeners &lt;&amp;&gt; &quot;Curators&quot;<\/h1>/);
  assert.doesNotMatch(body, /Wrong homepage heading/);
  assert.equal(unexpectedReads, 0);
});

test('a published community noindex override remains authoritative without affecting public body content', async () => {
  metadata = { noIndex: true, noFollow: true };
  const page = await renderer.renderStaticPage('/en/users', origin);
  assert.equal(page.seoTags.robots, 'noindex, nofollow');
  assert.equal(page.seoTags.noIndex, true);
  assert.deepEqual(page.seoTags.hreflangs, []);
  assert.equal(decode(/<h1[^>]*>(.*?)<\/h1>/s.exec(renderBody(page))![1]), communityH1('en'));
  assert.equal(unexpectedReads, 0);
});

test('localized lobby metadata is limited to the public root, including the Pages preview', async () => {
  const { buildPublicSeoRouteMatchers } = await import('../src/seo/public-route-matchers');
  const { initialCopy, matchManagedPage, pageById } = await import('@workspace/seo-shared/page-editor');
  const { gamesPage } = buildPublicSeoRouteMatchers();
  assert.equal(pageById('games')?.[2], '/games');
  assert.equal(matchManagedPage('/games', 'games'), 'games');
  assert.equal(matchManagedPage('/games/table', 'games'), undefined);
  const titles = new Set<string>();
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    const path = buildLocalizedUrl('/games', language, undefined, urlMap);
    assert.ok(gamesPage.test(path), path);
    assert.ok(!gamesPage.test(path + '/private'));
    const page = await renderer.renderStaticPage(path, origin);
    assert.equal(page.pageData.pageType, 'games', path);
    assert.equal(page.seoTags.canonical, origin + path);
    assert.equal(page.seoTags.robots, 'index, follow');
    assert.equal(page.seoTags.hreflangs.length, ACTIVE_SITEMAP_LANGUAGES.length + 1);
    assert.ok(page.seoTags.hreflangs.some((link: any) => link.url === origin + path));
    const { gameLobbyCopy, gameLobbyKinds } = await import('@workspace/seo-shared/community-page-seo-templates');
    const lobby = gameLobbyCopy(language);
    const body = decode(renderBody(page));
    for (const kind of gameLobbyKinds) {
      assert.ok(body.includes(lobby.names[kind]), path + kind);
      assert.ok(body.includes(lobby.rules[kind]), path + kind);
    }
    assert.ok(body.includes('Mega Frekans'));
    const child = await renderer.renderStaticPage(path + '/private', origin);
    assert.equal(child.seoTags.noIndex, true);
    assert.deepEqual(child.seoTags.hreflangs, []);
    assert.match(page.seoTags.description, /101 Okey/);
    assert.match(page.seoTags.description, /Çanak Okey/);
    assert.ok(decode(renderBody(page)).includes(page.seoTags.description));
    titles.add(page.seoTags.title);
  }
  assert.equal(titles.size, ACTIVE_SITEMAP_LANGUAGES.length);
  const preview = await renderer.renderStaticPage('/tr/oyunlar', origin, undefined, {
    id: 'games', copy: { ...initialCopy, title: 'Okey masaları', twitter: { ...initialCopy.twitter, title: 'Okey ligi' } },
  });
  assert.equal(preview.seoTags.title, 'Okey masaları');
  assert.equal(preview.seoTags.twitterTitle, 'Okey ligi');
  assert.equal(preview.seoTags.robots, 'index, follow');
  assert.equal((await renderer.renderStaticPage('/tr/oyunlar', origin)).seoTags.title, 'Online Okey Oyunları | Mega Radio');
});

test('public platform metadata is distinct across pages and languages, including social previews', async () => {
  const { pageTypes } = await import('@workspace/seo-shared/page-editor');
  const titles = new Set<string>();
  const summaries = new Set<string>();
  const old = 'Free radio from 60,000+ stations in 120+ countries.';
  translations = {
    hero_worlds_best_radio: 'Free Live Radio Online', faq_seo_intro: old, home_page_description: old,
    users_page_intro: old, users_page_features: old, about_mega_radio: 'Free Online Radio Platform',
    contact_page_description: old, terms_page_description: old, privacy_page_description: old,
  };
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    for (const [kind, , path] of pageTypes) {
      if (!['home', 'users', 'games', 'about', 'applications', 'contact', 'privacy', 'terms'].includes(kind)) continue;
      const tags = await renderer.generateEnhancedSeoTags(kind, language, translations, path, origin);
      const { title, description } = tags;
      assert.ok(title && description && title.includes('Mega Radio'), language + path);
      assert.ok(!titles.has(title), title);
      assert.ok(!summaries.has(description), description);
      titles.add(title);
      summaries.add(description);
      assert.doesNotMatch(title + description, /60,000|120\+|Free Live Radio Online|\.\.\.|…|\{\{/);
      assert.match(description, /[.。।]$/u);
      assert.equal(tags.ogTitle, title);
      assert.equal(tags.twitterTitle, title);
      assert.equal(tags.ogDescription, description);
      assert.equal(tags.twitterDescription, description);
      const head = decode(renderer.generateHtmlHead(tags, language, translations, path));
      assert.ok(head.includes('<title>' + title + '</title>'), title);
      assert.ok(head.includes('name="description" content="' + description + '"'), description);
    }
  }
  assert.equal(titles.size, ACTIVE_SITEMAP_LANGUAGES.length * 8);
  assert.doesNotMatch(renderBody(await renderer.renderStaticPage('/tr/kullanicilar', origin)), /60,000/);
});

test('each game has a public page, reciprocal alternates and independent editorial metadata', async () => {
  const { buildPublicSeoRouteMatchers } = await import('../src/seo/public-route-matchers');
  const { gamesPage } = buildPublicSeoRouteMatchers();
  const { gamePaths, gameKindFromPath } = await import('@workspace/seo-shared/game-paths');
  const { initialCopy, matchManagedPage } = await import('@workspace/seo-shared/page-editor');
  const { gameDetailCopy, gameLobbyKinds } = await import('@workspace/seo-shared/community-page-seo-templates');
  for (const language of ACTIVE_SITEMAP_LANGUAGES) {
    const root = buildLocalizedUrl('/games', language, undefined, urlMap);
    const lobby = await renderer.renderStaticPage(root, origin);
    const titles = new Set([lobby.seoTags.title]);
    const descriptions = new Set([lobby.seoTags.description]);
    for (const kind of gameLobbyKinds) {
      const slug = gamePaths[kind];
      const path = buildLocalizedUrl(slug, language, undefined, urlMap);
      const copy = gameDetailCopy(language, kind);
      assert.ok(gamesPage.test(path), path);
      assert.ok(renderBody(lobby).includes('href="' + path + '"'), path);
      const page = await renderer.renderStaticPage(path, origin);
      const tags = page.seoTags;
      assert.equal(gameKindFromPath(page.cleanPath), kind);
      assert.equal(matchManagedPage(page.cleanPath, page.pageData.pageType), 'game-' + kind);
      assert.equal(tags.title, copy.title);
      assert.equal(tags.description, copy.description);
      assert.ok(tags.title.includes(copy.name) && tags.description.includes(copy.name), path);
      assert.ok(tags.description.length <= 160, language + ' ' + tags.description);
      assert.equal(tags.ogTitle, tags.title);
      assert.equal(tags.twitterTitle, tags.title);
      assert.equal(tags.ogDescription, tags.description);
      assert.equal(tags.twitterDescription, tags.description);
      assert.equal(tags.robots, 'index, follow');
      assert.equal(tags.canonical, origin + path);
      assert.equal(tags.ogUrl, tags.canonical);
      assert.equal(tags.hreflangs.length, ACTIVE_SITEMAP_LANGUAGES.length + 1);
      for (const locale of [...ACTIVE_SITEMAP_LANGUAGES, 'x-default']) {
        const target = buildLocalizedUrl(slug, locale === 'x-default' ? 'en' : locale, undefined, urlMap);
        assert.equal(tags.hreflangs.find((link: any) => link.lang === locale)?.url, origin + target, path);
      }
      const html = decode(renderBody(page));
      assert.ok(html.includes('<h1>' + copy.name + '</h1>') && html.includes(copy.tip) && html.includes(copy.rule), path);
      assert.ok(html.includes('href="' + root + '"'));
      titles.add(tags.title);
      descriptions.add(tags.description);
      for (const child of ['/table/123', '/invitation/abc']) {
        assert.ok(!gamesPage.test(path + child));
        const unknown = await renderer.renderStaticPage(path + child, origin);
        assert.equal(unknown.seoTags.noIndex, true);
      }
      const privatePage = await renderer.renderStaticPage(path + '?invite=private-secret', origin);
      assert.equal(privatePage.seoTags.robots, 'noindex, follow');
      assert.equal(privatePage.pageData.seoTags.noIndex, true);
      assert.deepEqual(privatePage.seoTags.hreflangs, []);
      assert.ok(!JSON.stringify(privatePage).includes('private-secret'));
      assert.equal((await renderer.renderStaticPage(path, origin)).seoTags.robots, 'index, follow');
    }
    assert.equal(titles.size, 5);
    assert.equal(descriptions.size, 5);
  }
  const preview = await renderer.renderStaticPage('/tr/oyunlar/101-okey', origin, undefined, {
    id: 'game-101', copy: { ...initialCopy, title: '101 Okey masası' },
  });
  assert.equal(preview.seoTags.title, '101 Okey masası');
  assert.equal((await renderer.renderStaticPage('/tr/oyunlar/101-okey', origin)).seoTags.title, '101 Okey Oyna | Mega Radio');
});

test('a session URL cannot seed public head caches or leak invitation identifiers', async () => {
  for (const root of ['/en/games', '/tr/oyunlar/mega-frekans']) {
    for (const query of ['?tableId=secret42', '?utm_source=social&invitation=secret42', '?room=secret42']) {
      const page = await renderer.renderStaticPage(root + query, origin);
      assert.ok(!JSON.stringify(page).includes('secret42'));
      assert.equal(page.seoTags.noIndex, true);
    }
    assert.equal((await renderer.renderStaticPage(root + '?utm_source=social', origin)).seoTags.robots, 'index, follow');
    assert.equal((await renderer.renderStaticPage(root, origin)).seoTags.robots, 'index, follow');
  }
});
