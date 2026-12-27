import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';
import Footer from '../src/components/layout/footer';
import { getWebAnalyticsCopy } from '../src/lib/web-analytics-copy';

const state = vi.hoisted(() => ({
  language: 'en', configured: true,
  station: { id: 'playing-station' } as { id: string } | null,
  choice: 'unknown' as 'unknown' | 'denied' | 'granted',
}));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => ({ currentStation: state.station }) }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({
  t: (_key: string, fallback: string) => fallback, isLoading: false,
}) }));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({
  currentLanguage: state.language, changeLanguage: vi.fn(), getLocalizedUrl: (path: string) => `/${state.language}${path}`,
}) }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: [] }) }));
vi.mock('@/components/ads/DeferredAdSenseUnit', () => ({ default: () => null }));
vi.mock('@/lib/google-tag-manager', () => ({
  isGoogleMeasurementConfigured: () => state.configured,
  isGoogleMeasurementLocked: () => false,
  pauseGoogleMeasurementForCmp: vi.fn(),
}));
vi.mock('@/lib/web-analytics-consent', () => ({
  getWebAnalyticsConsent: () => state.choice,
  setWebAnalyticsConsent: vi.fn(),
  subscribeWebAnalyticsConsent: () => () => {},
}));

beforeEach(() => {
  state.language = 'en'; state.configured = true;
  state.station = { id: 'playing-station' }; state.choice = 'unknown';
  delete (window as any).googlefc;
});
afterEach(() => { cleanup(); delete (window as any).googlefc; });

it.each(ACTIVE_SITEMAP_LANGUAGES)('%s: keeps privacy settings and player spacing without a prompt', language => {
  state.language = language;
  render(<Footer />);
  const footer = screen.getByRole('contentinfo');
  expect(screen.queryByTestId('web-analytics-notice')).toBeNull();
  expect(footer.querySelector('.footer-main__inner')).not.toBeNull();
  expect(screen.getByTestId('privacy-settings')).toHaveAttribute('dir', getWebAnalyticsCopy(language).direction);
  expect(footer.getAttribute('style')).toContain('144px');
  expect(footer.getAttribute('style')).toContain('safe-area-inset-bottom');
  expect(screen.getByRole('link', { name: 'Privacy Policy', exact: true })).toHaveAttribute('href', `/${language}/privacy-policy`);
  expect(screen.getByTestId('privacy-settings')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('leaves all existing footer geometry untouched when no notice is eligible', () => {
  const view = render(<Footer />);
  const footer = screen.getByRole('contentinfo');
  expect(screen.queryByTestId('web-analytics-notice')).toBeNull();
  const markup = footer.innerHTML;
  const style = footer.getAttribute('style');
  state.configured = false;
  view.rerender(<Footer />);
  expect(footer.getAttribute('style')).toBe(style);
  expect(screen.queryByTestId('privacy-settings')).toBeNull();
  expect(footer.querySelector('.footer-main__inner')).not.toBeNull();
  expect(markup).toContain('footer-privacy-settings');
});

it('opens settings only after an explicit footer action and does not change the current player identity', async () => {
  render(<Footer />);
  const station = state.station;
  fireEvent.click(screen.getByTestId('privacy-settings'));
  expect(await screen.findByRole('dialog')).toBeVisible();
  expect(state.station).toBe(station);
  expect(screen.getByRole('contentinfo', { hidden: true }).getAttribute('style')).toContain('144px');
});

describe('AdSense privacy entry at the end of the page', () => {
  const hosts: HTMLElement[] = [];
  function shadow() {
    const host = document.createElement('div');
    hosts.push(host);
    document.body.append(host);
    return host.attachShadow({ mode: 'open' });
  }
  afterEach(() => hosts.splice(0).forEach(host => host.remove()));

  const control = '<div class="ipr-container"><button class="ipr-button">Privacy and cookie settings</button><div class="ipr-info">Managed by Google. CMP ID: 300</div></div>';

  it('keeps both preference actions, the original handler, disclosure and focus intact', () => {
    const root = shadow();
    root.innerHTML = control;
    const button = root.querySelector('button')!;
    const click = vi.fn();
    button.addEventListener('click', click);
    button.focus();
    const view = render(<React.StrictMode><Footer /></React.StrictMode>);
    expect(root.querySelectorAll('style')).toHaveLength(1);
    expect(root.querySelector('style')?.textContent).toContain('background: #000');
    expect(root.querySelector('style')?.textContent).not.toMatch(/display:\s*none|visibility:\s*hidden|pointer-events|opacity:/);
    expect(root.activeElement).toBe(button);
    expect(screen.getByTestId('privacy-settings')).toBeVisible();
    expect(click).not.toHaveBeenCalled();
    button.click();
    expect(click).toHaveBeenCalledOnce();
    view.unmount();
    expect(root.innerHTML).toBe(control);
  });

  it('handles deferred and replaced controls and leaves other widgets unmodified', async () => {
    const view = render(<Footer />);
    const toolbar = shadow();
    toolbar.innerHTML = '<div id="ft-floating-toolbar"><button>Preferences</button></div>';
    const root = shadow();
    await Promise.resolve();
    root.innerHTML = control;
    await Promise.resolve();
    expect(root.querySelectorAll('style')).toHaveLength(1);
    expect(toolbar.querySelector('style')).toBeNull();
    root.innerHTML = '<div role="dialog">Choices</div>';
    await Promise.resolve();
    expect(root.querySelector('style')).toBeNull();
    const replacement = shadow();
    replacement.innerHTML = control;
    await Promise.resolve();
    expect(replacement.querySelectorAll('style')).toHaveLength(1);
    view.unmount();
    replacement.innerHTML = control;
    await Promise.resolve();
    expect(replacement.querySelector('style')).toBeNull();
  });
});
