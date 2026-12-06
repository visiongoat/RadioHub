import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MobileAppRecommendation, useMobileAppRecommendation } from '@/components/layout/mobile-app-recommendation';
import { ANDROID_APP_LISTING } from '@/lib/application-downloads';

const browser = vi.hoisted(() => ({ isMobile: true }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => browser.isMobile }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr' }) }));

const relatedApps = vi.fn();
const manifest = document.createElement('link');
const android = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/142 Mobile Safari/537.36';

function AppRecommendation() {
  const { visible, dismiss } = useMobileAppRecommendation(true);
  return visible ? <MobileAppRecommendation onDismiss={dismiss} /> : null;
}

beforeEach(() => {
  manifest.rel = 'manifest';
  manifest.href = '/manifest.json';
  document.head.append(manifest);
  browser.isMobile = true;
  localStorage.clear();
  relatedApps.mockReset().mockResolvedValue([]);
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(android);
  Object.defineProperty(navigator, 'getInstalledRelatedApps', { configurable: true, value: relatedApps });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
});

afterEach(() => {
  manifest.remove();
  cleanup();
  Reflect.deleteProperty(navigator, 'getInstalledRelatedApps');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('waits for a page with the Android app manifest', () => {
  manifest.remove();
  render(<AppRecommendation />);
  expect(relatedApps).not.toHaveBeenCalled();
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});

it('offers the verified Android listing and remembers dismissal across visits', async () => {
  const view = render(<AppRecommendation />);
  expect(await screen.findByRole('link', { name: 'İndir' })).toHaveAttribute('href', ANDROID_APP_LISTING);
  fireEvent.click(screen.getByRole('button', { name: 'Uygulama önerisini kapat' }));
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  view.unmount();
  render(<AppRecommendation />);
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  expect(relatedApps).toHaveBeenCalledTimes(1);
});

it('hides the suggestion when returning with MegaRadio installed', async () => {
  render(<AppRecommendation />);
  await screen.findByRole('link', { name: 'İndir' });
  relatedApps.mockResolvedValue([{ platform: 'play', id: 'com.megaradio' }]);
  await act(async () => { window.dispatchEvent(new Event('pageshow')); });
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});

it('does not show a recommendation on iOS, on desktop, or when detection fails', async () => {
  const userAgent = vi.spyOn(navigator, 'userAgent', 'get');
  userAgent.mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) Mobile Safari/604.1');
  const ios = render(<AppRecommendation />);
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  ios.unmount();
  userAgent.mockReturnValue(android);
  browser.isMobile = false;
  const desktop = render(<AppRecommendation />);
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  desktop.unmount();
  expect(relatedApps).not.toHaveBeenCalled();
  browser.isMobile = true;
  relatedApps.mockRejectedValue(new Error('Unavailable'));
  await act(async () => { render(<AppRecommendation />); });
  expect(relatedApps).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
});
