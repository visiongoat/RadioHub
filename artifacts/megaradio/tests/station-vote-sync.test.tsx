import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useStationVote } from '../src/hooks/useStationVote';
import { Toaster } from '../src/components/ui/toaster';
import VoteButton from '../src/components/ui/vote-button';

vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr', t: (_key: string, text: string) => text }) }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

function Total() {
  const { vote } = useStationVote('abc', true);
  return <output>{vote?.votes ?? 'loading'}</output>;
}
function fixture() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['/api/auth/me'], { authenticated: true, user: { _id: 'member' } });
  client.setQueryData(['/api/station/metro-fm'], { _id: 'abc', votes: 0 });
  client.setQueryData(['/api/station/other'], { _id: 'xyz', votes: 1 });
  client.setQueryData(['/api/stations','abc','vote',null], { votes: 0, hasVoted: false });
  render(<QueryClientProvider client={client}><Toaster /><Total /><VoteButton stationId="abc" /></QueryClientProvider>);
  return client;
}
const button = () => screen.getByTestId('button-vote-station');
const reply = (value: object) => new Response(JSON.stringify(value), { status: 200 });

it('uses one GET for title and button, applies the authoritative small total and never double-submits', async () => {
  const fetcher = vi.fn(async (_url, init) => reply(init.method === 'POST'
    ? { success:true, votes:4, alreadyVoted:false } : { votes:2, hasVoted:false }));
  vi.stubGlobal('fetch', fetcher);
  const client = fixture();
  await screen.findByText('2');
  expect(fetcher).toHaveBeenCalledTimes(1);
  fireEvent.click(button());
  fireEvent.click(button());
  await screen.findByText('4');
  expect(button()).toHaveAttribute('data-confirmed','true');
  expect(button()).toHaveAttribute('aria-pressed','true');
  fireEvent.click(button());
  expect(await screen.findByText('Bu radyoya zaten oy verdin.')).toHaveAttribute('role', 'status');
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][0]).toBe('/api/stations/abc/vote');
  expect(client.getQueryData(['/api/station/metro-fm'])).toEqual({ _id:'abc', votes:4 });
  expect(client.getQueryData(['/api/station/other'])).toEqual({ _id:'xyz', votes:1 });
  expect(client.getQueryData(['/api/stations','abc','vote',null])).toEqual({ votes:4,hasVoted:false });
});

it('does not animate a duplicate or let a late read roll back the count', async () => {
  let finish!: (value: Response) => void;
  vi.stubGlobal('fetch', vi.fn((_url, init) => init.method === 'POST'
    ? Promise.resolve(reply({ success:true, votes:5, alreadyVoted:true }))
    : new Promise<Response>(resolve => { finish = resolve; })));
  const client = fixture();
  fireEvent.click(button());
  await screen.findByText('5');
  expect(await screen.findByText('Bu radyoya zaten oy verdin.')).toHaveAttribute('role', 'status');
  finish(reply({ votes:2, hasVoted:false }));
  await waitFor(() => expect(button()).toHaveAttribute('aria-pressed','true'));
  expect(client.getQueryData(['/api/stations','abc','vote','member'])).toEqual({ votes:5,hasVoted:true });
  expect(button()).not.toHaveAttribute('data-confirmed');
});

it('does not invent a vote when saving fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => init.method === 'POST'
    ? new Response('failed', {status:500}) : reply({ votes:0, hasVoted:false })));
  fixture();
  await screen.findByText('0');
  fireEvent.click(button());
  expect(await screen.findByRole('alert')).toHaveTextContent('Oy gönderilemedi');
  expect(screen.getByText('0')).toBeVisible();
  expect(button()).toHaveAttribute('aria-pressed','false');
  expect(button()).not.toHaveAttribute('data-confirmed');
});
