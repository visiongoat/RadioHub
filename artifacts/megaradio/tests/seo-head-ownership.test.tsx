import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const state = vi.hoisted(() => ({
  location: '/tr/istasyon/test-radio', search: '', language: 'tr',
  englishPath: '', data: new Map<string, unknown>(), options: [] as any[],
}));
let initialGuard: (url: string) => boolean;
vi.mock('wouter', () => ({
  useLocation: () => [state.location, vi.fn()],
  useSearch: () => state.search,
}));
vi.mock('@/hooks/useSeoRouting', () => ({
  useSeoRouting: () => ({ currentLanguage: state.language, englishPath: state.englishPath }),
}));
vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({ language: state.language, t: (_key: string, fallback?: string) => fallback || _key }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({ playStation: vi.fn() }) }));
vi.mock('@/components/ui/station-card', () => ({ default: () => null }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: (options: any) => {
    state.options.push(options);
    return { data: state.data.get(options.queryKey.join('|')) };
  },
}));
vi.mock('@/utils/ssr-seo-head', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/utils/ssr-seo-head')>(),
  preserveInitialSsrHead: (url: string) => initialGuard(url),
}));

import { createInitialSsrHeadGuard } from '../src/utils/ssr-seo-head';
import { SeoPageWrapper } from '../src/components/SeoPageWrapper';
import TrendingStations from '../src/pages/TrendingStations';
import { SeoHead as PageSeoHead } from '../src/components/SeoHead';
import ListStructuredData from '../src/components/seo/ListStructuredData';
import { generateSeoTags, SITEMAP_PRIORITY_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { URL_TRANSLATIONS } from '@workspace/seo-shared/url-translations';

function seedSsr() {
  document.head.innerHTML = `<title>Test Radyo — Canlı Dinle</title>
    <meta name="description" content="İstasyona özel Türkçe açıklama">
    <meta name="robots" content="index, follow">
    <meta property="og:locale" content="tr_TR">
    <meta property="og:image" content="https://themegaradio.com/api/og-image/test-radio">
    <link rel="canonical" data-managed="seo-head" href="https://themegaradio.com/tr/istasyon/test-radio">
    <link rel="alternate" hreflang="tr" href="https://themegaradio.com/tr/istasyon/test-radio">
    <script type="application/ld+json" data-managed="seo-structured-data" data-schema-scope="global" id="global-website">{"@id":"https://themegaradio.com/#website","@type":"WebSite","name":"Mega Radio","inLanguage":"tr"}</script>
    <script type="application/ld+json" data-managed="seo-structured-data" data-schema-scope="page">{"@type":"RadioBroadcastService","name":"Test Radyo"}</script>
    <script type="application/ld+json" id="third-party-schema">{"@type":"Organization","name":"Third party"}</script>`;
  window.__INITIAL_TRANSLATIONS__ = { meta_title: 'Ana Sayfa', meta_description: 'Ana sayfa açıklaması' };
  window.__INITIAL_LANGUAGE__ = 'tr';
}

beforeEach(() => {
  state.location = '/tr/istasyon/test-radio';
  state.search = '';
  state.language = 'tr';
  state.englishPath = '';
  state.data.clear();
  state.options = [];
  seedSsr();
  initialGuard = createInitialSsrHeadGuard(state.location);
  vi.unstubAllGlobals();
});

describe('one owner for the initial SSR head and subsequent navigation', () => {
  it('direct trending routes replace private metadata in all14 locales and restore private noindex on navigation back', () => {
    const view = render(<TrendingStations />);
    for (const language of SITEMAP_PRIORITY_LANGUAGES.universal14) {
      for (const kind of ['favorites', 'trending', 'games', 'recommendations', 'favorites']) {
        const path = `/${language}/${URL_TRANSLATIONS[language]?.[kind] || kind}`;
        const canonical = `https://themegaradio.com${path}`;
        const robots = kind === 'favorites' ? 'noindex, follow' : 'index, follow';
        const hreflangs = kind === 'favorites' ? [] : [{ hreflang: language, url: canonical }];
        state.location = path; state.language = language;
        state.data.set(`/api/seo/page-data|${path}|${language}`, { seoTags: {
          title: `${language}: ${kind}`, canonical, robots, hreflangs,
        } });
        view.rerender(kind === 'trending' ? <TrendingStations /> : <SeoPageWrapper><div /></SeoPageWrapper>);
        expect(document.title).toBe(`${language}: ${kind}`);
        expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
        expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', canonical);
        expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', robots);
        expect(document.querySelectorAll('link[hreflang]')).toHaveLength(hreflangs.length);
      }
    }
  });

  it('trending preserves initial SSR metadata and does not add a second owner inside PlayerWrapper', () => {
    state.location = '/en/trending'; state.language = 'en';
    initialGuard = createInitialSsrHeadGuard(state.location);
    document.title = 'Server trending title';
    const view = render(<TrendingStations />);
    const queries = () => state.options.filter(option => option.queryKey[0] === '/api/seo/page-data');
    expect(queries()).toHaveLength(1);
    expect(queries()[0].enabled).toBe(false);
    expect(document.title).toBe('Server trending title');
    state.options = [];
    view.rerender(<SeoPageWrapper><TrendingStations /></SeoPageWrapper>);
    expect(queries()).toHaveLength(1);
    expect(document.title).toBe('Server trending title');
  });

  it('keeps the shared localized-meta choice through station navigation in all 14 locales', async () => {
    const content = <PageSeoHead pageType="station" stationData={null} />;
    const view = render(<SeoPageWrapper>{content}</SeoPageWrapper>);
    for (const language of SITEMAP_PRIORITY_LANGUAGES.universal14) {
      const englishMeta = 'Fixture Radio: music and local news.';
      const localFull = `${language}: Localized fixture description.`;
      const station = {
        name: 'Fixture Radio', slug: 'fixture-radio', country: 'Germany',
        descriptions: {
          en: { full: 'English fixture description.', meta: englishMeta },
          ...(language === 'en' ? {} : { [language]: { full: localFull, meta: englishMeta } }),
        },
      };
      state.location = `/${language}/station/fixture-radio`; state.language = language;
      const seoTags = generateSeoTags('station', language, {}, '/station/fixture-radio', 'https://themegaradio.com', station);
      state.data.set(`/api/seo/page-data|${state.location}|${language}`, { seoTags });
      view.rerender(<SeoPageWrapper>{content}</SeoPageWrapper>);
      const expected = language === 'en' ? englishMeta : localFull;
      await waitFor(() => expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(expected));
      expect(document.querySelector('meta[name="twitter:description"]')?.getAttribute('content')).toBe(expected);
      // Translation queries and child fallback must not restore English meta.
      state.data.set(`/api/translations|${language}`, { meta_description: englishMeta });
      view.rerender(<SeoPageWrapper><PageSeoHead pageType="station" stationData={null} /></SeoPageWrapper>);
      expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(expected);
    }
  });

  it('keeps the full station summary received during client navigation', async () => {
    const description = 'On this station, listeners can hear interviews, local news and new music. '.repeat(3).trim();
    state.location = '/en/station/fixture-radio';
    state.language = 'en';
    state.data.set('/api/seo/page-data|/en/station/fixture-radio|en', {
      seoTags: { title: 'Fixture Radio', description, ogDescription: description, twitterDescription: description },
    });
    render(<SeoPageWrapper><div /></SeoPageWrapper>);
    for (const selector of ['name="description"', 'property="og:description"', 'name="twitter:description"']) {
      await waitFor(() => expect(document.querySelector('meta[' + selector + ']')?.getAttribute('content')).toBe(description));
    }
  });

  it('preserves station-specific SSR tags with homepage translations and a loading child', async () => {
    const before = document.head.innerHTML;
    render(<SeoPageWrapper><PageSeoHead pageType="station" stationData={null} /><span>Station page</span></SeoPageWrapper>);
    await waitFor(() => expect(document.title).toBe('Test Radyo — Canlı Dinle'));
    expect(document.head.innerHTML).toBe(before);
    expect(state.options.find(option => option.queryKey[0] === '/api/seo/page-data').enabled).toBe(false);
  });

  it('uses current-route server tags after navigation and keeps pagination in the request', () => {
    const view = render(<SeoPageWrapper><span>Page</span></SeoPageWrapper>);
    state.location = '/de/regionen/europe/germany/stations';
    state.language = 'de';
    state.search = 'page=2';
    view.rerender(<SeoPageWrapper><span>Page two loading</span></SeoPageWrapper>);
    expect(document.title).toBe('Test Radyo — Canlı Dinle');
    const fullUrl = `${state.location}?page=2`;
    state.data.set(`/api/seo/page-data|${fullUrl}|de`, { seoTags: {
      title: 'Deutsche Radios — Seite 2', description: 'Deutsche Sender live hören.',
      canonical: `https://themegaradio.com${fullUrl}`, robots: 'index, follow',
      hreflangs: [{ hreflang: 'de', url: `https://themegaradio.com${fullUrl}` }],
    } });
    view.rerender(<SeoPageWrapper><span>Page two ready</span></SeoPageWrapper>);
    expect(document.title).toBe('Deutsche Radios — Seite 2');
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toContain('?page=2');
    expect(document.querySelectorAll('link[hreflang]')).toHaveLength(1);
    expect(state.options.at(-1).queryKey[1]).toBe(fullUrl);
    // Returning to the original URL must refresh its head, not reactivate the
    // initial-response skip after a different route changed the document.
    state.location = '/tr/istasyon/test-radio'; state.search = ''; state.language = 'tr';
    view.rerender(<SeoPageWrapper><span>Back</span></SeoPageWrapper>);
    expect(state.options.at(-1).enabled).toBe(true);
  });

  it('fetches the homepage head when no SSR marker existed; no invented homepage placeholder', () => {
    initialGuard = createInitialSsrHeadGuard(null);
    state.location = '/fr'; state.language = 'fr';
    render(<SeoPageWrapper><span>Homepage</span></SeoPageWrapper>);
    expect(state.options.at(-1).enabled).toBe(true);
    expect(document.title).toBe('Test Radyo — Canlı Dinle');
  });

  it('rejects failed page-data HTTP responses without applying an error payload', async () => {
    initialGuard = createInitialSsrHeadGuard(null);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetchMock);
    render(<SeoPageWrapper><span>Page</span></SeoPageWrapper>);
    const signal = new AbortController().signal;
    await expect(state.options.at(-1).queryFn({ signal })).rejects.toThrow('503');
    expect(fetchMock.mock.calls[0][1].signal).toBe(signal);
    expect(document.title).toBe('Test Radyo — Canlı Dinle');
  });

  it('updates robots on navigation to a noindex page', () => {
    initialGuard = createInitialSsrHeadGuard(null);
    state.location = '/tr/search';
    state.data.set('/api/seo/page-data|/tr/search|tr', { seoTags: {
      title: 'Radyo Ara', description: 'Arama', robots: 'noindex, follow',
    } });
    render(<SeoPageWrapper><span>Search</span></SeoPageWrapper>);
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, follow');
  });

  it('clears station metadata on a confirmed 410 and keeps read outages retryable', async () => {
    const view = render(<SeoPageWrapper><audio data-testid="station-player" /></SeoPageWrapper>);
    const player = view.getByTestId('station-player');
    state.location = '/tr/istasyon/ambiguous-old';
    state.englishPath = '/station/ambiguous-old';
    view.rerender(<SeoPageWrapper><audio data-testid="station-player" /></SeoPageWrapper>);
    const query = state.options.at(-1);
    const signal = new AbortController().signal;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce({ ok:false, status:503 })
      .mockResolvedValueOnce({ ok:false, status:410, json: async () => ({
        seoTags: { title:'410 | MegaRadio', description:'', noIndex:true, robots:'noindex, follow', hreflangs:[] },
      }) }));
    try {
      await expect(query.queryFn({signal})).rejects.toThrow('503');
      state.data.set(query.queryKey.join('|'), await query.queryFn({signal}));
      view.rerender(<SeoPageWrapper><audio data-testid="station-player" /></SeoPageWrapper>);
      expect(document.title).toBe('410 | MegaRadio');
      expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
      expect(document.querySelectorAll('link[rel="canonical"],link[hreflang],script[data-schema-scope="page"]')).toHaveLength(0);
      expect(view.getByTestId('station-player')).toBe(player);
    } finally { vi.unstubAllGlobals(); }
  });

  it('accepts only blog 404 metadata, clears the old head, and restores a valid article head', async () => {
    const view = render(<SeoPageWrapper><audio data-testid="player" /></SeoPageWrapper>);
    const player = view.getByTestId('player');
    state.location = '/en/blog/kral-fm-canli-dinle-sorunlari'; state.language = 'en';
    view.rerender(<SeoPageWrapper><audio data-testid="player" /></SeoPageWrapper>);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({
      seoTags: { title: '404 | MegaRadio', robots: 'noindex, follow', noIndex: true, hreflangs: [] },
    }) }));
    const payload = await state.options.at(-1).queryFn({signal: new AbortController().signal});
    state.data.set(`/api/seo/page-data|${state.location}|en`, payload);
    view.rerender(<SeoPageWrapper><audio data-testid="player" /></SeoPageWrapper>);
    expect(document.title).toBe('404 | MegaRadio');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();
    expect(document.querySelectorAll('link[hreflang], script[data-schema-scope="page"]')).toHaveLength(0);
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
    state.location = '/tr/blog/kral-fm-canli-dinle-sorunlari'; state.language = 'tr';
    state.data.set(`/api/seo/page-data|${state.location}|tr`, {
      seoTags: { title: 'Valid guide', robots: 'index, follow', canonical: `https://themegaradio.com${state.location}`,
        hreflangs: [{hreflang: 'tr', url: `https://themegaradio.com${state.location}`}] },
      structuredData: {global: [], page: [{'@type': 'BlogPosting', headline: 'Valid guide'}]},
    });
    view.rerender(<SeoPageWrapper><audio data-testid="player" /></SeoPageWrapper>);
    expect(document.title).toBe('Valid guide');
    expect(document.querySelectorAll('link[rel="canonical"], link[hreflang]')).toHaveLength(2);
    expect(document.querySelectorAll('script[data-schema-scope="page"]')).toHaveLength(1);
    expect(view.getByTestId('player')).toBe(player);
    expect(document.getElementById('global-website')).not.toBeNull();
  });

  it('does not reinterpret blog 503 or unrelated route 404 as blog absence', async () => {
    initialGuard = createInitialSsrHeadGuard(null);
    state.location = '/en/blog/radio-data-usage'; state.language = 'en';
    const view = render(<SeoPageWrapper><span>Guide</span></SeoPageWrapper>);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: false, status: 503}));
    await expect(state.options.at(-1).queryFn({signal: new AbortController().signal})).rejects.toThrow('503');
    state.location = '/en/about';
    view.rerender(<SeoPageWrapper><span>About</span></SeoPageWrapper>);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ok: false, status: 404}));
    await expect(state.options.at(-1).queryFn({signal: new AbortController().signal})).rejects.toThrow('404');
  });

  it('replaces noindex/canonical/alternates with the current server contract in both navigation directions', () => {
    const view = render(<SeoPageWrapper><PageSeoHead pageType="station" stationData={null} /></SeoPageWrapper>);
    const targets = [
      { path: '/de/sender/station-b', language: 'de', robots: 'noindex, follow', alternates: [] },
      { path: '/en/station/station-c', language: 'en', robots: 'index, follow', alternates: [
        { hreflang: 'en', url: 'https://themegaradio.com/en/station/station-c' },
        { hreflang: 'x-default', url: 'https://themegaradio.com/en/station/station-c' },
      ] },
    ];
    for (const target of targets) {
      state.location = target.path; state.language = target.language;
      state.data.set(`/api/seo/page-data|${target.path}|${target.language}`, { seoTags: {
        title: 'Current station', canonical: `https://themegaradio.com${target.path}`,
        robots: target.robots, hreflangs: target.alternates,
      } });
      view.rerender(<SeoPageWrapper><PageSeoHead pageType="station" stationData={null} /></SeoPageWrapper>);
      expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
      expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute('href', `https://themegaradio.com${target.path}`);
      expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', target.robots);
      expect([...document.querySelectorAll('link[hreflang]')].map(link => ({
        hreflang: link.getAttribute('hreflang'), url: link.getAttribute('href'),
      }))).toEqual(target.alternates);
    }
  });

  it('replaces station A with station B schema and then a listing, preserving global and third-party nodes', () => {
    const globalNode = document.getElementById('global-website');
    const thirdParty = document.getElementById('third-party-schema');
    const content = <><PageSeoHead pageType="station" stationData={null} /><ListStructuredData type="stations" items={[{ _id: 'ignored', slug: 'ignored', name: 'Ignored client list' }]} listName="Client list" /></>;
    const view = render(<SeoPageWrapper>{content}</SeoPageWrapper>);
    state.location = '/de/sender/station-b'; state.language = 'de';
    state.data.set('/api/seo/page-data|/de/sender/station-b|de', {
      seoTags: { title: 'Admin station B title', description: 'Deutsche Senderbeschreibung', canonical: 'https://themegaradio.com/de/sender/station-b' },
      structuredData: {
        global: [{ '@id': 'https://themegaradio.com/#website', '@type': 'WebSite', name: 'Mega Radio', inLanguage: 'de' }],
        page: [{ '@type': 'RadioBroadcastService', name: 'Station B', inLanguage: 'de' }],
      },
    });
    view.rerender(<SeoPageWrapper>{content}</SeoPageWrapper>);
    const pageNodes = () => [...document.querySelectorAll('script[data-schema-scope="page"]')].map(script => JSON.parse(script.textContent || '{}'));
    expect(pageNodes()).toEqual([{ '@type': 'RadioBroadcastService', name: 'Station B', inLanguage: 'de' }]);
    expect(document.getElementById('global-website')).toBe(globalNode);
    expect(JSON.parse(globalNode?.textContent || '{}').inLanguage).toBe('de');
    expect(document.getElementById('third-party-schema')).toBe(thirdParty);
    // A later translation response must not let the child fallback component
    // overwrite authoritative admin metadata or install another JSON-LD list.
    state.data.set('/api/translations|de', { meta_title: 'Wrong homepage title' });
    view.rerender(<SeoPageWrapper>{<><PageSeoHead pageType="station" stationData={null} /><span>Data loaded</span></>}</SeoPageWrapper>);
    expect(document.title).toBe('Admin station B title');
    expect(pageNodes()).toHaveLength(1);
    state.location = '/de/genres';
    state.data.set('/api/seo/page-data|/de/genres|de', {
      seoTags: { title: 'Musikgenres', description: 'Sender nach Genre' },
      structuredData: { global: [], page: [{ '@type': 'CollectionPage', name: 'Musikgenres' }] },
    });
    view.rerender(<SeoPageWrapper><span>Genres</span></SeoPageWrapper>);
    expect(pageNodes()).toEqual([{ '@type': 'CollectionPage', name: 'Musikgenres' }]);
    expect(document.getElementById('global-website')).toBe(globalNode);
  });

  it('does not leave the previous station schema on a failed or aborted navigation', async () => {
    const view = render(<SeoPageWrapper><span>Station A</span></SeoPageWrapper>);
    state.location = '/tr/istasyon/station-b';
    view.rerender(<SeoPageWrapper><span>Station B loading</span></SeoPageWrapper>);
    expect(document.querySelectorAll('script[data-schema-scope="page"]')).toHaveLength(0);
    expect(document.getElementById('global-website')).not.toBeNull();
    const controller = new AbortController(); controller.abort();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('Aborted', 'AbortError')));
    await expect(state.options.at(-1).queryFn({ signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(document.querySelectorAll('script[data-schema-scope="page"]')).toHaveLength(0);
  });

  it('country and region pages no longer race the centralized head with English metadata', () => {
    for (const file of ['CountryCitiesPage.tsx', 'RegionStationsPage.tsx']) {
      const source = readFileSync(path.resolve('src/pages', file), 'utf8');
      expect(source).not.toContain('document.title =');
      expect(source).not.toContain("window.location.href.split('?')[0]");
    }
  });

  it('the initial guard does not reactivate on back navigation or ignore query changes', () => {
    const guard = createInitialSsrHeadGuard('/en/stations?page=2');
    expect(guard('/en/stations?page=2')).toBe(true);
    expect(guard('/en/stations?page=3')).toBe(false);
    expect(guard('/en/stations?page=2')).toBe(false);
  });
});
