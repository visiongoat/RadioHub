import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { Router } from 'wouter';
import { memoryLocation } from 'wouter/memory-location';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ inView: true, recentlyLoading: false, signedIn: true, authLoading: false }));
const recentStation = { _id: 'recent', name: 'Recent Radio', country: 'Germany' };
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({
  language: 'en', localeTranslations: {},
  t: (key: string, fallback?: string) => fallback ?? ({ homepage_community_favorites: 'Community Favorites' }[key] ?? key),
}) }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({
  currentLanguage: 'en', getLocalizedUrl: (path: string) => `/en${path}`,
  navigateTranslated: vi.fn(), navigateWithLanguage: vi.fn(),
}) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({
  user: state.signedIn ? { _id: 'listener' } : undefined,
  isAuthenticated: state.signedIn, isLoading: state.authLoading,
}) }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({
  currentStation: null, isPlaying: false, favorites: [], playStation: vi.fn(), stopStation: vi.fn(),
}) }));
vi.mock('@/hooks/useRecentlyPlayed', () => ({ useRecentlyPlayed: () => ({
  recentlyPlayed: state.recentlyLoading ? [] : [recentStation],
  hasRecentlyPlayed: !state.recentlyLoading, isLoading: state.recentlyLoading,
}) }));
vi.mock('@/hooks/useAvailableStationSnapshots', () => ({ useAvailableStationSnapshots: (stations: unknown[]) => stations }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/components/ui/favorite-button', () => ({ default: () => null }));
vi.mock('@/components/ui/station-logo', () => ({ StationLogo: () => null }));
vi.mock('@/components/ui/public-profile-avatar', () => ({ PublicProfileAvatar: () => null }));
vi.mock('@/components/SeoHead', () => ({ SeoHead: () => null }));
vi.mock('@/components/seo/ListStructuredData', () => ({ default: () => null }));
vi.mock('@/components/HomeHeroPicture', () => ({ default: () => null }));

vi.mock('@/components/ui/in-view', () => ({ InView: ({ children, className }: any) =>
  <div className={className}>{children(state.inView)}</div> }));
vi.mock('swiper/react', () => ({
  Swiper: ({ children, className }: any) => <div className={className}>{children}</div>,
  SwiperSlide: ({ children, className, style }: any) => <div className={className} style={style}>{children}</div>,
}));

import RadioFrontend from '@/pages/radio-frontend';
import StationCard from '@/components/ui/station-card';
import DiscoverableGenreSlider from '@/components/DiscoverableGenreSlider';
import PopularStationsSection from '@/components/PopularStationsSection';

const station = { _id: 'catalog', name: 'Catalog Radio', slug: 'catalog-radio', country: 'Germany' };
const genre = { _id: 'rock', name: 'Rock', slug: 'rock' };
const discoverGenre = { _id: 'discovery', name: 'Jazz', slug: 'jazz' };
const profile = { _id: 'community-listener', displayName: 'Community Listener', favoritesCount: 3 };
const stationHeadingClass = 'text-base md:text-[20px] font-medium text-white truncate leading-[20px] md:leading-[23px]';
let client: QueryClient;

beforeEach(() => {
  state.inView = true;
  state.recentlyLoading = false;
  state.signedIn = true;
  state.authLoading = false;
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
  localStorage.clear();
  client = new QueryClient({ defaultOptions: { queries: {
    retry: false, gcTime: Infinity, staleTime: Infinity, queryFn: () => new Promise(() => {}),
  } } });
  const page = { stations: [station], pagination: { total: 1, pages: 1 } };
  client.setQueryData(['/api/stations/precomputed', 'all', 1], page);
  client.setQueryData(['/api/stations/precomputed', 'all', 'extended'], page);
  client.setQueryData(['/api/genres/precomputed', 'all'], { data: [genre] });
  client.setQueryData(['/api/genres/discoverable'], [discoverGenre]);
  client.setQueryData(['/api/public-profiles'], { data: [profile] });
  client.setQueryData(['/api/public-profiles', { sort: 'listening', limit: 6 }], {
    sort: 'listening', data: [{ _id: 'ranked-listener', displayName: 'Ranked Listener', totalListeningMinutes: 450 }],
  });
  client.setQueryData(['/api/user/favorites', { sort: 'newest' }], {
    stations: [{ ...station, _id: 'favorite', name: 'Favorite Radio' }],
  });
  client.setQueryData(['/api/location'], { location: { country: 'Germany' } });
  client.setQueryData(['/api/stations/nearby', 'all', null, true, 'Germany'], {
    stations: [{ ...station, _id: 'nearby', name: 'Nearby Radio' }],
  });
  client.setQueryData(['/api/countries'], []);
});

afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mount(children: React.ReactNode = <RadioFrontend />) {
  const location = memoryLocation({ path: '/en' });
  return render(<QueryClientProvider client={client}><Router hook={location.hook}>{children}</Router></QueryClientProvider>);
}

const sectionHeading = (name: string) => screen.getByRole('heading', { level: 2, name, exact: true });

it.each(['Germany', 'all'])('mixes genres into country lists and keeps worldwide locations (%s)', country => {
  const rows = ['rock', 'pop', 'FM, HD', 'DAB+, news', 'jazz', 'dance'].map((tags, i) => ({
    ...station, _id: String(i), name: `Station ${i}`, state: i === 5 ? '' : 'Berlin', tags, votes: 415,
  }));
  client.setQueryData(['/api/stations/precomputed', country, 1], {
    stations: rows, pagination: { total: rows.length, pages: 1 },
  });
  client.setQueryData(['/api/stations/nearby', country, null, true, 'Germany'], {
    stations: [{ ...rows[0], _id: 'local', name: 'Local Radio', distance: 5 }],
  });
  mount(<RadioFrontend selectedCountry={country} />);

  const location = 'Germany, Berlin';
  const expected = country === 'all'
    ? [location, location, location, location, location, 'Germany']
    : ['Rock', location, location, 'News', 'Jazz', 'Dance'];
  rows.forEach(({ name }, i) => {
    const headings = screen.getAllByRole('heading', { level: 3, name });
    expect(headings).toHaveLength(2); // Popular and All Stations
    for (const heading of headings) expect(heading.nextElementSibling?.textContent).toBe(expected[i]);
  });
  const nearby = screen.getByRole('heading', { name: 'Local Radio' });
  expect(nearby.nextElementSibling?.textContent).toBe(expected[0]);
  expect(nearby.parentElement).toHaveTextContent('5km');
  expect(screen.getByTestId('home-popular-stations')).toHaveTextContent('415');
});

it('renders one hero H1, H2 catalog sections and H3 genre, station and community items', () => {
  const { container } = mount();
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByRole('heading', { level: 1 })).toHaveClass('home-hero-title');
  const sections = [
    ['Genres', 'section-header'],
    ['Recently Played', 'section-header'],
    ['Popular Stations', 'section-header'],
    ['Stations Near You', 'section-header pb-5 md:pb-[30px]'],
    ['Your Favorites', 'section-header flex items-center space-x-2'],
    ['Discover Genres', 'section-header pb-4'],
    ['Community Favorites', 'section-header'],
    ['All Stations', 'section-header'],
  ];
  expect(sectionHeading('All Stations').parentElement).toHaveClass('pb-5', 'md:pb-[30px]');
  for (const [name, className] of sections) expect(sectionHeading(name)).toHaveAttribute('class', className);

  for (const name of ['Catalog Radio', 'Recent Radio', 'Nearby Radio', 'Favorite Radio']) {
    for (const heading of screen.getAllByRole('heading', { level: 3, name })) {
      expect(heading).toHaveAttribute('class', stationHeadingClass);
      expect(heading.closest('.home-station-grid')).toBeInTheDocument();
      expect(heading.closest('.group')).toHaveClass('h-[102px]', 'lg:h-[130px]', 'p-3', 'lg:p-[20px]');
    }
  }
  expect(screen.getAllByRole('heading', { level: 3, name: 'Catalog Radio' })).toHaveLength(2);
  expect(screen.getByRole('heading', { level: 3, name: 'Community Listener' }))
    .toHaveClass('text-base', 'md:text-lg', 'font-medium', 'text-white', 'truncate');
  const rankedCard = screen.getByRole('heading', { level: 3, name: 'Ranked Listener' }).parentElement;
  expect(rankedCard).toHaveTextContent('7.5 hr listened');
  expect(rankedCard?.querySelector('img')).toHaveAttribute('src', '/icons/profile/listening-activity.svg');
  const rock = screen.getByRole('heading', { level: 3, name: 'Rock' });
  expect(rock).toHaveClass('home-genre-title');
  expect(rock.closest('.home-genre-tile')).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3, name: 'Jazz' }))
    .toBe(container.querySelector('.discoverable-genre-copy h3'));
  expect(container.querySelector('h4, h5, h6')).toBeNull();

  expect(screen.queryByTestId('home-faq')).not.toBeInTheDocument();
  expect(screen.queryByTestId('home-station-guide')).not.toBeInTheDocument();
  expect(screen.queryByText(/Explore ORF Hitradio/)).not.toBeInTheDocument();
  expect(screen.getByTestId('premium-banner')).toBeInTheDocument();
  expect(screen.queryByTestId('signup-banner')).not.toBeInTheDocument();
});

