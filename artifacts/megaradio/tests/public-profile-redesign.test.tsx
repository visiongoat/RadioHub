import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({
  route: 'listener', language: 'de', user: { _id: 'viewer', following: [] } as { _id: string; following: string[] } | null,
  query: vi.fn(), request: vi.fn(), toast: vi.fn(), navigate: vi.fn(), breadcrumb: vi.fn(), authSuccess: undefined as (() => void) | undefined,
}));
vi.mock('wouter', () => ({ useParams: () => ({ id: fixture.route }), useLocation: () => [`/de/users/${fixture.route}`, fixture.navigate] }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({ cleanPath: `/users/${fixture.route}`, getLocalizedUrl: (path: string) => `/${fixture.language}${path}` }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: fixture.language, localeTranslations: {} }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: fixture.user, isAuthenticated: !!fixture.user, isLoading: false }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: fixture.toast }) }));
vi.mock('@/lib/queryClient', () => ({ apiRequest: fixture.request, getQueryFn: () => fixture.query }));
vi.mock('@/components/RouteBreadcrumbs', () => ({ useBreadcrumbLastItemName: fixture.breadcrumb }));
vi.mock('@/components/ui/station-card', () => ({ default: ({ station }: any) => <article data-testid="station">{station.name}</article> }));
vi.mock('@/components/auth/auth-modal', () => ({ default: ({ isOpen, onSuccess }: any) => { fixture.authSuccess = onSuccess; return isOpen ? <div role="dialog">Sign in</div> : null; } }));
vi.mock('@/pages/not-found', () => ({ default: () => <p>Missing profile</p> }));

import UserProfile from '@/pages/UserProfile';
import { publicProfileLabels, profileJoinedDate, profileNumber } from '@/lib/public-profile-labels';

const profile = { _id: 'ab0000000000000000000001', slug: 'listener', displayName: 'Giovanni Meyer', bio: 'La musica è vita.', isPublic: true,
  favoriteStationsCount: 13, followersCount: 8, isFollowing: false, createdAt: '2026-03-12T12:00:00Z' };
const stations = Array.from({ length: 12 }, (_, i) => ({ _id: `station-${i}`, name: `Radio ${i}` }));
let clients: QueryClient[] = [];
beforeEach(() => {
  fixture.route = 'listener'; fixture.language = 'de'; fixture.user = { _id: 'viewer', following: [] };
  fixture.query.mockReset(); fixture.request.mockReset(); fixture.toast.mockReset(); fixture.navigate.mockReset(); fixture.breadcrumb.mockReset();
  fixture.request.mockResolvedValue({ json: async () => ({ success: true }) });
  fixture.query.mockImplementation(async ({ queryKey }) => queryKey[0].includes('/favorites?')
    ? { favorites: [{ _id: 'station-12', name: 'Radio 12' }], page: 2, total: 13 }
    : { profile, favorites: stations });
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); clients.forEach(client => client.clear()); clients = []; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  clients.push(client);
  return { client, ...render(<UserProfile />, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }) };
}

it('loads favorites beyond the first twelve and presents the true total once', async () => {
  mount(); await screen.findByRole('heading', { name: 'Giovanni Meyer' });
  expect(screen.getAllByTestId('station')).toHaveLength(12);
  expect(screen.getAllByText('13')).toHaveLength(1);
  expect(screen.getByText('La musica è vita.')).toBeInTheDocument();
  expect(fixture.breadcrumb).toHaveBeenLastCalledWith('Giovanni Meyer');
  fireEvent.click(screen.getByRole('button', { name: 'Weitere Sender laden' }));
  await screen.findByText('Radio 12');
  expect(screen.getAllByTestId('station')).toHaveLength(13);
  expect(screen.queryByRole('button', { name: 'Weitere Sender laden' })).not.toBeInTheDocument();
  expect(fixture.query.mock.calls[1][0].queryKey[0]).toBe('/api/user-engagement/profile/listener/favorites?page=2&limit=12');
});

