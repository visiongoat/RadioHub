import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import StationRequestDialog, { FooterRightsDialog } from '../src/components/stations/StationRequestDialog';
import { Dialog, DialogTrigger } from '../src/components/ui/dialog';
import StationRequests from '../src/pages/admin/station-requests';

vi.mock('../src/hooks/useTranslation', () => ({
  useTranslation: () => ({ language: 'tr', t: (_key: string, fallback: string) => fallback }),
}));
vi.mock('../src/components/ui/station-logo', () => ({ StationLogo: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('returns from a request to the same station, then restores focus to the owner link', async () => {
  const request = vi.fn(async () => Response.json({ question: '3 + 2', challenge: 'test' }));
  vi.stubGlobal('fetch', request);
  const user = userEvent.setup();
  render(
    <Dialog>
      <DialogTrigger>Bu radyonun sahibi misiniz?</DialogTrigger>
      <StationRequestDialog station={{ _id: 'demo', name: 'Demo FM' }} />
    </Dialog>,
  );
  const owner = screen.getByRole('button', { name: 'Bu radyonun sahibi misiniz?' });
  await user.click(owner);
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Bu radyo için ne yapmak istiyorsunuz?');
  await user.click(screen.getByRole('button', { name: 'Bilgileri güncelle' }));
  expect(screen.getByRole('heading', { name: 'Bilgileri güncelle' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Geri' }));
  expect(screen.getByRole('heading', { name: 'Radyo başvurusu' })).toHaveFocus();
  expect(screen.getByText('Demo FM')).toBeVisible();
  expect(request).not.toHaveBeenCalled();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(owner).toHaveFocus());
});

it('lets listeners propose a genre correction and preserves it when returning from review', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/genres/precomputed')
    ? Response.json({ data: [{ slug: 'jazz', name: 'Jazz' }], totalPages: 1 })
    : Response.json({ question: '3 + 2', challenge: 'test' })));
  const user = userEvent.setup();
  render(<Dialog open><StationRequestDialog suggest station={{ _id: 'demo', name: 'Demo FM', tags: 'pop,rock' }} /></Dialog>);
  await user.click(screen.getByRole('button', { name: 'Türler' }));
  await user.click(screen.getByRole('button', { name: 'Devam et' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('En az bir bilgiyi değiştir.');
  await user.click(screen.getByRole('button', { name: /rock/i, pressed: true }));
  await user.click(await screen.findByRole('button', { name: /caz|jazz/i, pressed: false }));
  await user.click(screen.getByRole('button', { name: 'Devam et' }));
  expect(screen.getByText(/pop, (caz|jazz)/i)).toBeVisible();
  expect(screen.getByRole('checkbox', { name: /Önerdiğim bilgiler/ })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Geri' }));
  expect(screen.getByRole('button', { name: /caz|jazz/i, pressed: true })).toBeVisible();
  expect(screen.queryByRole('button', { name: /rock/i, pressed: true })).toBeNull();
});

it.each([
  ['Radyomu doğrula', 'claim'],
  ['Bilgileri güncelle', 'update'],
  ['Radyomu kaldır', 'remove'],
  ['Hak ihlali bildir', 'rights'],
])('%s submits the selected station without automatically changing it', async (button, kind) => {
  const calls: Array<{ url: string; body: any }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/challenge')) return Response.json({ question: '3 + 2', challenge: 'challenge' });
      calls.push({ url, body: JSON.parse(String(init.body)) });
      if (kind !== 'rights' && calls.length === 1)
        return Response.json({ id: 'ticket', verify: true }, { status: 202 });
      return Response.json({ id: 'ticket' }, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  render(
    <Dialog open>
      <StationRequestDialog station={{ _id: 'demo', name: 'Demo FM' }} />
    </Dialog>,
  );
  await user.click(screen.getByRole('button', { name: button }));
  if (kind === 'update') {
    await user.click(screen.getByRole('button', { name: 'Radyo adı' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Radyo adı' }), { target: { value: 'Demo Music' } });
    await user.click(screen.getByRole('button', { name: 'Devam et' }));
    expect(screen.queryByText(/talepte bulunmaya yetkili/)).toBeNull();
  }
  if (kind === 'rights') {
    expect(screen.getByRole('checkbox', { name: /iyi niyetle/ })).toBeInTheDocument();
    expect(screen.queryByText(/talepte bulunmaya yetkili/)).toBeNull();
  }
  const answer = await screen.findByRole('textbox', { name: /Güvenlik sorusu/ });
  for (const [label, value] of [
    [/Ad soyad/, 'Test User'],
    [/E-posta/, 'person@demo.test'],
    [/Açıklama/, 'This is a test request.'],
  ] as const)
    fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
  fireEvent.change(answer, { target: { value: '5' } });
  await user.click(screen.getByRole('checkbox'));
  await user.click(
    screen.getByRole('button', { name: kind === 'rights' ? 'Bildirimi gönder' : 'Doğrulama kodu gönder' }),
  );
  expect(calls[0].url).toBe('/api/station-rights');
  expect(calls[0].body.input).toMatchObject({ kind, stationId: 'demo', attested: true });
  if (kind === 'update') expect(calls[0].body.input.changes).toEqual({ name: 'Demo Music' });
  if (kind !== 'rights') {
    expect(screen.queryByText('Başvurunuz alındı')).toBeNull();
    await user.type(await screen.findByLabelText('6 haneli kod'), '123456');
    await user.click(screen.getByRole('button', { name: 'Doğrula ve başvur' }));
    expect(calls[1].body).toEqual({ id: 'ticket', code: '123456', input: calls[0].body.input });
  }
  expect(await screen.findByText('Başvurunuz alındı')).toBeInTheDocument();
  expect(calls.map((c) => c.url)).toEqual(
    kind === 'rights' ? ['/api/station-rights'] : ['/api/station-rights', '/api/station-rights/verify'],
  );
});

it('allows new evidence after a repeated report without erasing the original form', async () => {
  let submissions = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/challenge')) return Response.json({ question: '3 + 2', challenge: 'test' });
      return ++submissions === 1
        ? Response.json({ error: 'duplicate' }, { status: 409 })
        : Response.json({ id: 'next-report' }, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  render(
    <Dialog open>
      <StationRequestDialog station={{ _id: 'demo', name: 'Demo FM' }} />
    </Dialog>,
  );
  await user.click(screen.getByRole('button', { name: 'Hak ihlali bildir' }));
  const answer = await screen.findByRole('textbox', { name: /Güvenlik sorusu/ });
  for (const [label, value] of [
    [/Ad soyad/, 'Test User'],
    [/E-posta/, 'test@demo.test'],
    [/Açıklama/, 'Original description'],
  ] as const)
    fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });
  fireEvent.change(answer, { target: { value: '5' } });
  await user.click(screen.getByRole('checkbox'));
  const send = screen.getByRole('button', { name: 'Bildirimi gönder' });
  await user.click(send);
  expect(await screen.findByRole('alert')).toHaveTextContent('zaten incelemede');
  const details = screen.getByRole('textbox', { name: /Açıklama/ });
  expect(details).toHaveValue('Original description');
  fireEvent.change(details, { target: { value: 'Additional evidence about the program' } });
  fireEvent.change(await screen.findByRole('textbox', { name: /Güvenlik sorusu/ }), {
    target: { value: '5' },
  });
  await user.click(send);
  expect(await screen.findByText('next-report')).toBeInTheDocument();
});

it('shows structured listener suggestions and their source to reviewers without requiring a note', async () => {
  const request = {
    id: 'proposal', station_id: 'demo', station_name: 'Demo FM', kind: 'update',
    name: 'Listener', email: 'listener@demo.test', details: '', status: 'pending', history: [],
    listed: true, domain_match: false, created_at: '2026-12-19T13:00:00Z', email_verified_at: '2026-12-19T13:00:00Z',
    proposed_changes: { name: 'Demo Music', genres: ['jazz', 'pop'], sourceUrl: 'https://radio.test/about' },
  };
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ requests: [request], total: 1, limit: 25 })));
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><StationRequests /></QueryClientProvider>);
  await user.click(await screen.findByRole('button', { name: 'Demo FM' }));
  const summary = screen.getByRole('region', { name: 'Proposed changes' });
  expect(summary).toHaveTextContent('Demo Music');
  expect(summary).toHaveTextContent(/jazz, pop/i);
  expect(summary).toHaveTextContent('https://radio.test/about');
  await user.selectOptions(screen.getByRole('combobox', { name: /Decision/ }), 'approved');
  expect(screen.getByRole('checkbox', { name: /verified the proposed edits/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Save review' })).toBeDisabled();
});

it('opens the exact station and requires an independent check before recording removal approval', async () => {
  const item = {
    id: 'case-01',
    station_id: 'catalog-02',
    station_name: 'Same FM',
    name: 'Test',
    kind: 'remove',
    email: 'test@demo.test',
    details: 'Removal request',
    status: 'pending',
    created_at: '2026-12-19T13:00:00Z',
    history: [],
    listed: true,
    domain_match: true,
    email_verified_at: '2026-12-19T13:00:00Z',
  };
  const writes: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'GET') return Response.json({ requests: [item], total: 1, limit: 25 });
      writes.push([url, init.method, JSON.parse(String(init.body))]);
      return Response.json({ ok: true });
    }),
  );
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StationRequests />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Same FM' }));
  expect(screen.getByRole('link', { name: /Manage station/ })).toHaveAttribute(
    'href',
    '/admin/stations?search=id%3Acatalog-02',
  );
  await user.selectOptions(screen.getByRole('combobox', { name: /Decision/ }), 'approved');
  fireEvent.change(screen.getByRole('textbox', { name: /Internal note/ }), {
    target: { value: 'Official contact verified' },
  });
  const save = screen.getByRole('button', { name: 'Save review' });
  expect(save).toBeDisabled();
  await user.click(screen.getByRole('checkbox'));
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: /Reason sent to applicant/ }), {
    target: { value: 'Publisher confirmation received.' },
  });
  await user.click(save);
  await waitFor(() =>
    expect(writes).toEqual([
      [
        '/api/admin/station-requests/case-01',
        'PATCH',
        {
          status: 'approved',
          note: 'Official contact verified',
          publicReason: 'Publisher confirmation received.',
          authorityChecked: true,
          version: 0,
        },
      ],
    ]),
  );
});