it('keeps recently played, discovery and community viewport/loading placeholders at H2 with their original classes', () => {
  state.inView = false;
  state.recentlyLoading = true;
  const { container } = mount();
  expect(sectionHeading('Recently Played')).toHaveAttribute('class', 'section-header');
  expect(sectionHeading('Discover Genres')).toHaveAttribute('class', 'section-header pb-4');
  expect(sectionHeading('Community Favorites')).toHaveAttribute('class', 'section-header pb-4');
  expect(sectionHeading('Popular Stations')).toHaveClass('section-header');
  expect(screen.queryByRole('heading', { name: 'Community Listener' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Jazz' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Recent Radio' })).toBeNull();
  expect(container.querySelectorAll('.animate-pulse, .motion-safe\\:animate-pulse')).toHaveLength(17);
  expect(container.querySelector('h4, h5, h6')).toBeNull();
});

it('keeps both discovery cards when the catalog has no configured artwork', () => {
  client.setQueryData(['/api/genres/discoverable'], []);
  const { container } = mount();
  const cards = Array.from(container.querySelectorAll('.discoverable-genre-card'));
  expect(cards.map(card => card.getAttribute('href'))).toEqual(['/en/genres/jazz', '/en/genres/folk']);
  expect(cards.every(card => card.querySelector('img')?.getAttribute('src'))).toBe(true);
});

