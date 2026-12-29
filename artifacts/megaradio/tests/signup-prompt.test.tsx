import React, { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  auth: { user: null as { _id: string; subscription?: Record<string, unknown> } | null, isAuthenticated: false, isLoading: false, error: null as unknown },
  player: {
    currentStation: { _id: 'one', slug: 'radio-one', name: 'Radio One', country: 'Germany' } as any,
    isPlaying: true,
    stationMeta: null as any, volume: .6, setVolume: vi.fn(),
    pauseStation: vi.fn(), stopStation: vi.fn(), resumeStation: vi.fn(),
    playStation: vi.fn(), previousStation: vi.fn(), nextStation: vi.fn(),
  },
  path: '/', mobile: false, checkout: vi.fn(),
}));
vi.mock('../src/hooks/useSubscriptionCheckout', () => ({ useSubscriptionCheckout: () => ({ checkout: state.checkout }) }));
vi.mock('../src/hooks/useSubscriptionPlans', () => ({ useSubscriptionPlans: () => ({
  plans: [{ planId: 'remove_ads', checkoutAvailable: true, amount: 599, currency: 'eur', billingInterval: 'year', billingFrequency: 1 }],
  canCheckout: (id: string) => id === 'remove_ads',
}) }));
vi.mock('../src/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => state.player }));
vi.mock('../src/hooks/useAuth', () => ({ useAuth: () => state.auth }));
vi.mock('../src/hooks/use-mobile', () => ({ useIsMobile: () => state.mobile }));
vi.mock('../src/hooks/useTranslation', () => ({ useTranslation: () => ({
  t: (_key: string, fallback: string) => fallback, language: 'en', localeTranslations: {},
}) }));
vi.mock('../src/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({
  englishPath: state.path, getLocalizedUrl: (path: string) => `/en${path}`,
}) }));
vi.mock('../src/components/ui/station-control-button-group', () => ({ default: () => null }));
vi.mock('../src/components/ui/meta-actions-button-group', () => ({ default: () => null }));
vi.mock('../src/components/ui/favorite-button', () => ({ default: () => null }));
vi.mock('../src/components/ui/animated-equalizer', () => ({ default: () => null }));
vi.mock('../src/components/ui/station-logo', () => ({ StationLogo: () => null }));

let policy: typeof import('../src/hooks/useSignupPrompt');
let GlobalPlayer: typeof import('../src/components/global-player').default;
let hidden = false;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-14T12:00:00Z'));
  localStorage.clear();
  sessionStorage.clear();
  hidden = false;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => hidden ? 'hidden' : 'visible');
  Object.assign(state.auth, { user: null, isAuthenticated: false, isLoading: false, error: null });
  Object.assign(state.player, {
    currentStation: { _id: 'one', slug: 'radio-one', name: 'Radio One', country: 'Germany' },
    isPlaying: true, stationMeta: null, volume: .6,
  });
  state.path = '/';
  state.mobile = false;
  window.history.replaceState({}, '', '/en');
  policy = await import('../src/hooks/useSignupPrompt');
  GlobalPlayer = (await import('../src/components/global-player')).default;
});

