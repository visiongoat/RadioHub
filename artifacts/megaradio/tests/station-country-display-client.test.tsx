import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ACTIVE_SITEMAP_LANGUAGES, getStationCountryName, getStationCountryQuery } from '@workspace/seo-shared/seo-config';
import { getStationRelatedHeading } from '@workspace/seo-shared/station-page-copy';
import type { AdSenseUnitProps } from '../src/components/ads/AdSenseUnit';
import { AD_SLOTS } from '../src/lib/advertising-placements';

const state = vi.hoisted(() => ({ language: 'en', related: vi.fn(), adFree: true, width: 1512 }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({
  cleanPath: '/station/country-fixture', currentLanguage: state.language,
  getLocalizedUrl: (path: string) => `/${state.language}${path}`,
}) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({
  language: state.language, localeTranslations: {}, t: (_key: string, fallback: string) => fallback,
}) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null, isAuthenticated: false }) }));
vi.mock('@/hooks/usePremiumStatus', () => ({ usePremiumStatus: () => ({ isPremium: state.adFree, isActive: state.adFree, isLoading: false }) }));
vi.mock('@/components/ads/DeferredAdSenseUnit', () => ({
  default: ({ onUnavailable, adSlot, creativeHeight, fullWidthResponsive }: AdSenseUnitProps) => (
    <button onClick={onUnavailable} data-height={creativeHeight} data-expand={fullWidthResponsive}>
      {adSlot === AD_SLOTS.catalogFooter ? 'Bottom no fill' : 'No fill'}
    </button>
  ),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: (breakpoint = 768) => state.width < breakpoint }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({
  currentStation: null, isPlaying: false, stationMeta: null, hasError: false,
  playStation: vi.fn(), pauseStation: vi.fn(), stopStation: vi.fn(),
}) }));
vi.mock('@/hooks/useStationRatings', () => ({ useStationRatings: () => ({ statsStatus: 'ready' }) }));
vi.mock('@/hooks/useStationRelatedStations', async importOriginal => ({
  ...await importOriginal<typeof import('../src/hooks/useStationRelatedStations')>(),
  useStationRelatedStations: state.related,
}));
vi.mock('@/components/SeoHead', () => ({ SeoHead: () => null }));
vi.mock('@/components/RouteBreadcrumbs', () => ({ useBreadcrumbLastItemName: vi.fn() }));
vi.mock('@/components/star-rating', () => ({ StarRating: () => null }));
vi.mock('@/components/ui/station-control-button-group', () => ({ default: () => null }));
vi.mock('@/components/ui/favorite-button', () => ({ default: () => null }));
vi.mock('@/components/ui/listening-timer', () => ({ ListeningTimer: () => null }));
import StationDetails from '../src/pages/stations/[id]';

const seed = { _id: 'country-id', slug: 'country-fixture', name: 'Country Fixture',
  url: 'https://fixture.invalid/live', country: 'Unknown', countryCode: 'GB', tags: 'news' };
let client: QueryClient;
beforeEach(() => {
  state.language = 'en';
  state.adFree = true;
  state.width = 1512;
  window.history.replaceState({}, '', '/en/station/country-fixture');
  client = new QueryClient({ defaultOptions: { queries: {
    queryFn: async () => [], retry: false, gcTime: 0,
  } } });
  state.related.mockReset();
  state.related.mockReturnValue({
    allSimilarStations: [{ ...seed, _id: 'similar', name: 'Similar News' }],
    allCountryStations: [{ ...seed, _id: 'country', name: 'Country News' }],
    loadingSimilar: false, loadingCountry: false, countryStationsTotal: 99,
  });
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); });
function mount(station = seed) {
  client.setQueryData(['/api/station/country-fixture'], station);
  return render(<QueryClientProvider client={client}><StationDetails /></QueryClientProvider>);
}

function mountSimilar(count: number, sponsor = false) {
  state.related.mockReturnValue({
    allSimilarStations: Array.from({ length: count }, (_, i) => ({ ...seed, _id: String(i), name: 'Radio ' + String.fromCharCode(65 + i) })),
    allCountryStations: [], loadingSimilar: false, loadingCountry: false, countryStationsTotal: 0,
  });
  client.setQueryData(['/api/advertisements'], sponsor ? [{ position: 'middle_section', isActive: true }] : []);
  return mount();
}