it('opens a direct report from the footer without a login or station and never asks for ownership', async () => {
  const received: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith('/challenge')) return Response.json({ question: '3 + 2', challenge: 'test' });
      received.push(JSON.parse(String(init.body)).input);
      return Response.json({ id: 'content-reference' }, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FooterRightsDialog trigger={document.createElement('button')} onClose={() => {}} />
    </QueryClientProvider>,
  );
  expect(screen.queryByText('Radyomu doğrula')).toBeNull();
  for (const [label, value] of [
    [/İlgili sayfa/, 'https://example.test/recording'],
    [/Ad soyad/, 'Test User'],
    [/E-posta/, 'test@demo.test'],
    [/Açıklama/, 'Evidence regarding this recording'],
    [/Güvenlik sorusu/, '5'],
  ] as const)
    fireEvent.change(await screen.findByRole('textbox', { name: label }), { target: { value } });
  await user.click(screen.getByRole('checkbox', { name: /iyi niyetle/ }));
  await user.click(screen.getByRole('button', { name: 'Bildirimi gönder' }));
  expect(await screen.findByText('content-reference')).toBeInTheDocument();
  expect(received).toEqual([
    expect.objectContaining({ kind: 'rights', contentUrl: 'https://example.test/recording' }),
  ]);
  expect(received[0]).not.toHaveProperty('stationId');
});