it('shows the recorded listening total and opens the full-size profile photo with focus return', async () => {
  fixture.language = 'tr';
  fixture.query.mockResolvedValue({ profile: { ...profile, avatar: '/portrait.webp', totalListeningMinutes: 522 }, favorites: stations });
  mount();
  expect(await screen.findByText('8 sa. 42 dk.')).toBeVisible();
  const trigger = screen.getByRole('button', { name: 'Profil fotoğrafını büyüt · Giovanni Meyer' });
  fireEvent.click(trigger);
  const dialog = await screen.findByRole('dialog', { name: 'Giovanni Meyer' });
  expect(dialog.querySelector('img')).toHaveAttribute('src', '/portrait.webp');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Kapat' }), { key: 'Escape' });
  await waitFor(() => expect(dialog).not.toBeInTheDocument());
  await waitFor(() => expect(trigger).toHaveFocus());
});

it('shows the viewed person’s Premium badge above the name even for a guest', async () => {
  fixture.user = null;
  fixture.query.mockResolvedValue({ profile: { ...profile, isPremium: true }, favorites: stations });
  mount();
  const badge = await screen.findByRole('img', { name: 'Premium' });
  const name = screen.getByRole('heading', { name: 'Giovanni Meyer' });
  expect(badge.parentElement?.nextElementSibling).toBe(name);
  expect(badge).toHaveAttribute('src', '/images/premium/profile-badge.svg');
});

it('keeps the display name on the profile when the account also has a username', async () => {
  fixture.language = 'tr';
  fixture.query.mockResolvedValue({ profile: { ...profile, username: ' giovanni ' }, favorites: stations });
  mount();
  await screen.findByRole('heading', { name: 'Giovanni Meyer', exact: true });
  expect(screen.getByRole('heading', { name: 'Giovanni Meyer · Favoriler' })).toBeVisible();
  expect(fixture.breadcrumb).toHaveBeenLastCalledWith('Giovanni Meyer');
});

it('shows only normalized social profiles as separately labelled external links', async () => {
  fixture.language = 'tr';
  fixture.user = null;
  fixture.query.mockResolvedValue({ profile: { ...profile, socialLinks: {
    instagram: 'https://www.instagram.com/megafm', spotify: 'https://open.spotify.com/track/not-a-profile',
  } }, favorites: stations });
  mount();
  const row = await screen.findByRole('region', { name: 'Sosyal hesaplar' });
  const link = screen.getByRole('link', { name: 'Instagram profili' });
  expect(row).toContainElement(link);
  expect(link).toHaveAttribute('href', 'https://www.instagram.com/megafm');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.queryByRole('link', { name: 'Spotify profili' })).not.toBeInTheDocument();
});

it('allows the first touch to activate a social profile link without opening its tooltip', async () => {
  class TouchPointerEvent extends MouseEvent {
    pointerType = 'touch';
  }
  vi.stubGlobal('PointerEvent', TouchPointerEvent);
  fixture.language = 'tr';
  fixture.query.mockResolvedValue({ profile: { ...profile, socialLinks: { youtube: 'https://www.youtube.com/@YouTube' } }, favorites: stations });
  mount();
  const link = await screen.findByRole('link', { name: 'YouTube profili' });
  fireEvent.pointerMove(link);
  fireEvent.pointerDown(link);
  fireEvent.focus(link);
  fireEvent.pointerUp(link);
  expect(fireEvent.click(link)).toBe(true);
  expect(link).toHaveAttribute('href', 'https://www.youtube.com/@YouTube');
  expect(link).toHaveAttribute('target', '_blank');
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
});

it('keeps the photo fallback noninteractive and honors the statistics setting', async () => {
  fixture.query.mockResolvedValue({ profile: { ...profile, totalListeningMinutes: 522, privacy: { showStatistics: false } }, favorites: stations });
  mount();
  await screen.findByRole('heading', { name: 'Giovanni Meyer' });
  expect(screen.queryByRole('button', { name: /Profilfoto ansehen/ })).not.toBeInTheDocument();
  expect(screen.queryByText('Gesamte Hörzeit')).not.toBeInTheDocument();
});