it.each([
  [1512, false, 12, false, 'station-similar'],
  [1280, false, 4, false, 'station-similar'],
  [1512, false, 3, false, null],
  [1512, true, 12, false, null],
  [1512, false, 12, true, 'station-content-desktop'],
  [1279, false, 12, false, 'station-content-desktop'],
  [375, false, 12, false, 'station-content-mobile'],
] as const)('picks one content placement and confines the lower banner to wide screens at %ipx, ad-free=%s, count=%i, sponsor=%s', (width, adFree, count, sponsor, section) => {
  state.width = width;
  state.adFree = adFree;
  const { container } = mountSimilar(count, sponsor);
  expect(Array.from(container.querySelectorAll('[data-ad-section]'), el => el.getAttribute('data-ad-section')))
    .toEqual([...(section ? [section] : []), ...(!adFree && width >= 1280 ? ['station-after-app'] : [])]);
  if (!sponsor && section) {
    expect(screen.getByText('No fill')).toHaveAttribute('data-height', section === 'station-similar' ? '261' : '100');
    expect(screen.getByText('No fill')).toHaveAttribute('data-expand', 'false');
  }
  expect(container.querySelectorAll('a h3')).toHaveLength(section === 'station-similar' ? 4 : count);
  expect(Boolean(screen.queryByText('See More'))).toBe(section === 'station-similar' && count > 4);
});

it.each(['See More', 'No fill'])('restores all similar stations in order after %s, without adding a banner', action => {
  state.adFree = false;
  const { container } = mountSimilar(12);
  const ad = container.querySelector('[data-ad-section="station-similar"]');
  fireEvent.click(screen.getByText(action));
  expect(Array.from(container.querySelectorAll('a h3'), el => el.textContent)).toEqual(
    Array.from('ABCDEFGHIJKL', letter => 'Radio ' + letter));
  expect(container.querySelector('[data-ad-section="station-similar"]')).toBe(action === 'No fill' ? null : ad);
  expect(container.querySelector('[data-ad-section^="station-content-"]')).toBeNull();
  expect(screen.queryByText('See More')).toBeNull();
});

it('aligns the lower banner with the app promotion and releases only its own space on no-fill', () => {
  state.adFree = false;
  const { container } = mountSimilar(6);
  const bottom = container.querySelector('[data-ad-section="station-after-app"]')!;
  expect(bottom).toHaveClass('container', 'xl:empty:hidden');
  expect(bottom.previousElementSibling?.querySelector('.station-app-banner')).toBeInTheDocument();
  const banner = screen.getByText('Bottom no fill');
  expect(banner).toHaveAttribute('data-height', '100');
  expect(banner).toHaveAttribute('data-expand', 'false');
  fireEvent.click(banner);
  expect(bottom).toBeEmptyDOMElement();
  expect(screen.getByText('No fill')).toBeInTheDocument();
});

it.each(ACTIVE_SITEMAP_LANGUAGES)('%s: uses localized country labels/headings and stable API identities', language => {
  state.language = language;
  mount();
  const country = getStationCountryName(seed, language);
  expect(screen.getByRole('heading', { name: getStationRelatedHeading(language, 'country', country) })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: getStationRelatedHeading(language, 'country', '') })).toBeInTheDocument();
  expect(screen.getAllByText(country).length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toContain('Unknown');
  expect(state.related).toHaveBeenCalledWith(expect.objectContaining({ _id: seed._id }), getStationCountryQuery(seed), 'country-fixture');
  fireEvent.click(screen.getByTestId('button-see-more-country'));
  fireEvent.click(screen.getByTestId('button-see-more-country'));
  expect(new URLSearchParams(window.location.search).get('country')).toBe(getStationCountryQuery(seed));
  expect(vi.mocked(fetch).mock.calls.every(([, options]) => !options?.method || options.method === 'GET')).toBe(true);
});

it('hides unknown-country rows, counts and country expansion even when related data still exists', () => {
  mount({ ...seed, countryCode: 'XX' });
  expect(screen.queryByTestId('button-see-more-country')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Country News/ })).not.toBeInTheDocument();
  expect(screen.queryByText('Unknown')).not.toBeInTheDocument();
  expect(state.related.mock.calls[0][1]).toBe('');
});