afterEach(() => {
  cleanup();
  for (const action of [state.player.pauseStation, state.player.stopStation, state.player.resumeStation,
    state.player.playStation, state.player.previousStation, state.player.nextStation]) {
    expect(action).not.toHaveBeenCalled();
  }
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const advance = (milliseconds: number) => act(() => { vi.advanceTimersByTime(milliseconds); });
const setVisible = (visible: boolean) => act(() => {
  hidden = !visible;
  document.dispatchEvent(new Event('visibilitychange'));
});
const expectNoPrompt = () => {
  expect(screen.queryByTestId('player-signup-banner')).not.toBeInTheDocument();
  expect(screen.queryByTestId('ask-to-signup-modal')).not.toBeInTheDocument();
  expect(screen.queryByTestId('remove-ads-offer')).not.toBeInTheDocument();
  expect(screen.queryByTestId('player-premium-banner')).not.toBeInTheDocument();
};
const eligibleAt = () => Number(localStorage.getItem(policy.SIGNUP_PROMPT_STORAGE_KEY));

it('honors desktop Later across station changes, playback toggles, mobile/detail navigation and remounts', () => {
  const view = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS - 1);
  expectNoPrompt();
  advance(1);
  expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Later' }));
  expect(eligibleAt()).toBe(Date.now() + policy.SIGNUP_PROMPT_SNOOZE_MS);
  state.player.currentStation = { _id: 'two', name: 'Radio Two' };
  view.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  state.player.isPlaying = false;
  view.rerender(<GlobalPlayer />);
  state.player.isPlaying = true;
  state.path = '/station/radio-two';
  state.mobile = true;
  view.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  view.unmount();
  render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
});

it('keeps one nonmodal invitation above both desktop player layouts', () => {
  render(<GlobalPlayer />);
  const toggle = screen.getByRole('button', { name: 'Collapse player' });
  toggle.focus();
  advance(policy.SIGNUP_MODAL_DELAY_MS * 3);
  expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(toggle).toHaveFocus();
  fireEvent.click(toggle);
  expect(screen.getAllByTestId('player-signup-banner')).toHaveLength(1);
});

it.each(['later', 'signup'] as const)('shares the mobile banner %s dismissal across layouts and routes', (action) => {
  state.mobile = true;
  const view = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS - 1);
  expectNoPrompt();
  advance(1);
  expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
  if (action === 'later') {
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.getByRole('button', { name: 'Collapse player' })).toHaveFocus();
  } else fireEvent.click(screen.getByRole('link', { name: 'Sign Up' }));
  expect(eligibleAt()).toBe(Date.now() + policy.SIGNUP_PROMPT_SNOOZE_MS);
  expectNoPrompt();
  state.mobile = false;
  view.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  state.path = '/station/radio-one';
  view.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  for (let attempt = 0; attempt < 3; attempt++) {
    state.player.isPlaying = false;
    view.rerender(<GlobalPlayer />);
    state.player.currentStation = { _id: `another-${attempt}`, name: `Another Radio ${attempt}` };
    state.player.isPlaying = true;
    view.rerender(<GlobalPlayer />);
    advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
    expectNoPrompt();
  }
  view.unmount();
  render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
});

it('snoozes the desktop signup action before navigating to signup', () => {
  render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  fireEvent.click(screen.getByRole('link', { name: 'Sign Up' }));
  expect(eligibleAt()).toBe(Date.now() + policy.SIGNUP_PROMPT_SNOOZE_MS);
  expectNoPrompt();
});

it.each([false, true])('uses a single signup dialog on the detail page after chat closes (mobile=%s)', mobile => {
  state.mobile = mobile;
  state.path = '/station/radio-one';
  const page = render(<><GlobalPlayer /><div id="station-live-chat" /></>);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  expect(eligibleAt()).toBe(0);
  page.rerender(<><GlobalPlayer /></>);
  advance(1000);
  expect(screen.getByTestId('ask-to-signup-modal')).toBeInTheDocument();
  expect(screen.getByTestId('signup-modal-signup-button')).toHaveAttribute('href', '/en/signup');
  expect(screen.queryByTestId('global-player-wrapper')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId('signup-modal-later-button'));
  expect(eligibleAt()).toBe(Date.now() + policy.SIGNUP_PROMPT_SNOOZE_MS);
  expectNoPrompt();
});

it('lets the guest prompt run when the always-open desktop room is idle', () => {
  state.path = '/station/radio-one';
  render(<><GlobalPlayer />
    <button className="station-chat-handle" aria-expanded="true" aria-controls="station-live-chat" />
    <div id="station-live-chat" data-docked><input aria-label="Draft" /></div>
  </>);
  const input = screen.getByLabelText('Draft');
  input.focus();
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  input.blur();
  advance(1000);
  expect(screen.getByTestId('ask-to-signup-modal')).toBeInTheDocument();
});

