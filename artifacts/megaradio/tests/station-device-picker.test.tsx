import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { GlobalPlayerContext, shellDefaults } from '../src/hooks/useGlobalPlayer.shell';
import { StationCastButton } from '../src/components/stations/station-cast-button';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({ language: 'tr', t: (_key: string, fallback: string) => fallback }),
}));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({ getLocalizedUrl: (path: string) => '/tr' + path }) }));

const station = { _id: 'abc', name: 'Radio Test', url: 'https://stream.example.invalid/live' } as Station;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function openPicker(audioElement: HTMLAudioElement | null, accountId?: string, playing = true) {
  // The tooltip measures the trigger when focus returns from the dialog.
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const playStation = vi.fn().mockResolvedValue(undefined);
  render(<GlobalPlayerContext.Provider value={{
    ...shellDefaults, audioElement, playStation,
    currentStation: playing ? station : null, isPlaying: playing,
  }}>
    <StationCastButton station={station} accountId={accountId} />
  </GlobalPlayerContext.Provider>);
  const trigger = screen.getByRole('button', { name: 'Cihaza aktar' });
  fireEvent.click(trigger);
  await screen.findByRole('dialog', { name: 'Cihaza aktar' });
  return { trigger, playStation };
}

it('explains unavailable browser routes and offers sign-in without claiming Wi-Fi is down', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const { playStation } = await openPicker(null);
  expect(screen.getByText(/Bu tarayıcı/)).toBeVisible();
  expect(screen.getByRole('link', { name: /giriş yap/ }).getAttribute('href')).toContain('/tr/login?returnTo=');
  expect(screen.queryByRole('button', { name: /Yeniden ara/ })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(playStation).not.toHaveBeenCalled();
});

it('uses the active player for AirPlay and follows wireless output changes', async () => {
  const picker = vi.fn();
  const audio = Object.assign(document.createElement('audio'), {
    webkitShowPlaybackTargetPicker: picker, webkitCurrentPlaybackTargetIsWireless: false,
  });
  const { trigger, playStation } = await openPicker(audio);
  fireEvent.click(screen.getByRole('button', { name: /AirPlay/ }));
  expect(picker).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  audio.webkitCurrentPlaybackTargetIsWireless = true;
  act(() => { audio.dispatchEvent(new Event('webkitcurrentplaybacktargetiswirelesschanged')); });
  expect(trigger).toHaveAttribute('aria-pressed', 'true');
  expect(playStation).not.toHaveBeenCalled();
});

it('does not silently play or route a different station', async () => {
  const picker = vi.fn();
  const audio = Object.assign(document.createElement('audio'), { webkitShowPlaybackTargetPicker: picker });
  const { playStation } = await openPicker(audio, undefined, false);
  expect(playStation).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Radyoyu çal/ })); });
  expect(playStation).toHaveBeenCalledWith(station);
  expect(picker).not.toHaveBeenCalled();
});

it('leaves cancellation silent and distinguishes an empty system device list', async () => {
  const prompt = vi.fn().mockRejectedValueOnce(new DOMException('Cancel', 'AbortError'))
    .mockRejectedValueOnce(new DOMException('No devices', 'NotFoundError'));
  const audio = document.createElement('audio');
  Object.defineProperty(audio, 'remote', { value: Object.assign(new EventTarget(), { prompt, state: 'disconnected' }) });
  await openPicker(audio);
  const choose = screen.getByRole('button', { name: /Cihaz seç/ });
  await act(async () => { fireEvent.click(choose); });
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Cihaz seç/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Uyumlu cihaz bulunamadı');
  expect(prompt).toHaveBeenCalledTimes(2);
});

it('retries the signed-in TV list and only enables reachable paired devices', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({ devices: [
    { deviceId: 'offline', deviceName: 'Yatak odası', lastSeenAt: new Date(0).toISOString() },
    { deviceId: 'online', deviceName: 'Salon', lastSeenAt: new Date().toISOString() },
  ] }));
  vi.stubGlobal('fetch', fetch);
  await openPicker(null, 'user');
  expect(await screen.findByText('TV listesi alınamadı.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Yeniden ara' }));
  expect(await screen.findByRole('button', { name: 'Salon' })).toBeEnabled();
  expect(screen.getByRole('button', { name: /Yatak odası/ })).toBeDisabled();
  expect(screen.getByRole('link', { name: /TV koduyla/ })).toHaveAttribute('href', '/tr/tv');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith('/api/cast/devices', expect.objectContaining({ credentials: 'include' }));
});
