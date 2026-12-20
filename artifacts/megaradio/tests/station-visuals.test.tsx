import React, { createRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getStationControlLabels } from '../src/utils/station-control-labels';
import { colorFlowKey, fullInkKey, createColorFlowMeter, COLOR_FLOW_LIMIT_MS } from '../src/components/stations/visuals/colorFlowUsage';
import { matchAppleSong } from '../src/components/stations/visuals/appleSongCatalog';
import { appleCover, spotifyCover } from '../src/components/stations/visuals/broadcastCover';
import { meterRelay } from '../src/components/stations/visuals/useVisualAudio';
import { playerStageDocument } from '../src/components/stations/visuals/engine/PlayerFluidDocument';
import StationVisualizer from '../src/components/stations/visuals/StationVisualizer';
import StationArtwork from '../src/components/stations/visuals/StationArtwork';
import copy from '../src/components/stations/visuals/copy.json';

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('wouter', () => ({ Link: 'a' }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const props = {
  onPlay: vi.fn(), audio:null, premium:false, premiumUrl:'/premium', playing:false, buffering:false,
  labels: getStationControlLabels('tr'),
};
const song = { artist: 'The Weeknd', title: 'Starboy' };
const result = {kind:'song',artistName:song.artist,trackName:song.title,
  trackViewUrl:'https://music.apple.com/album/1', artworkUrl100:'https://is1-ssl.mzstatic.com/image/100x100bb.jpg'};
const saved = { day:new Date().setHours(0,0,0,0), used:COLOR_FLOW_LIMIT_MS };

it('matches only valid songs and retains provider attribution with a small fallback', async () => {
  expect(matchAppleSong(song,[{...result, trackName:'Other'}])).toBeNull();
  expect(matchAppleSong(song,[{...result, artworkUrl100:'https://example.test/cover.jpg'}])).toBeNull();
  const cover = appleCover(matchAppleSong(song,[result])!);
  expect(cover.link).toContain('app=itunes');
  expect(cover.image).toContain('/600x600bb.jpg');
  expect(cover.fallback).toBe(result.artworkUrl100);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(await spotifyCover({...song,spotifyTrackId:'wrong'})).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
});

it('shows the cover once for 5s after 3s of logo, then discards it when playback stops', async () => {
  vi.stubGlobal('fetch',vi.fn(async () => new Response(JSON.stringify({ results:[result] }))));
  const art = <StationArtwork {...props} playing language="tr" track="The Weeknd - Starboy" onStep={vi.fn()} />;
  const { container, rerender } = render(art);
  await waitFor(() => expect(container.querySelector('.station-album img')).not.toBeNull(), { timeout:2000 });
  vi.useFakeTimers({toFake:['performance','Date','setTimeout','clearTimeout']});
  fireEvent.load(container.querySelector('.station-album img')!);
  const link = () => screen.queryByRole('link', {name:'iTunes Store'});
  act(() => vi.advanceTimersByTime(2999));
  expect(link()).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(link()).toBeVisible();
  rerender(React.cloneElement(art));
  act(() => vi.advanceTimersByTime(5000));
  expect(link()).toBeNull();
  act(() => vi.advanceTimersByTime(30000));
  expect(link()).toBeNull();
  rerender(React.cloneElement(art, {playing:false}));
  expect(container.querySelector('.station-album')).toBeNull();
});

it('keeps one clock for both colour sizes and a separate one for fullscreen ink, including rapid reopen', async () => {
  vi.useFakeTimers({toFake:['performance','Date','setTimeout','clearTimeout']});
  vi.setSystemTime(new Date(2026,1,1,12));
  const key = colorFlowKey('meter',false);
  const counter = await createColorFlowMeter(key,vi.fn());
  counter.setActive(true);
  vi.advanceTimersByTime(389123);
  counter.close();
  const next = await createColorFlowMeter(key,vi.fn());
  next.setActive(true);
  vi.advanceTimersByTime(COLOR_FLOW_LIMIT_MS-389124);
  expect(next.locked()).toBe(false);
  vi.advanceTimersByTime(1);
  expect(next.locked()).toBe(true);
  const ink = await createColorFlowMeter(fullInkKey('meter',false),vi.fn());
  expect(ink.locked()).toBe(false);
  ink.close();
  vi.setSystemTime(new Date(2026,1,2,1));
  expect(next.locked()).toBe(false);
  next.close();
});

it.each([false,true])('respects exhausted clocks and Premium access (%s) while paused', async premium => {
  const userId = 'plan' + premium;
  for (const key of [colorFlowKey(userId,false),fullInkKey(userId,false)]) localStorage.setItem(key,JSON.stringify(saved));
  const anchor = createRef<HTMLDivElement>();
  const { container } = render(<div ref={anchor}><StationVisualizer {...props} userId={userId} premium={premium}
    visible anchor={anchor} messages={copy.tr} onReady={vi.fn()} onClose={vi.fn()} /></div>);
  const frame = container.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-scripts');
  fireEvent.load(frame);
  const find = (name:string) => screen.getByRole('button',{name});
  await waitFor(() => expect(find('Tam ekran')).toBeEnabled());
  expect(find('Mikrofonu dinle')).toBeVisible();
  fireEvent.click(find('Tam ekran'));
  if (!premium) {
    expect(await screen.findByText(copy.tr.player_fluid_limit_reached)).toBeVisible();
    expect(screen.getByRole('link',{name:'MegaRadio Premium'})).toHaveAttribute('href','/premium');
    expect(container.querySelector('dialog')).not.toHaveAttribute('data-full');
  } else {
    expect(find('Tam ekrandan çık')).toBeVisible();
    fireEvent.click(find('Renkli akışı göster'));
    expect(find('Manyetik sıvıyı göster')).toBeVisible();
    expect(container.querySelector('iframe')).toBe(frame);
  }
});

it('does not forward local, credentialed or blob playback and keeps a fixed relay in the sandbox', () => {
  for (const url of ['blob:test','http://127.0.0.1/test','https://foo:bar@radio.test/live','file:///tmp/test']) expect(meterRelay(url)).toBeNull();
  expect(meterRelay('https://radio.example/live')).toContain('/api/stream/');
  expect(playerStageDocument).toContain('MIT License');
  expect(playerStageDocument).toContain('event.source===window.parent');
  expect(playerStageDocument).toContain("default-src 'none'");
});

it('stays free in the ink window, then stops at the remaining fullscreen limit even while paused', async () => {
  const key = fullInkKey('last-second', false);
  localStorage.setItem(key,JSON.stringify({...saved,used:COLOR_FLOW_LIMIT_MS-1000}));
  const anchor = createRef<HTMLDivElement>();
  const {container} = render(<div ref={anchor}>
    <StationVisualizer {...props} userId="last-second" visible anchor={anchor} messages={copy.tr}
      onReady={vi.fn()} onClose={vi.fn()} />
  </div>);
  fireEvent.load(container.querySelector('iframe')!);
  const expand = screen.getByRole('button',{name:'Tam ekran'});
  await waitFor(() => expect(expand).toBeEnabled());
  vi.useFakeTimers({toFake:['performance','Date','setTimeout','clearTimeout']});
  act(() => vi.advanceTimersByTime(600000));
  expect(screen.queryByText(copy.tr.player_fluid_limit_reached)).toBeNull();
  fireEvent.click(expand);
  act(() => vi.advanceTimersByTime(999));
  expect(container.querySelector('dialog')).toHaveAttribute('data-full');
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText(copy.tr.player_fluid_limit_reached)).toBeVisible();
  expect(container.querySelector('dialog')).not.toHaveAttribute('data-full');
});

it('stops microphone tracks when playback resumes and never requests them on open', async () => {
  const stop = vi.fn();
  const track = {stop,addEventListener:vi.fn()};
  const getUserMedia = vi.fn(async () => ({ getTracks:()=>[track],getAudioTracks:()=>[track] }));
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('AudioContext', class {
    resume = async () => {};
    close = async () => {};
    createMediaStreamSource = () => ({ connect:vi.fn() });
    createAnalyser = () => ({ frequencyBinCount:512,fftSize:1024,getByteFrequencyData:vi.fn(),getFloatTimeDomainData:vi.fn() });
    sampleRate = 44100;
  });
  const anchor = createRef<HTMLDivElement>();
  const visual = (playing:boolean) => <div ref={anchor}><StationVisualizer {...props} premium playing={playing}
    visible anchor={anchor} messages={copy.tr} onReady={vi.fn()} onClose={vi.fn()} /></div>;
  const {container,rerender} = render(visual(false));
  fireEvent.load(container.querySelector('iframe')!);
  expect(getUserMedia).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(screen.getByRole('button',{name:'Mikrofonu dinle'})); });
  expect(getUserMedia).toHaveBeenCalledTimes(1);
  rerender(visual(true));
  expect(stop).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button',{name:'Mikrofonu kapat'})).toBeNull();
});