it('offers free members separate Premium and Remove Ads links', () => {
  mount();
  expect(screen.getByTestId('premium-banner-button')).toHaveAttribute('href', '/en?offer=premium_yearly');
  expect(screen.getByRole('link', { name: 'Remove ads' })).toHaveAttribute('href', '/en?offer=remove_ads');
  expect(screen.queryByTestId('signup-banner')).not.toBeInTheDocument();
});

it('shows the sign-up banner for guests after the authentication check', () => {
  state.signedIn = false;
  state.authLoading = true;
  const view = mount();
  expect(screen.queryByTestId('signup-banner')).not.toBeInTheDocument();
  expect(screen.queryByTestId('premium-banner')).not.toBeInTheDocument();
  view.unmount();
  state.authLoading = false;
  mount();
  expect(screen.getByTestId('signup-banner')).toBeInTheDocument();
  expect(screen.queryByTestId('home-station-guide')).not.toBeInTheDocument();
});

it('keeps the in-view community request placeholder at the same H2 level as the data state', () => {
  client.removeQueries({ queryKey: ['/api/public-profiles'] });
  mount();
  expect(sectionHeading('Community Favorites')).toHaveAttribute('class', 'section-header pb-4');
  expect(screen.queryByRole('heading', { name: 'Community Listener' })).toBeNull();
  expect(sectionHeading('Community Favorites').parentElement?.nextElementSibling)
    .toHaveClass('grid-cols-1', 'sm:grid-cols-2', 'lg:grid-cols-3', 'gap-y-3', 'md:gap-y-5');
});

it('uses H2 for the pending popular section and reserves the same grid as the cards', () => {
  const { container } = mount(<PopularStationsSection stations={[]} isPending country="all" pageCount={0} onPlay={vi.fn()} />);
  expect(sectionHeading('Popular Stations')).toHaveClass('section-header');
  expect(container.querySelector('.home-station-grid')?.children).toHaveLength(18);
});

it('preserves shared station card H4 defaults and identical markup/classes when home opts into H3', () => {
  const location = memoryLocation({ path: '/en' });
  const tree = (headingLevel?: 3 | 4) => <Router hook={location.hook}><StationCard station={station} headingLevel={headingLevel} /></Router>;
  const { container, rerender } = render(tree());
  expect(screen.getByRole('heading', { level: 4, name: station.name })).toHaveAttribute('class', stationHeadingClass);
  const original = container.innerHTML;
  rerender(tree(3));
  expect(screen.getByRole('heading', { level: 3, name: station.name })).toHaveAttribute('class', stationHeadingClass);
  expect(container.innerHTML.replaceAll('h3', 'h4')).toBe(original);
});

it('uses the same discovery card layout when home opts into H3', () => {
  const location = memoryLocation({ path: '/en' });
  const tree = (headingLevel?: 3 | 4) => <Router hook={location.hook}><DiscoverableGenreSlider genres={[discoverGenre]} headingLevel={headingLevel} /></Router>;
  const { container, rerender } = render(tree());
  expect(screen.getByRole('heading', { level: 4, name: discoverGenre.name }))
    .toBe(container.querySelector('.discoverable-genre-card .discoverable-genre-copy h4'));
  const original = container.innerHTML;
  rerender(tree(3));
  expect(screen.getByRole('heading', { level: 3, name: discoverGenre.name })).toBeInTheDocument();
  expect(container.innerHTML.replaceAll('<h3', '<h4').replaceAll('</h3', '</h4')).toBe(original);
});