it('alternates shared localized genres and cities without hiding international matches', () => {
  state.language = 'tr';
  const local = { country: 'Türkiye', countryCode: 'TR', state: 'İstanbul', genres: ['turkish-folk', 'folk'] };
  state.related.mockReturnValue({
    allSimilarStations: [
      { ...local, _id: 'a', name: 'Bir' },
      { ...local, _id: 'b', name: 'İki', city: 'Antalya' },
      { ...local, _id: 'c', name: 'Üç' },
      { ...local, _id: 'd', name: 'Dört', state: null },
      { ...local, _id: 'e', name: 'Beş', country: 'Germany', countryCode: 'DE', state: 'Berlin' },
    ],
    allCountryStations: [],
  });
  const { container } = mount({ ...seed, ...local, tags: 'turkish-folk,folk' });
  const labels = Array.from(container.querySelectorAll('.station-card-location'));
  expect(labels.map(el => el.textContent)).toEqual([
    'Türkü', 'Türkiye, Antalya', 'Halk müziği', 'Halk müziği', 'Almanya, Berlin',
  ]);
  expect(labels[0]).toHaveAttribute('title', 'Türkü · Türkiye, İstanbul');
});

it('favours genre within one country and keeps the first twelve subtitles stable on expansion', () => {
  state.language = 'tr';
  const stations = Array.from({ length: 24 }, (_, i) => ({
    _id: String(i), name: `Station ${i}`, countryCode: 'TR', state: 'Ankara', tags: 'FM, turkish-pop',
  }));
  stations[2].tags = 'FM,HD,Unknown';
  stations[5].state = '';
  state.related.mockReturnValue({ allSimilarStations: [], allCountryStations: stations, countryStationsTotal: 24 });
  const { container } = mount({ ...seed, country: 'Türkiye', countryCode: 'TR' });
  const labels = () => Array.from(container.querySelectorAll('.station-card-location'), el => el.textContent);
  const first = labels();
  expect(first).toHaveLength(12);
  expect(first.slice(0, 6)).toEqual(['Türkçe pop', 'Türkiye, Ankara', 'Türkiye, Ankara', 'Türkçe pop', 'Türkçe pop', 'Türkçe pop']);
  fireEvent.click(screen.getByTestId('button-see-more-country'));
  expect(labels()).toHaveLength(24);
  expect(labels().slice(0, 12)).toEqual(first);
  expect(labels().slice(12).filter(text => text === 'Türkçe pop')).toHaveLength(9);
});

it('takes the header selection for similar stations without changing the source country section', () => {
  client.setQueryData(['/api/station/country-fixture'], seed);
  const page = (selectedCountry: string) => (
    <QueryClientProvider client={client}><StationDetails selectedCountry={selectedCountry} /></QueryClientProvider>
  );
  const view = render(page('Türkiye'));
  expect(state.related).toHaveBeenLastCalledWith(seed, 'Türkiye', 'country-fixture');
  view.rerender(page('all'));
  expect(state.related).toHaveBeenLastCalledWith(seed, 'all', 'country-fixture');
  expect(screen.getByRole('heading', { name: getStationRelatedHeading('en', 'country', getStationCountryName(seed, 'en')) })).toBeInTheDocument();
});

it('formats niche genre slugs when the slim catalogue has no display name', () => {
  state.language = 'tr';
  const jazz = { ...seed, country: 'Türkiye', countryCode: 'TR', tags: 'smooth-jazz,jazz' };
  state.related.mockReturnValue({
    allSimilarStations: [{ ...jazz, _id: 'line', name: 'Radio Line', state: 'Bursa' }],
    allCountryStations: [],
  });
  const { container } = mount(jazz);
  const label = container.querySelector('.station-card-location');
  expect(label).toHaveTextContent('Smooth jazz');
  expect(label).toHaveAttribute('title', 'Smooth jazz · Türkiye, Bursa');
});

it.each([375, 768, 1512])('keeps the lower device promotion on larger screens only (%i)', width => {
  state.width = width;
  state.language = 'tr';
  mountSimilar(6);
  const banner = screen.queryByRole('complementary', { name: /özgür dinle/ });
  if (width < 768) {
    expect(banner).toBeNull();
    return;
  }
  expect(banner).toBeInTheDocument();
  expect(banner!.querySelector('img.station-app-banner__devices')).toHaveAttribute('src', '/images/devices.webp');
  const links = Array.from(banner!.querySelectorAll('a'), link => link.href);
  expect(links).toEqual([
    'https://apps.apple.com/app/id6759302561?platform=iphone',
    'https://play.google.com/store/apps/details?id=com.megaradio',
    'https://apps.apple.com/app/id6759302561?platform=watch',
  ]);
});