it('offers free members the plan picker without a signup prompt or a playback action', () => {
  state.auth.user = { _id: 'free-a' };
  state.auth.isAuthenticated = true;
  const page = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Remove ads');
  expect(screen.getByRole('link', { name: 'Go Premium' })).toHaveAttribute('href', '/en?offer=premium_yearly');
  expect(screen.getByRole('status')).toHaveTextContent(/5.99.*Renews yearly/);
  expect(state.checkout).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Remove ads' }));
  expect(state.checkout).toHaveBeenCalledWith('remove_ads');
  expect(screen.queryByTestId('player-signup-banner')).toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expectNoPrompt();
  page.unmount();
  render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expectNoPrompt();
});

it('limits the dialog to once per 72 hours and falls back to a daily banner for free members', () => {
  state.auth.user = { _id: 'free-a' };
  state.auth.isAuthenticated = true;
  const first = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expect(screen.getByTestId('remove-ads-offer')).toBeInTheDocument();
  first.unmount();
  const second = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expectNoPrompt();
  second.unmount();
  advance(policy.SIGNUP_PROMPT_INTERVAL_MS);
  state.path = '/station/radio-one';
  const detail = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expectNoPrompt();
  state.path = '/radios';
  detail.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expect(screen.getByTestId('player-premium-banner')).toHaveTextContent('Go Premium');
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('uses a separate quota when accounts change and closes immediately on upgrade', () => {
  state.auth.user = { _id: 'free-a' };
  state.auth.isAuthenticated = true;
  const page = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  state.auth.user = { _id: 'free-b' };
  page.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expect(screen.getByTestId('remove-ads-offer')).toBeInTheDocument();
  state.auth.user.subscription = { isActive: true, plan: 'premium_lifetime' };
  page.rerender(<GlobalPlayer />);
  expectNoPrompt();
});

it.each([
  { plan: 'premium_lifetime', isActive: true },
  { plan: 'remove_ads', isActive: true, platform: 'paddle', expiresAt: null, paddleBillingKind: 'one_time' },
  { plan: 'premium_monthly', isActive: true, expiresAt: '2027-01-01' },
])('skips all automatic invitations for $plan', subscription => {
  state.auth.user = { _id: 'paid', subscription };
  state.auth.isAuthenticated = true;
  render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 3);
  expectNoPrompt();
});

it('avoids covering an expanded mini-chat, a form field or an open dialog', () => {
  const page = render(<><GlobalPlayer /><aside className="web-chat-dock" data-expanded="true" /></>);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expectNoPrompt();
  page.rerender(<><GlobalPlayer /><input aria-label="search" /></>);
  screen.getByRole('textbox').focus();
  advance(policy.SIGNUP_IDLE_MS);
  expectNoPrompt();
  page.rerender(<><GlobalPlayer /><div role="dialog" data-state="open" /></>);
  advance(policy.SIGNUP_IDLE_MS);
  expectNoPrompt();
  page.rerender(<><GlobalPlayer /></>);
  advance(1000);
  expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
});

it('rotates a guest from the mini-player banner to the catalog popup on a later visit', () => {
  const first = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  fireEvent.click(screen.getByRole('button', { name: 'Later' }));
  first.unmount();
  advance(policy.SIGNUP_PROMPT_SNOOZE_MS);
  render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS);
  expect(screen.getByTestId('ask-to-signup-modal')).toBeInTheDocument();
  expect(screen.queryByTestId('player-signup-banner')).toBeNull();
});

it('waits for activity and an open country picker before showing the invitation', () => {
  const { rerender } = render(<><GlobalPlayer /><div data-country-dropdown /></>);
  advance(policy.SIGNUP_MODAL_DELAY_MS - 1000);
  fireEvent.pointerDown(document.body);
  advance(1000);
  expectNoPrompt();
  advance(policy.SIGNUP_IDLE_MS);
  expectNoPrompt();
  expect(eligibleAt()).toBe(0);
  rerender(<><GlobalPlayer /></>);
  advance(1000);
  expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
});

