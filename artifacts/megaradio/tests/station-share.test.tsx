// @vitest-environment-options {"url": "https://themegaradio.com/tr/favoriler?private=1#inbox"}
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { stationShareMessage } from '../src/hooks/useStationShare';
import MetaActionsButtonGroup from '../src/components/ui/meta-actions-button-group';

const station = { _id: 'station-1', name: 'La Pegadera Digital', slug: 'pegadera-digital-radio' };
const player = vi.hoisted(() => ({ value: {} as Record<string, unknown>, toast: vi.fn() }));
vi.mock('@/hooks/useGlobalPlayer', () => ({ useGlobalPlayer: () => player.value }));
vi.mock('@/hooks/useTranslation', () => ({ useTranslation: () => ({ language: 'tr', t: (_key: string, fallback: string) => fallback }) }));
vi.mock('@/hooks/useChromecast', () => ({ useChromecast: () => ({ station: null }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: player.toast }) }));
vi.mock('@/components/stations/station-track-links', () => ({ StationTrackLinks: () => null }));

const share = vi.fn();
const writeText = vi.fn();
const send = vi.fn();
const link = 'https://themegaradio.com/tr/istasyon/pegadera-digital-radio';
const plain = '🎶 La Pegadera Digital\nMegaRadio’da canlı dinle\n' + link;
const withTrack = '🎶 La Pegadera Digital · Artist - A Track\nMegaRadio’da canlı dinle\n' + link;
function click() {
  fireEvent.click(screen.getByTestId('share-button'));
}
beforeEach(() => {
  player.value = { currentStation: station, isPlaying: true, stationMeta: { title: 'Artist - A Track', artist: 'Artist', observedAt: Date.now() } };
  share.mockReset().mockResolvedValue(undefined);
  writeText.mockReset().mockResolvedValue(undefined);
  send.mockReset().mockResolvedValue(new Response(null, {status:204}));
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  vi.stubGlobal('fetch', send);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shares a single localized station invitation from the mini player and reports only the anonymous action', async () => {
  render(<MetaActionsButtonGroup hideChromecast />);
  click();
  expect(share).toHaveBeenCalledWith({ title: 'La Pegadera Digital - MegaRadio', text: withTrack });
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const [url, options] = send.mock.calls[0];
  expect(url).toBe('/api/stations/station-1/share');
  expect(options).toMatchObject({method:'POST', credentials:'omit', keepalive:true});
  expect(JSON.parse(options.body)).toEqual({method:'native', platform:'web', eventId:expect.stringMatching(/^[0-9a-f-]{36}$/)});
  expect(writeText).not.toHaveBeenCalled();
});

it.each([{isPlaying:false}, {isLoading:true}, {hasError:true},
  {stationMeta:{title:'Live Stream',artist:station.name}},
  {stationMeta:{title:'Reklam Arası'}}, {stationMeta:{title:'Şu an çalıyor'}},
  {stationMeta:{title:'Old Track',observedAt:Date.now()-120_001}},
  {stationMeta:{title:'Bad timestamp',observedAt:Date.now()+60_000}}])('omits unavailable tracks %j', flags => {
  Object.assign(player.value,flags);
  render(<MetaActionsButtonGroup hideChromecast />);
  click();
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: plain }));
});

it('does not count the click, double-click or dismissal, or replace clipboard contents on cancel', async () => {
  let cancel!: (error: Error) => void;
  share.mockImplementationOnce(() => new Promise((_,reject) => { cancel=reject; }));
  render(<MetaActionsButtonGroup hideChromecast />);
  click(); click();
  expect(share).toHaveBeenCalledOnce();
  expect(send).not.toHaveBeenCalled();
  cancel(Object.assign(new Error(), {name:'AbortError'}));
  await Promise.resolve();
  expect(send).not.toHaveBeenCalled();
  expect(writeText).not.toHaveBeenCalled();
});

it('copies the complete message when native sharing is unavailable and records only successful copies', async () => {
  vi.stubGlobal('navigator', { clipboard:{writeText} });
  writeText.mockRejectedValueOnce(new Error('blocked'));
  render(<MetaActionsButtonGroup hideChromecast />);
  click();
  await waitFor(() => expect(player.toast).toHaveBeenCalledWith(expect.objectContaining({variant:'destructive'})));
  expect(send).not.toHaveBeenCalled();
  click();
  expect(writeText).toHaveBeenLastCalledWith(withTrack);
  await waitFor(() => expect(send).toHaveBeenCalledOnce());
  expect(JSON.parse(send.mock.calls[0][1].body).method).toBe('clipboard');
});

it('retries a lost acknowledgement with the same event ID without sharing twice', async () => {
  vi.useFakeTimers();
  send.mockRejectedValueOnce(new Error('dropped'));
  render(<MetaActionsButtonGroup hideChromecast />);
  click();
  await vi.advanceTimersByTimeAsync(800);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][1].body).toBe(send.mock.calls[1][1].body);
  expect(share).toHaveBeenCalledOnce();
  expect(writeText).not.toHaveBeenCalled();
});

it('strips URLs, keeps one station address and localizes the invite without translating the slug', () => {
  const data = stationShareMessage({...station, name:' Sender https://example.invalid', slug:'news'},'de_AT','Now playing: Test www.example.invalid');
  expect(data.text).toBe('🎶 Sender · Test\nJetzt live auf MegaRadio hören\nhttps://themegaradio.com/de/sender/news');
  expect(stationShareMessage({...station, slug:''},'zz').text).toBe('🎶 La Pegadera Digital\nListen live on MegaRadio\nhttps://themegaradio.com/en/station/station-1');
});

it.each(['tr','en','de','fr','es','it','pt','ru','hi','he','ja','ko','zh','ar'])('preserves the current %s station language', language => {
  const { text } = stationShareMessage(station, language);
  const [name, invite, url] = text.split('\n');
  expect(name).toBe('🎶 La Pegadera Digital');
  expect(invite).toContain('MegaRadio');
  if (language !== 'en') expect(invite).not.toBe('Listen live on MegaRadio');
  expect(url.startsWith('https://themegaradio.com/' + language + '/')).toBe(true);
  expect(url.endsWith('/pegadera-digital-radio')).toBe(true);
});
