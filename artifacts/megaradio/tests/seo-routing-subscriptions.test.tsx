import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useSeoRouting } from '../src/hooks/useSeoRouting';
import { TranslationProvider, useTranslation } from '../src/hooks/useTranslation';
import { prefetchNavigationTranslations } from '../src/lib/translation-navigation-prefetch';
import { setDatabaseUrlTranslations, URL_TRANSLATIONS } from '@workspace/seo-shared/url-translations';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';

let client: QueryClient;
let routing: ReturnType<typeof useSeoRouting>;
let renderedLocales: string[];
const fetchDictionary = vi.fn();
function RoutingConsumer({ index }: { index: number }) {
  const value = useSeoRouting(); routing = value;
  renderedLocales[index] = value.currentLanguage;
  return <a href={value.getLocalizedUrl('/radios')}>Radios</a>;
}
function TranslationConsumer() { const { t } = useTranslation(); return <p>{t('hello')}</p>; }
function mount(count = 100, translated = false) {
  return render(<QueryClientProvider client={client}>
    {translated && <TranslationProvider><TranslationConsumer /></TranslationProvider>}
    {Array.from({ length: count }, (_, index) => <RoutingConsumer index={index} key={index} />)}
  </QueryClientProvider>);
}
const observerCount = () => client.getQueryCache().getAll().reduce((total, query) => total + query.getObserversCount(), 0);

beforeEach(async () => {
  await Promise.resolve();
  window.history.replaceState({}, '', '/de');
  localStorage.clear(); document.cookie = 'preferredLanguage=; max-age=0; path=/';
  window.__INITIAL_LANGUAGE__ = 'de'; window.__INITIAL_TRANSLATIONS__ = { hello: 'Hallo' };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, queryFn: async () => null } } });
  client.setQueryData(['/api/translations', 'de'], { hello: 'Hallo' });
  client.setQueryData(['/api/translations', 'en'], { hello: 'Hello' });
  client.setQueryData(['/api/auth/me'], null);
  renderedLocales = [];
  setDatabaseUrlTranslations(new Map());
  fetchDictionary.mockReset().mockResolvedValue({ ok: true, json: async () => ({ hello: 'Merhaba' }) });
  vi.stubGlobal('fetch', fetchDictionary);
});
afterEach(() => {
  vi.unstubAllGlobals(); cleanup(); client.clear(); vi.restoreAllMocks();
  delete window.__INITIAL_LANGUAGE__; delete window.__INITIAL_TRANSLATIONS__;
  setDatabaseUrlTranslations(new Map());
});

it('100 URL-only consumers create zero query observers and one same-task preference read', () => {
  const storage = vi.spyOn(Storage.prototype, 'getItem');
  const cookie = vi.spyOn(Document.prototype, 'cookie', 'get');
  const view = mount();
  expect(observerCount()).toBe(0);
  expect(storage.mock.calls.filter(([key]) => key === 'preferredLanguage')).toHaveLength(1);
  expect(cookie).toHaveBeenCalledTimes(1);
  expect(fetchDictionary).not.toHaveBeenCalled();
  expect(view.container.querySelectorAll('a[href="/de/radios"]')).toHaveLength(100);
});

it('100 routing consumers add no subscriptions to a real translated UI consumer', () => {
  const view = mount(100, true);
  expect(view.getByText('Hallo')).toBeInTheDocument();
  expect(observerCount()).toBe(5);
  for (const query of client.getQueryCache().getAll()) expect(query.getObserversCount()).toBeLessThanOrEqual(1);
});

