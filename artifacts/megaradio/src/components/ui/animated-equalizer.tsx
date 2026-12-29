import { useEffect, useRef } from 'react';
import { captureBands } from '../stations/visuals/audio';

interface AnimatedEqualizerProps {
  isPlaying: boolean;
  color?: string;
  audio?: HTMLAudioElement | null;
}

export default function AnimatedEqualizer({ isPlaying, color = '#FF4199', audio }: AnimatedEqualizerProps) {
  const icon = useRef<SVGSVGElement>(null);

  // Only opt into readable streams while the station player is mounted.
  // Never reload an existing broadcast just to enable the meter.
  useEffect(() => {
    if (!audio) return;
    audio.dataset.stationMeter = '';
    return () => { delete audio.dataset.stationMeter; };
  }, [audio]);

  useEffect(() => {
    const svg = icon.current;
    if (!audio || !isPlaying || !svg) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const bars = svg.querySelectorAll('rect');
    const heights = Array.from(bars, bar => Number(bar.getAttribute('height')));
    let release: (() => void) | undefined;
    const stop = () => {
      release?.();
      release = undefined;
      delete svg.dataset.reactive;
      bars.forEach(bar => bar.style.removeProperty('transform'));
    };
    const start = () => {
      if (document.hidden || reduced?.matches || audio.paused || audio.ended) return stop();
      if (release || audio.readyState < 2) return;
      const src = audio.currentSrc || audio.src;
      if (!audio.crossOrigin && !src.startsWith(location.origin + '/') && !src.startsWith('blob:')) return;
      release = captureBands(audio, ([bass, mid, treble]) => {
        if (!svg.hasAttribute('data-reactive')) svg.dataset.reactive = '';
        [bass, mid, treble].forEach((value, i) => {
          const height = 4 + 16 * Math.min(1, value * (i === 0 ? 1 : 1.4));
          bars[i].style.transform = `scaleY(${height / heights[i]})`;
        });
      }, stop);
    };
    const events = new AbortController();
    const options = { signal: events.signal };
    audio.addEventListener('playing', start, options);
    for (const event of ['pause', 'waiting', 'ended', 'emptied', 'error']) {
      audio.addEventListener(event, stop, options);
    }
    document.addEventListener('visibilitychange', start, options);
    reduced?.addEventListener?.('change', start, options);
    start();
    return () => { events.abort(); stop(); };
  }, [audio, isPlaying]);

  return (
    <svg ref={icon} width="19" height="20" viewBox="0 0 19 20" fill={color} aria-hidden="true"
      data-playing={isPlaying || undefined}>
      <rect x="0" y="0" width="5" height="20" rx="2.5" />
      <rect x="7" y="6" width="5" height="14" rx="2.5" />
      <rect x="14" y="3" width="5" height="17" rx="2.5" />
    </svg>
  );
}
