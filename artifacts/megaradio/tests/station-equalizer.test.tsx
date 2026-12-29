import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import AnimatedEqualizer from '../src/components/ui/animated-equalizer';
import { captureBands } from '../src/components/stations/visuals/audio';

vi.mock('../src/components/stations/visuals/audio', () => ({ captureBands: vi.fn() }));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function player() {
  const audio = new Audio('https://radio.example.invalid/live');
  Object.defineProperties(audio, { paused: { value: false }, readyState: { value: 4 } });
  return audio;
}

it('uses the existing player and restores the original bars on pause and unmount', () => {
  const audio = player();
  audio.crossOrigin = 'anonymous';
  const release = vi.fn();
  vi.mocked(captureBands).mockReturnValue(release);
  const { container, unmount } = render(<AnimatedEqualizer audio={audio} isPlaying />);
  const svg = container.querySelector('svg')!;
  const bars = svg.querySelectorAll('rect');
  expect(captureBands).toHaveBeenCalledOnce();
  const [source, levels] = vi.mocked(captureBands).mock.calls[0];
  expect(source).toBe(audio);
  levels([1, 0, 0], 'stream');
  expect(svg).toHaveAttribute('data-reactive');
  expect(bars[0].style.transform).toBe('scaleY(1)');
  levels([0, 1, 0], 'stream');
  expect(bars[0].style.transform).toBe('scaleY(0.2)');
  fireEvent.pause(audio);
  expect(release).toHaveBeenCalledOnce();
  expect(svg).not.toHaveAttribute('data-reactive');
  expect(bars[0].style.transform).toBe('');
  fireEvent.playing(audio);
  unmount();
  expect(release).toHaveBeenCalledTimes(2);
  expect(audio.dataset.stationMeter).toBeUndefined();
});

it('skips capture for opaque media or reduced motion', () => {
  const audio = player();
  const { unmount } = render(<AnimatedEqualizer audio={audio} isPlaying />);
  expect(captureBands).not.toHaveBeenCalled();
  unmount();
  audio.crossOrigin = 'anonymous';
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  render(<AnimatedEqualizer audio={audio} isPlaying />);
  expect(captureBands).not.toHaveBeenCalled();
});