it('SPA locale navigation warms only its missing target dictionary once and cached back navigation stays local', async () => {
  const view = mount();
  await act(async () => {
    window.history.replaceState({}, '', '/tr/istasyon/kral-fm');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await waitFor(() => expect(client.getQueryData(['/api/translations', 'tr'])).toEqual({ hello: 'Merhaba' }));
  expect(fetchDictionary).toHaveBeenCalledTimes(1);
  expect(fetchDictionary).toHaveBeenCalledWith('/api/translations/tr');
  expect(renderedLocales.every(locale => locale === 'tr')).toBe(true);
  expect(routing.englishPath).toBe('/station/kral-fm');
  expect(view.container.querySelectorAll('a[href="/tr/radyo"]')).toHaveLength(100);
  expect(observerCount()).toBe(0);
  expect(client.getQueryData(['/api/translations', 'fr'])).toBeUndefined();
  await act(async () => {
    window.history.replaceState({}, '', '/de');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(renderedLocales.every(locale => locale === 'de')).toBe(true);
  expect(fetchDictionary).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('preferredLanguage')).toBe('de');
});

it('explicit user choice uses SPA navigation, preserving the document and query/hash', async () => {
  window.history.replaceState({}, '', '/de/genres/rock?country=Austria#stations');
  const view = mount(1, true);
  const originalDocument = document.documentElement;
  const originalLink = view.container.querySelector('a');
  await act(async () => { routing.changeLanguage('ar'); });
  expect(window.location.pathname).toBe('/ar/anwaa/rock');
  expect(window.location.search).toBe('?country=Austria');
  expect(window.location.hash).toBe('#stations');
  expect(document.documentElement).toBe(originalDocument);
  expect(view.container.querySelector('a')).toBe(originalLink);
  expect(localStorage.getItem('preferredLanguage')).toBe('ar');
  expect(document.cookie).toContain('preferredLanguage=ar');
  expect(fetchDictionary).toHaveBeenCalledWith('/api/translations/ar');
  expect(renderedLocales).toEqual(['ar']);
});

for (const language of ACTIVE_SITEMAP_LANGUAGES) {
  it(`${language}: station identity survives mount normalization and SPA language changes without remounting`, async () => {
    client.setQueryData(['/api/translations', 'tr'], { hello: 'Merhaba' });
    const session = { user: { id: 'unchanged-session' } };
    client.setQueryData(['/api/auth/me'], session);
    for (const identity of ['profil', 'profile', 'discover', 'station', 'sta', 'station-xyz', '0123456789abcdef01234567']) {
      const detail = URL_TRANSLATIONS[language]?.station || 'station';
      window.history.replaceState({}, '', `/${language}/${detail}/${identity}?utm_source=a%26b#player`);
      const view = mount(1);
      expect(routing.englishPath).toMatch(new RegExp(`^/stations?/${identity}$`));
      expect(decodeURI(window.location.pathname)).toBe(`/${language}/${detail}/${identity}`);
      expect(window.location.search).toBe('?utm_source=a%26b');
      expect(window.location.hash).toBe('#player');
      const originalDocument = document.documentElement;
      const originalLink = view.container.querySelector('a');
      const target = language === 'tr' ? 'en' : 'tr';
      const routeKey = routing.englishPath.split('/')[1];
      await act(async () => { routing.changeLanguage(target); });
      const targetDetail = URL_TRANSLATIONS[target]?.[routeKey] || routeKey;
      expect(decodeURI(window.location.pathname)).toBe(`/${target}/${targetDetail}/${identity}`);
      expect(window.location.search).toBe('?utm_source=a%26b');
      expect(window.location.hash).toBe('#player');
      expect(view.container.querySelector('a')).toBe(originalLink);
      expect(document.documentElement).toBe(originalDocument);
      expect(client.getQueryData(['/api/auth/me'])).toBe(session);
      cleanup();
    }
  });
}

it.each(ACTIVE_SITEMAP_LANGUAGES)('%s: cross-language correction preserves identity, query and hash without adding history', (language) => {
  const wrongRoute = language === 'tr' ? 'station' : 'istasyon';
  const detail = URL_TRANSLATIONS[language]?.station || 'station';
  window.history.replaceState({}, '', `/${language}/${wrongRoute}/discover?country=Austria&utm_source=a%26b#player`);
  const historyLength = window.history.length;
  const push = vi.spyOn(window.history, 'pushState');
  mount(1);
  expect(decodeURI(window.location.pathname)).toBe(`/${language}/${detail}/discover`);
  expect(window.location.search).toBe('?country=Austria&utm_source=a%26b');
  expect(window.location.hash).toBe('#player');
  expect(window.history.length).toBe(historyLength);
  expect(push).not.toHaveBeenCalled();
  expect(routing.englishPath).toMatch(/^\/stations?\/discover$/);
});

it('same-locale and unsupported choices do not navigate or fetch', () => {
  mount(1);
  const push = vi.spyOn(window.history, 'pushState');
  act(() => { routing.changeLanguage('de'); routing.changeLanguage('xx'); routing.changeLanguage('at'); });
  expect(push).not.toHaveBeenCalled();
  expect(fetchDictionary).not.toHaveBeenCalled();
});

it('an explicit language choice for an absent blog edition goes to its index without article query/hash', async () => {
  window.history.replaceState({}, '', '/tr/blog/kral-fm-canli-dinle-sorunlari?ref=guide#section-2');
  const view = mount(1);
  const existing = view.container.querySelector('a');
  await act(async () => { routing.changeLanguage('de'); });
  expect(window.location.pathname).toBe('/de/blog');
  expect(window.location.search).toBe('');
  expect(window.location.hash).toBe('');
  expect(view.container.querySelector('a')).toBe(existing);
});

it('a withdrawn core article loses its slug and fragment on explicit language change', async () => {
  window.history.replaceState({}, '', '/de/blog/radio-data-usage#section-2');
  mount(1);
  await act(async () => { routing.changeLanguage('en'); });
  expect(window.location.pathname).toBe('/en/blog');
  expect(window.location.hash).toBe('');
});

it('blocked Safari preferences do not break URLs or cause repeated automatic reads', () => {
  const storage = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  const cookie = vi.spyOn(Document.prototype, 'cookie', 'get').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  expect(() => mount()).not.toThrow();
  expect(storage).toHaveBeenCalledTimes(1); expect(cookie).toHaveBeenCalledTimes(1);
  expect(routing.currentLanguage).toBe('de'); expect(observerCount()).toBe(0);
});

it('retains recognition of incoming admin URL overrides without translation-data observers', () => {
  setDatabaseUrlTranslations(new Map([['de:radios', 'alle-sender']]));
  const view = mount(1);
  expect(routing.reverseTranslateUrl('/alle-sender')).toBe('/radios');
  // The existing full-path forward translator uses its static canonical map;
  // this performance change must not alter that unrelated URL policy.
  expect(view.container.querySelector('a')?.getAttribute('href')).toBe('/de/radios');
  expect(observerCount()).toBe(0);
});

it('a failed target warmup remains retryable and never publishes a fabricated dictionary', async () => {
  fetchDictionary.mockResolvedValueOnce({ ok: false });
  await expect(prefetchNavigationTranslations(client, 'tr')).resolves.toBeUndefined();
  expect(client.getQueryData(['/api/translations', 'tr'])).toBeUndefined();
  await prefetchNavigationTranslations(client, 'tr');
  expect(client.getQueryData(['/api/translations', 'tr'])).toEqual({ hello: 'Merhaba' });
  expect(fetchDictionary).toHaveBeenCalledTimes(2);
  await prefetchNavigationTranslations(client, 'tr');
  await prefetchNavigationTranslations(client, 'unsupported-locale');
  expect(fetchDictionary).toHaveBeenCalledTimes(2);
});
