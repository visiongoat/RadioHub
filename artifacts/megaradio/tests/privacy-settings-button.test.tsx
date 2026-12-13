import React, { StrictMode } from 'react';
import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import PrivacySettingsButton, { PRIVACY_SETTINGS_LABELS } from '../src/components/ads/PrivacySettingsButton';
import { ACTIVE_SITEMAP_LANGUAGES } from '@workspace/seo-shared/seo-config';
import { pauseGoogleMeasurementForCmp } from '../src/lib/google-tag-manager';

vi.mock('../src/lib/google-tag-manager', () => ({
  pauseGoogleMeasurementForCmp: vi.fn(),
  isGoogleMeasurementConfigured: () => false,
  isGoogleMeasurementLocked: () => false,
  publicMeasurementUrl: () => null,
}));
vi.mock('../src/lib/web-analytics-consent', () => ({
  getWebAnalyticsConsent: () => 'unknown',
  setWebAnalyticsConsent: vi.fn(),
  subscribeWebAnalyticsConsent: () => () => {},
}));

const host = window as any;
afterEach(() => { cleanup(); delete host.googlefc; vi.clearAllMocks(); });

it('waits without loading scripts, timers, or changing visitor consent', () => {
  delete host.googlefc;
  const scripts = document.scripts.length;
  render(<PrivacySettingsButton language="de" />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.scripts.length).toBe(scripts);
  expect(host.googlefc.callbackQueue).toHaveLength(2);
});

it('uses the documented queue only after a visitor clicks, keeping the Google instance', () => {
  const show = vi.fn();
  const queue = { push: vi.fn((entry: any) => typeof entry === 'function' ? entry() : Object.values(entry).forEach((callback: any) => callback())) };
  const api = host.googlefc = { callbackQueue: queue, showRevocationMessage: show };
  render(<PrivacySettingsButton language="de" />);
  expect(show).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: PRIVACY_SETTINGS_LABELS.de }));
  expect(host.googlefc).toBe(api);
  expect(show).toHaveBeenCalledTimes(1);
  expect(pauseGoogleMeasurementForCmp).toHaveBeenCalledTimes(1);
  expect(vi.mocked(pauseGoogleMeasurementForCmp).mock.invocationCallOrder[0]).toBeLessThan(show.mock.invocationCallOrder[0]);
  expect(queue.push).toHaveBeenCalledTimes(3);
});

it('covers every supported site locale without English fallback', () => {
  expect(Object.keys(PRIVACY_SETTINGS_LABELS).sort()).toEqual([...ACTIVE_SITEMAP_LANGUAGES].sort());
  for (const language of ACTIVE_SITEMAP_LANGUAGES.filter(code => code !== 'en')) {
    expect(PRIVACY_SETTINGS_LABELS[language]).not.toBe(PRIVACY_SETTINGS_LABELS.en);
  }
});

it('handles a delayed API and StrictMode cleanup without automatically reopening consent', () => {
  host.googlefc = { callbackQueue: [] };
  const view = render(<StrictMode><PrivacySettingsButton language="tr" /></StrictMode>);
  const show = host.googlefc.showRevocationMessage = vi.fn();
  act(() => host.googlefc.callbackQueue.forEach((entry: any) => Object.values(entry).forEach((callback: any) => callback())));
  expect(screen.getByRole('button', { name: PRIVACY_SETTINGS_LABELS.tr })).toBeVisible();
  expect(show).not.toHaveBeenCalled();
  view.unmount();
  act(() => host.googlefc.callbackQueue.forEach((entry: any) => Object.values(entry).forEach((callback: any) => callback())));
  expect(show).not.toHaveBeenCalled();
});

it('does not expose a broken action when the consent API is unavailable', () => {
  host.googlefc = { callbackQueue: { push: (entry: any) => Object.values(entry).forEach((callback: any) => callback()) } };
  render(<PrivacySettingsButton language="de" />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('can reopen at API readiness without waiting for consent data or a previous decision', () => {
  const show = vi.fn();
  const pendingData: unknown[] = [];
  host.googlefc = { showRevocationMessage: show, callbackQueue: {
    push(entry: any) { if (typeof entry === 'function') pendingData.push(entry); else entry.CONSENT_API_READY?.(); },
  } };
  render(<PrivacySettingsButton language="tr" />);
  fireEvent.click(screen.getByTestId('privacy-settings'));
  expect(show).toHaveBeenCalledTimes(1);
  expect(pendingData).toHaveLength(0);
});

it('handles revocation registration after API readiness, when consent data becomes available', () => {
  const dataReady: Array<() => void> = [];
  host.googlefc = { callbackQueue: { push(entry: any) {
    entry.CONSENT_API_READY?.();
    if (entry.CONSENT_DATA_READY) dataReady.push(entry.CONSENT_DATA_READY);
  } } };
  render(<PrivacySettingsButton language="de" />);
  expect(screen.queryByRole('button')).toBeNull();
  const show = host.googlefc.showRevocationMessage = vi.fn();
  act(() => dataReady.forEach(callback => callback()));
  expect(screen.getByTestId('privacy-settings')).toBeVisible();
  expect(show).not.toHaveBeenCalled();
});

it('recognizes an already callable revocation API even before its queue drains', () => {
  const show = vi.fn();
  host.googlefc = { showRevocationMessage: show, callbackQueue: [] };
  render(<PrivacySettingsButton language="de" />);
  expect(screen.getByTestId('privacy-settings')).toBeVisible();
  expect(show).not.toHaveBeenCalled();
});