it('persists impressions for a day and Later for a week across reloads, then allows a new invitation', async () => {
  const first = renderHook(() => policy.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(1000);
  expect(first.result.current.isOpen).toBe(true);
  const impressionExpiry = eligibleAt();
  expect(impressionExpiry).toBe(Date.now() + policy.SIGNUP_PROMPT_INTERVAL_MS);
  first.unmount();
  vi.resetModules();
  const reloaded = await import('../src/hooks/useSignupPrompt');
  const second = renderHook(() => reloaded.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(2000);
  expect(second.result.current.isOpen).toBe(false);
  second.unmount();
  vi.setSystemTime(impressionExpiry);
  const third = renderHook(() => reloaded.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(1000);
  expect(third.result.current.isOpen).toBe(true);
  act(() => third.result.current.dismiss());
  const snoozeExpiry = eligibleAt();
  third.unmount();
  vi.resetModules();
  const afterSnooze = await import('../src/hooks/useSignupPrompt');
  vi.setSystemTime(snoozeExpiry - 1);
  const fourth = renderHook(() => afterSnooze.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  expect(fourth.result.current.isOpen).toBe(false);
  fourth.unmount();
  vi.setSystemTime(snoozeExpiry);
  const fifth = renderHook(() => afterSnooze.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(1000);
  expect(fifth.result.current.isOpen).toBe(true);
});

it.each(['paused', 'loading', 'authenticated', 'auth-error', 'no-station', 'signup', 'auth-route'] as const)(
  'cancels pending invitations while %s, with a fresh delay when eligible again', condition => {
    const view = render(<GlobalPlayer />);
    advance(policy.SIGNUP_MODAL_DELAY_MS - 1000);
    if (condition === 'paused') state.player.isPlaying = false;
    if (condition === 'loading') state.auth.isLoading = true;
    if (condition === 'authenticated') state.auth.isAuthenticated = true;
    if (condition === 'auth-error') state.auth.error = new Error('Unavailable');
    if (condition === 'no-station') state.player.currentStation = null;
    if (condition === 'signup') state.path = '/signup';
    if (condition === 'auth-route') state.path = '/auth/forgot-password';
    view.rerender(<GlobalPlayer />);
    advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
    expectNoPrompt();
    Object.assign(state.auth, { user: null, isAuthenticated: false, isLoading: false, error: null });
    state.player.isPlaying = true;
    state.player.currentStation = { _id: 'one', name: 'Radio One' };
    state.path = '/';
    view.rerender(<GlobalPlayer />);
    advance(policy.SIGNUP_MODAL_DELAY_MS - 1);
    expectNoPrompt();
    advance(1);
    expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
  },
);

it('does not accumulate background time or reshow an invitation after hiding and returning', () => {
  const view = render(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS - 1000);
  setVisible(false);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
  setVisible(true);
  advance(policy.SIGNUP_MODAL_DELAY_MS - 1);
  expectNoPrompt();
  advance(1);
  expect(screen.getByTestId('player-signup-banner')).toBeInTheDocument();
  setVisible(false);
  expectNoPrompt();
  setVisible(true);
  view.rerender(<GlobalPlayer />);
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expectNoPrompt();
});

it('closes an open invitation after another tab dismisses and rechecks storage before a pending delivery', async () => {
  const first = renderHook(() => policy.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(1000);
  expect(first.result.current.isOpen).toBe(true);
  const later = Date.now() + policy.SIGNUP_PROMPT_SNOOZE_MS;
  act(() => {
    localStorage.setItem(policy.SIGNUP_PROMPT_STORAGE_KEY, String(later));
    window.dispatchEvent(new StorageEvent('storage', { key: policy.SIGNUP_PROMPT_STORAGE_KEY, newValue: String(later) }));
  });
  expect(first.result.current.isOpen).toBe(false);
  first.unmount();
  localStorage.clear();
  vi.resetModules();
  const newTab = await import('../src/hooks/useSignupPrompt');
  const second = renderHook(() => newTab.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(500);
  localStorage.setItem(policy.SIGNUP_PROMPT_STORAGE_KEY, String(later));
  advance(500);
  expect(second.result.current.isOpen).toBe(false);
});

it('shows at most one invitation when multiple players mount together in StrictMode', () => {
  const pair = renderHook(() => ({
    first: policy.useSignupPrompt({ eligible: true, delayMs: 1000 }),
    second: policy.useSignupPrompt({ eligible: true, delayMs: 1000 }),
  }), { wrapper: ({ children }) => <StrictMode>{children}</StrictMode> });
  advance(1000);
  expect([pair.result.current.first.isOpen, pair.result.current.second.isOpen].filter(Boolean)).toHaveLength(1);
  act(() => (pair.result.current.first.isOpen ? pair.result.current.first : pair.result.current.second).dismiss());
  expect(pair.result.current.first.isOpen).toBe(false);
  expect(pair.result.current.second.isOpen).toBe(false);
});

it('retains Later across remounts when both browser storage reads and writes throw', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Blocked', 'QuotaExceededError'); });
  const first = renderHook(() => policy.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(1000);
  expect(first.result.current.isOpen).toBe(true);
  act(() => first.result.current.dismiss());
  first.unmount();
  const second = renderHook(() => policy.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expect(second.result.current.isOpen).toBe(false);
});

it('retains Later when storage writes succeed but subsequent reads fail', () => {
  const first = renderHook(() => policy.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(1000);
  act(() => first.result.current.dismiss());
  expect(eligibleAt()).toBe(Date.now() + policy.SIGNUP_PROMPT_SNOOZE_MS);
  first.unmount();
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
  const second = renderHook(() => policy.useSignupPrompt({ eligible: true, delayMs: 1000 }));
  advance(policy.SIGNUP_MODAL_DELAY_MS * 2);
  expect(second.result.current.isOpen).toBe(false);
});


it('mini-player volume uses shared playback state and updates its provider', () => {
  state.auth.isAuthenticated = true;
  const view = render(<GlobalPlayer />);
  const volume = screen.getByRole('slider', { name: 'Volume' });
  expect(volume).toHaveValue('60');
  fireEvent.change(volume, { target: { value: '25' } });
  expect(state.player.setVolume).toHaveBeenCalledWith(.25);
  state.player.volume = .25;
  view.rerender(<GlobalPlayer />);
  expect(volume).toHaveValue('25');
});

it.each([false, true])('mini-player collapse preserves playback and exposes full truncated metadata (mobile=%s)', mobile => {
  state.mobile = mobile;
  state.auth.isAuthenticated = true;
  const name = 'A very long radio station name for the compact player';
  const title = 'A very long track title that must not overlap the player controls';
  state.player.currentStation = { ...state.player.currentStation, name };
  state.player.stationMeta = { artist: 'Artist', title };
  const { rerender } = render(<GlobalPlayer />);
  expect(screen.getByTitle(name)).toHaveAttribute('href', '/en/station/radio-one');
  expect(screen.getByTitle(`Artist - ${title}`)).toHaveTextContent(title);
  fireEvent.click(screen.getByRole('button', { name: 'Collapse player' }));
  expect(screen.getByRole('button', { name: 'Expand player' })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByTitle(`Artist - ${title}`)).toBeVisible();
  const indicator = screen.getByTestId('global-player').querySelector('.mini-player-equalizer');
  expect(indicator).toHaveClass('mini-player-equalizer--playing');
  state.player.isPlaying = false;
  rerender(<GlobalPlayer />);
  expect(indicator).not.toHaveClass('mini-player-equalizer--playing');
  expect(screen.getByTitle('Paused')).toBeVisible();
  state.player.isPlaying = true;
  rerender(<GlobalPlayer />);
  fireEvent.click(screen.getByRole('button', { name: 'Expand player' }));
  expect(screen.getByRole('button', { name: 'Collapse player' })).toHaveAttribute('aria-expanded', 'true');
  expect(state.player.isPlaying).toBe(true);
});