it('never shows the ownership menu when reporting a cached station from the footer', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ question: '3 + 2', challenge: 'test' })),
  );
  const client = new QueryClient();
  client.setQueryData(['/api/station/demo'], { _id: 'demo', name: 'Demo FM' });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <FooterRightsDialog stationKey="demo" trigger={document.createElement('button')} onClose={() => {}} />
    </QueryClientProvider>,
  );
  expect(screen.getByText('Demo FM')).toBeInTheDocument();
  expect(screen.queryByText('Radyomu doğrula')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Başka bir içerik bildir' }));
  expect(screen.getByLabelText('İlgili sayfa veya yayın bağlantısı')).toBeInTheDocument();
});

it('distinguishes an approved request from a confirmed catalog removal', async () => {
  const item = {
    id: 'case-02',
    station_id: 'demo',
    station_name: 'Demo FM',
    name: 'A',
    email: 'a@example.test',
    kind: 'remove',
    status: 'approved',
    history: [],
    listed: false,
    created_at: '2026-12-19T13:00:00Z',
    mail: [{ event: 'approved', attempts: 0, acceptedAt: null }],
  };
  const sent: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'GET') return Response.json({ requests: [item], total: 1, limit: 25 });
      sent.push(url);
      return Response.json({ error: 'unconfirmed' }, { status: 409 });
    }),
  );
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <StationRequests />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole('button', { name: 'Demo FM' }));
  expect(screen.getByText('Approval · Queued')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Verify removal and notify' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('No matching removal');
  expect(sent).toEqual(['/api/admin/station-requests/case-02/confirm-removal']);
  expect(screen.queryByText('Catalog removal verified')).toBeNull();
});