it('retains the first page on pagination failure and retries the failed page', async () => {
  fixture.query.mockResolvedValueOnce({ profile, favorites: stations }).mockRejectedValueOnce(new Error('503: unavailable')).mockResolvedValueOnce({ favorites: [{ _id: 'last', name: 'Last radio' }], total: 13 });
  mount(); await screen.findByRole('heading', { name: 'Giovanni Meyer' });
  fireEvent.click(screen.getByRole('button', { name: 'Weitere Sender laden' }));
  await screen.findByRole('alert'); expect(screen.getAllByTestId('station')).toHaveLength(12);
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
  await screen.findByText('Last radio'); expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('hides previously visible data when the next request reports a private or unavailable profile', async () => {
  fixture.query.mockResolvedValueOnce({ profile: { ...profile, socialLinks: { instagram: 'https://instagram.com/alice' } }, favorites: stations })
    .mockRejectedValueOnce(new Error('404: Profile not found'));
  mount(); await screen.findByRole('heading', { name: 'Giovanni Meyer' });
  expect(screen.getByRole('link', { name: 'Instagram-Profil' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Weitere Sender laden' }));
  await screen.findByRole('heading', { name: 'Profil nicht verfügbar' });
  expect(screen.getByRole('link', { name: 'Alle Hörer' })).toHaveAttribute('href', '/de/users');
  expect(screen.queryByRole('button', { name: 'Erneut versuchen' })).not.toBeInTheDocument();
  expect(screen.queryByTestId('station')).not.toBeInTheDocument(); expect(screen.queryByText('Giovanni Meyer')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Instagram-Profil' })).not.toBeInTheDocument();
  expect(fixture.breadcrumb).toHaveBeenLastCalledWith(undefined);
});

it('distinguishes a retryable service failure from an unavailable profile', async () => {
  fixture.query.mockRejectedValueOnce(new Error('503: unavailable')).mockResolvedValueOnce({ profile, favorites: [] });
  mount(); await screen.findByRole('heading', { name: 'Profil konnte nicht geladen werden' });
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
  await screen.findByRole('heading', { name: 'Giovanni Meyer' });
});

it('treats a successful but incomplete response as retryable instead of private', async () => {
  fixture.query.mockResolvedValueOnce({ favorites: [] }).mockResolvedValueOnce({ profile, favorites: [] });
  mount();
  await screen.findByRole('heading', { name: 'Profil konnte nicht geladen werden' });
  expect(screen.queryByRole('heading', { name: 'Profil nicht verfügbar' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
  await screen.findByRole('heading', { name: 'Giovanni Meyer' });
});

it('preserves a loaded profile during a transient refresh failure and hides data after a privacy refusal', async () => {
  fixture.query.mockResolvedValueOnce({ profile, favorites: stations })
    .mockRejectedValueOnce(new Error('503: service unavailable'))
    .mockRejectedValueOnce(new Error('404: Profile not found'));
  const { client } = mount();
  await screen.findByRole('heading', { name: 'Giovanni Meyer' });
  await act(async () => { await client.invalidateQueries({ queryKey: ['/api/user-engagement/profile/listener/full'] }); });
  expect(screen.getByRole('heading', { name: 'Giovanni Meyer' })).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Profil konnte nicht geladen werden' })).not.toBeInTheDocument();
  await act(async () => { await client.invalidateQueries({ queryKey: ['/api/user-engagement/profile/listener/full'] }); });
  await screen.findByRole('heading', { name: 'Profil nicht verfügbar' });
  expect(screen.queryByRole('heading', { name: 'Giovanni Meyer' })).not.toBeInTheDocument();
});

it('honors favorite and statistics visibility even if a response contains station data', async () => {
  fixture.query.mockResolvedValue({ profile: { ...profile, privacy: { showFavorites: false, showStatistics: false } }, favorites: stations });
  mount(); await screen.findByText('Diese Favoriten sind privat.');
  expect(screen.queryByTestId('station')).not.toBeInTheDocument();
  expect(screen.queryByText('13')).not.toBeInTheDocument();
});

it('uses server follow state and the canonical account ID', async () => {
  fixture.query.mockResolvedValue({ profile: { ...profile, isFollowing: true }, favorites: [] });
  mount(); const unfollow = await screen.findByRole('button', { name: 'Nicht mehr folgen' });
  expect(unfollow).toHaveAttribute('aria-pressed', 'true'); fireEvent.click(unfollow);
  await waitFor(() => expect(fixture.request).toHaveBeenCalledWith('POST', `/api/user-engagement/unfollow/${profile._id}`));
});

it('shows a follow hint until following, then opens the existing private chat route', async () => {
  fixture.request.mockImplementation(async () => {
    fixture.query.mockResolvedValue({ profile: { ...profile, isFollowing: true }, favorites: stations });
    return {};
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Nachricht schreiben' }));
  expect(screen.getByRole('status')).toHaveTextContent('Folge dieser Person, um ihr zu schreiben.');
  expect(fixture.navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Folgen' }));
  const chat = await screen.findByRole('link', { name: 'Nachricht schreiben' });
  expect(screen.queryByText('Folge dieser Person, um ihr zu schreiben.')).not.toBeInTheDocument();
  expect(chat).toHaveAttribute('href', `/de/profile/messages?partner=${profile._id}`);
  fireEvent.click(chat);
  expect(fixture.navigate).toHaveBeenCalledWith(`/de/profile/messages?partner=${profile._id}`);
});

it('shows compact profile feedback for follow, unfollow and a failed update', async () => {
  fixture.language = 'tr';
  fixture.request.mockImplementation(async (_method, path: string) => {
    fixture.query.mockResolvedValue({ profile: { ...profile, isFollowing: path.includes('/follow/') }, favorites: stations });
    return {};
  });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Takip et' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Bu dinleyiciyi artık takip ediyorsun.');
  const unfollow = await screen.findByRole('button', { name: 'Takibi bırak' });
  await waitFor(() => expect(unfollow).toBeEnabled());
  fireEvent.click(unfollow);
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Bu dinleyiciyi takip etmeyi bıraktın.'));
  const follow = await screen.findByRole('button', { name: 'Takip et' });
  await waitFor(() => expect(follow).toBeEnabled());
  fixture.request.mockRejectedValueOnce(new Error('Follow request failed'));
  fireEvent.click(follow);
  expect(await screen.findByRole('alert')).toHaveClass('public-profile-feedback');
  expect(screen.getByRole('button', { name: 'Takip et' })).toHaveAttribute('aria-pressed', 'false');
  expect(fixture.toast).not.toHaveBeenCalled();
});

it('does not mutate another account when a follow response arrives after account switching', async () => {
  let resolveFollow!: (value: unknown) => void;
  fixture.request.mockReturnValue(new Promise(resolve => { resolveFollow = resolve; }));
  const view = mount(); fireEvent.click(await screen.findByRole('button', { name: 'Folgen' }));
  fixture.user = { _id: 'other-viewer', following: [] }; view.rerender(<UserProfile />);
  await waitFor(() => expect(view.client.getQueryData(['/api/user-engagement/profile/listener/full', { viewer: 'other-viewer' }])).toBeTruthy());
  await act(async () => resolveFollow({}));
  const otherData = view.client.getQueryData<InfiniteData<any>>(['/api/user-engagement/profile/listener/full', { viewer: 'other-viewer' }]);
  expect(otherData?.pages[0].profile.isFollowing).toBe(false);
  expect(screen.queryByText('Du folgst diesem Hörer jetzt.')).not.toBeInTheDocument();
  expect(fixture.toast).not.toHaveBeenCalled();
});

it('opens authentication for anonymous follows and never allows self-follow', async () => {
  fixture.user = null; const view = mount(); fireEvent.click(await screen.findByRole('button', { name: 'Folgen' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument(); expect(fixture.request).not.toHaveBeenCalled();
  view.client.setQueryData(['/api/auth/me'], { authenticated: true, user: { _id: profile._id } });
  await act(async () => fixture.authSuccess?.()); expect(fixture.request).not.toHaveBeenCalled();
  fixture.user = { _id: profile._id, following: [] }; view.rerender(<UserProfile />);
  expect(await screen.findByRole('link', { name: 'Profil bearbeiten' })).toHaveAttribute('href', '/de/profile/settings');
  expect(screen.queryByRole('button', { name: 'Folgen' })).not.toBeInTheDocument();
});

it('resumes an explicitly requested follow after successful sign in', async () => {
  fixture.user = null; const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Folgen' }));
  view.client.setQueryData(['/api/auth/me'], { authenticated: true, user: { _id: 'new-viewer' } });
  await act(async () => fixture.authSuccess?.());
  await waitFor(() => expect(fixture.request).toHaveBeenCalledTimes(1));
  expect(fixture.request).toHaveBeenCalledWith('POST', `/api/user-engagement/follow/${profile._id}`);
});

it('opens sign-in for a guest tapping chat without displaying the follow hint or initiating a follow', async () => {
  fixture.user = null;
  const view = mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Nachricht schreiben' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Sign in');
  expect(screen.queryByText('Folge dieser Person, um ihr zu schreiben.')).not.toBeInTheDocument();
  view.client.setQueryData(['/api/auth/me'], { authenticated: true, user: { _id: 'new-viewer' } });
  await act(async () => fixture.authSuccess?.());
  expect(fixture.navigate).not.toHaveBeenCalled();
  expect(fixture.request).not.toHaveBeenCalled();
});

it('labels real listening and favorite genres independently and keeps the total next to the title', async () => {
  fixture.language = 'tr';
  fixture.query.mockResolvedValue({ profile: { ...profile, listeningStats: { topRecentGenre: 'jazz', favoriteGenres: [{ genre: 'pop' }] } }, favorites: stations });
  const view = mount();
  expect(await screen.findByText('Son 30 günde en çok Caz dinledi.')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Giovanni Meyer · Favoriler' }).parentElement).toHaveTextContent('13 radyo');
  fixture.user = null;
  view.rerender(<UserProfile />);
  expect(await screen.findByText('Favorilerinde Pop öne çıkıyor.')).toBeVisible();
  expect(screen.queryByText('Son 30 günde en çok Caz dinledi.')).not.toBeInTheDocument();
});

it('shares a localized canonical URL without query parameters and provides a manual copy fallback', async () => {
  const writeText = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValueOnce(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  mount(); fireEvent.click(await screen.findByRole('button', { name: 'Profil teilen' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Link kopieren' }));
  const input = await screen.findByRole('textbox', { name: 'Link kopieren' });
  expect(input).toHaveValue(`${window.location.origin}/de/users/listener`);
  expect(fixture.toast).toHaveBeenLastCalledWith(expect.objectContaining({ variant: 'destructive' }));
  fireEvent.click(screen.getByRole('button', { name: 'Link kopieren' }));
  await waitFor(() => expect(fixture.toast).toHaveBeenLastCalledWith({ title: 'Profillink kopiert' }));
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
});

it('opens social destinations for the canonical public URL without copying automatically', async () => {
  mount(); fireEvent.click(await screen.findByRole('button', { name: 'Profil teilen' }));
  const url = `${window.location.origin}/de/users/listener`;
  const facebook = await screen.findByRole('link', { name: 'Facebook' });
  expect(new URL(facebook.getAttribute('href')!).searchParams.get('u')).toBe(url);
  expect(new URL(screen.getByRole('link', { name: 'X', exact: true }).getAttribute('href')!).searchParams.get('url')).toBe(url);
  expect(new URL(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')!).searchParams.get('text')).toBe(url);
  expect(navigator.clipboard.writeText).not.toHaveBeenCalled(); expect(fixture.toast).not.toHaveBeenCalled();
});

describe('localized profile labels', () => {
  it.each(['en', 'de', 'tr', 'es', 'fr', 'pt', 'it', 'ru', 'ar', 'zh', 'ja', 'ko', 'hi', 'he'])('%s has a complete fallback without translation data', language => {
    const labels = publicProfileLabels(language);
    expect(Object.values(labels).every(label => !!label && !label.startsWith('public_profile_'))).toBe(true);
    expect(Object.keys(labels)).toHaveLength(30);
    if (language !== 'en') expect(labels.emptyBody).not.toEqual(publicProfileLabels('en').emptyBody);
  });
  it('uses current-locale overrides and truthful unknown values', () => {
    expect(publicProfileLabels('tr', { public_profile_follow: 'Takibe al', public_profile_share: ' ' }).follow).toBe('Takibe al');
    expect(publicProfileLabels('tr', { public_profile_share: ' ' }).share).toBe('Profili paylaş');
    expect(profileNumber(NaN, 'de')).toBe('—'); expect(profileNumber(null, 'de')).toBe('—');
    expect(profileNumber(1000, 'de')).toBe('1.000'); expect(profileJoinedDate('invalid', 'de')).toBe('—');
  });
});
