import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../src/lib/queryClient';
import { TooltipProvider } from '../src/components/ui/tooltip';
import AdminCoverage from '../src/pages/admin/coverage';

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { _id: 'admin', role: 'admin' } }) }));
vi.mock('@/hooks/useAdminViewPrefs', () => ({
  useAdminViewPrefs: (_key: string, defaults: unknown) => ({ prefs: defaults, setPrefs: vi.fn(), reset: vi.fn(), loaded: true }),
}));

const network = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const settings = {
  stored: { thresholdPp: 4, minStations: 25, webhookUrl: null },
  defaults: { thresholdPp: 5, minStations: 20 },
  effective: { thresholdPp: 4, minStations: 25, webhookUrl: null, source: { thresholdPp: 'stored', minStations: 'stored', webhookUrl: 'default' } },
};

function page(element: React.ReactElement) {
  return render(<QueryClientProvider client={queryClient}><TooltipProvider>{element}</TooltipProvider></QueryClientProvider>);
}

beforeEach(() => {
  queryClient.clear();
  queryClient.setDefaultOptions({ ...queryClient.getDefaultOptions(), queries: { ...queryClient.getDefaultOptions().queries, retry: false } });
  sessionStorage.setItem('_mrt_oat', 'test-admin-token');
  network.mockReset();
  vi.stubGlobal('fetch', network);
});

afterEach(() => {
  queryClient.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('recovers coverage settings from an API failure and distinguishes failed audit history from empty history', async () => {
  let settingsReady = false;
  network.mockImplementation(async url => {
    if (url.endsWith('/settings/coverage-drop-alert')) return settingsReady ? Response.json(settings) : new Response('', { status: 503 });
    if (url.includes('/history')) return new Response('', { status: 503 });
    if (url.includes('/by-country')) return Response.json({ countries: [] });
    if (url.includes('/trends')) return Response.json({ trends: {} });
    if (url.includes('/backfill-status')) return Response.json({ status: null, history: [] });
    return Response.json({ alert: null });
  });
  page(<AdminCoverage />);
  const card = await screen.findByTestId('card-coverage-drop-settings');
  expect(await within(card).findByRole('button', { name: 'Retry settings' })).toBeVisible();
  expect(within(card).queryByText('Loading settings…')).not.toBeInTheDocument();
  settingsReady = true;
  fireEvent.click(within(card).getByRole('button', { name: 'Retry settings' }));
  expect(await within(card).findByTestId('input-coverage-drop-threshold')).toHaveValue(4);
  fireEvent.click(within(card).getByRole('button', { name: 'Recent changes' }));
  expect(await within(card).findByText('Settings history could not load.')).toBeVisible();
  fireEvent.click(screen.getByTestId('button-coverage-drop-ack-history-toggle'));
  expect(await screen.findByText('Acknowledgement history could not load.')).toBeVisible();
});
