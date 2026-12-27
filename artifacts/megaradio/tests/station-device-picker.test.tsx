import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { GlobalPlayerContext, shellDefaults } from '../src/hooks/useGlobalPlayer.shell';
import { StationCastButton } from '../src/components/stations/station-cast-button';
import { onlineTVs } from '../src/lib/paired-tv';

vi.mock('@/hooks/useTranslation', () => ({
  useTranslation: () => ({ language: 'tr', t: (_key: string, fallback: string) => fallback }),
}));
vi.mock('@/hooks/useSeoRouting', () => ({ useSeoRouting: () => ({ getLocalizedUrl: (path: string) => '/tr' + path }) }));

const station = { _id: 'abc', name: 'Radio Test', url: 'https://stream.example.invalid/live' } as Station;
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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

it('retries the signed-in TV list and only shows reachable paired devices', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json({ devices: [
    { deviceId: 'offline', deviceName: 'Yatak odası', lastSeenAt: new Date(0).toISOString() },
    { deviceId: 'online', deviceName: 'Salon', lastSeenAt: new Date().toISOString() },
  ] }));
  vi.stubGlobal('fetch', fetch);
  await openPicker(null, 'user');
  expect(await screen.findByText('TV listesi alınamadı.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Yeniden ara' }));
  expect(await screen.findByRole('button', { name: 'Salon' })).toBeEnabled();
  expect(screen.queryByText('Yatak odası')).toBeNull();
  expect(screen.queryByText(/Çevrimiçi TV yok/)).toBeNull();
  expect(screen.getByRole('link', { name: /TV koduyla/ })).toHaveAttribute('href', '/tr/tv');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith('/api/cast/devices', expect.objectContaining({ credentials: 'include' }));
});

it('replaces historical pairings with one hint and quietly refreshes only while open', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const devices = Array.from({ length: 16 }, (_, i) => ({
    deviceId: String(i), deviceName: i % 2 ? 'Samsung TV' : 'TV', lastSeenAt: new Date(0).toISOString(),
  }));
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ devices })));
  vi.stubGlobal('fetch', fetch);
  const { playStation } = await openPicker(null, 'user');
  expect(await screen.findByText(/Çevrimiçi TV yok/)).toBeVisible();
  expect(screen.queryByText(/^(Samsung )?TV$/)).toBeNull();
  expect(screen.getByRole('link', { name: /TV koduyla/ })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Yeniden ara' })).toBeEnabled();
  devices[1].lastSeenAt = new Date().toISOString();
  await act(() => vi.advanceTimersByTimeAsync(8000));
  expect(screen.getByRole('button', { name: 'Samsung TV' })).toBeEnabled();
  expect(screen.queryByText(/Çevrimiçi TV yok/)).toBeNull();
  devices[1].lastSeenAt = new Date(0).toISOString();
  await act(() => vi.advanceTimersByTimeAsync(8000));
  expect(screen.queryByText('Samsung TV')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Kapat' }));
  await act(() => vi.advanceTimersByTimeAsync(16000));
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(playStation).not.toHaveBeenCalled();
});

it('shows only the latest pairing of a receiver but keeps two distinct TVs with the same name', async () => {
  const receiver = 'uuid:abababcd-1111-2222-3333-444444444444';
  const now = new Date().toISOString();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ devices: [
    { deviceId: 'old', receiver, deviceName: 'Old name', lastSeenAt: new Date(Date.now() - 5000).toISOString() },
    { deviceId: 'new', receiver: receiver.toUpperCase(), deviceName: 'Samsung TV', lastSeenAt: now },
    { deviceId: 'other', deviceName: 'Samsung TV', lastSeenAt: now },
    { deviceId: 'other', deviceName: 'Samsung TV', lastSeenAt: now },
  ] })));
  await openPicker(null, 'user');
  expect(await screen.findAllByRole('button', { name: 'Samsung TV' })).toHaveLength(2);
  expect(screen.queryByText('Old name')).toBeNull();
});

it('distinguishes accounts with no pairings from accounts with offline TVs', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ devices: [] })));
  await openPicker(null, 'user');
  expect(await screen.findByText('Hesabında eşleşmiş TV yok.')).toBeVisible();
  expect(screen.queryByText(/Çevrimiçi TV yok/)).toBeNull();
});

it('applies the mobile heartbeat limits and rejects malformed timestamps', () => {
  const now = Date.now();
  const rows = [-20_000, -19_999, 20_000, 20_001, NaN].map(delta => ({
    deviceId: String(delta), deviceName: 'TV', lastSeenAt: Number.isNaN(delta) ? 'invalid' : new Date(now + delta).toISOString(),
  }));
  expect(onlineTVs(rows, now).map(tv => tv.deviceId)).toEqual(['20000', '-19999']);
});
