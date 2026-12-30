import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { initialCopy } from '@workspace/seo-shared/page-editor';
import AdminPages from '../src/pages/admin/pages';
import { getStationUrl } from '../src/utils/slugs';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});
it('uses the stored identity before considering the name for a station link', () => {
  window.history.replaceState({}, '', '/tr');
  expect(getStationUrl({ name: 'Sam FM', slug: 'sam-fm-tr', _id: 'id' })).toBe('/tr/istasyon/sam-fm-tr');
  expect(getStationUrl({ name: 'Sam FM', _id: 'abc123' })).toBe('/tr/istasyon/abc123');
});

it('validates the draft and keeps publication a separate, scoped action', async () => {
  window.history.replaceState({}, '', '/admin/pages/station?locale=tr&country=AT');
  const calls: any[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      const route = new URL(url, location.origin);
      const payload = JSON.parse(String(options.body || '{}'));
      if (options.method === 'PUT') calls.push([route.pathname + route.search, payload]);
      const data = route.pathname.endsWith('/pages')
        ? {
            pages: [
              {
                id: 'station',
                name: 'Station detail',
                paths: { tr: '/tr/istasyon/[slug]' },
                pattern: '/station/[slug]',
              },
            ],
            countries: [{ code: 'AT', name: 'Austria', count: 5 }],
            languages: [{ code: 'tr', name: 'Türkçe' }],
            states: [],
          }
        : { revision: payload.action ? 1 : 0, draft: payload.copy ?? null, published: null };
      return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminPages />
    </QueryClientProvider>,
  );
  const editor = await screen.findByLabelText('SEO JSON');
  expect(screen.getByText('/tr/istasyon/[slug]')).toBeInTheDocument();
  fireEvent.change(editor, { target: { value: JSON.stringify({ ...initialCopy, robots: 'index' }) } });
  expect(screen.getByRole('alert')).toHaveTextContent('Check the fields');
  expect(screen.getByText('Save draft')).toBeDisabled();
  const copy = { ...initialCopy, title: '{{station_name}} radyosunu dinle' };
  fireEvent.change(editor, { target: { value: JSON.stringify(copy) } });
  expect(screen.getByText('Publish')).toBeDisabled();
  fireEvent.click(screen.getByText('Save draft'));
  await waitFor(() => expect(screen.getByText('Publish')).toBeEnabled());
  const path = '/api/admin/pages/station/tr?country=AT';
  expect(calls).toEqual([[path, { action: 'save', copy, revision: 0 }]]);
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  fireEvent.click(screen.getByText('Publish'));
  expect(calls.length).toBe(1);
  fireEvent.click(screen.getByText('Publish'));
  await waitFor(() => expect(calls[1]).toEqual([path, { action: 'publish', revision: 1 }]));
  client.clear();
});

it('inspects the selected station across languages without mistaking a draft or redirect for a public page', async () => {
  window.history.replaceState({}, '', '/admin/pages/station?lang=en&preview=1&sample=radio-alpen-de');
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      const { pathname } = new URL(url, location.origin);
      const payload = JSON.parse(String(options.body || '{}'));
      let data: unknown;
      if (pathname.endsWith('/pages')) {
        data = {
          pages: [
            {
              id: 'station',
              name: 'Station detail',
              pattern: '/station/[slug]',
              paths: { en: '/en/station/[slug]', tr: '/tr/istasyon/[slug]' },
            },
          ],
          countries: [],
          languages: [
            { code: 'en', name: 'English' },
            { code: 'tr', name: 'Türkçe' },
          ],
          states: [],
        };
      } else if (pathname.endsWith('/station-samples')) {
        data = {
          items: [
            { id: '1', name: 'Radio Alpen', slug: 'radio-alpen', code: 'AT' },
            { id: '2', name: 'Radio Alpen', slug: 'radio-alpen-de', code: 'DE' },
          ],
        };
      } else if (pathname.endsWith('/preview')) {
        const current = payload.mode === 'current';
        const tr = pathname.endsWith('/tr/preview');
        calls.push([payload.params.slug, tr ? 'tr' : 'en', current ? 'current' : 'draft'].join('/'));
        data = {
          path: '/en/station/radio-alpen-de',
          title: current ? 'Published title' : 'Draft title',
          canonical: 'https://themegaradio.com/en/station/radio-alpen-de',
          robots: 'index, follow',
          redirect: tr ? '/en/station/radio-alpen-de' : undefined,
          stationInfo: { name: 'Radio Alpen', country: 'Germany', countryCode: 'DE', source: 'full' },
        };
      } else {
        data = { revision: 1, published: null, draft: pathname.endsWith('/tr') ? initialCopy : null };
      }
      return Response.json(data);
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AdminPages />
    </QueryClientProvider>,
  );
  expect(await screen.findByText('Published title')).toBeInTheDocument();
  expect(screen.getByLabelText('Sample station')).toHaveValue('radio-alpen-de');
  expect(screen.getByText('From full description')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Türkçe/ }));
  expect(await screen.findByText('Preview draft')).toBeInTheDocument();
  expect(window.location.search).toBe('?locale=tr&preview=1&sample=radio-alpen-de');
  fireEvent.click(screen.getByText('Preview draft'));
  expect(await screen.findByText('Draft title')).toBeInTheDocument();
  expect(screen.queryByText('Canonical')).not.toBeInTheDocument();
  expect(screen.getByText(/Current rules redirect/)).toBeInTheDocument();

  expect(calls).toEqual([
    'radio-alpen-de/en/current',
    'radio-alpen-de/tr/current',
    'radio-alpen-de/tr/draft',
  ]);
  client.clear();
});
