import { useCallback, useEffect, useRef, useState } from 'react';
import { safeBase64Encode } from '@/lib/utils';
import { captureBands, startPlayerFluidMicrophone, type FluidAudioListener } from './audio';
import { playerFluidRelayPrefix } from './engine/PlayerFluidDocument';

export type Send = (message: Record<string, unknown>) => void;

// Use only a public audio URL already selected by the player. Local, blob,
// and credentialed sources must never be forwarded to the stream proxy.
export function meterRelay(src: string) {
  try {
    const url = new URL(src);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    if (url.href.startsWith(playerFluidRelayPrefix)) return url.href;
    if (url.origin === location.origin || /^(localhost|127\.|\[|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(url.hostname)) return null;
    const encoded = safeBase64Encode(src);
    return encoded ? playerFluidRelayPrefix + encoded : null;
  } catch { return null; }
}

export function useVisualAudio(audio: HTMLAudioElement | null, listen: boolean, canUseMic: boolean, send: Send) {
  const mic = useRef<AbortController | null>(null);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<'player_mic_permission' | 'player_mic_unavailable'>();
  const levels = useCallback<FluidAudioListener>((bands, source) => send({ type: 'levels', bands, source }), [send]);
  const stop = useCallback(() => {
    mic.current?.abort();
    mic.current = null;
    setListening(false);
    send({ type: 'levels', bands: [0, 0, 0] });
  }, [send]);

  useEffect(() => {
    if (!canUseMic) { stop(); setError(undefined); }
    return () => { mic.current?.abort(); mic.current = null; };
  }, [canUseMic, stop]);

  function toggle() {
    setError(undefined);
    if (mic.current || !canUseMic) { stop(); return; }
    const controller = new AbortController();
    mic.current = controller;
    setListening(true);
    void startPlayerFluidMicrophone(levels, stop, controller.signal).catch(reason => {
      if (controller.signal.aborted) return;
      stop();
      setError(reason?.name === 'NotAllowedError' ? 'player_mic_permission' : 'player_mic_unavailable');
    });
  }

  useEffect(() => {
    if (!listen || !audio) return;
    let release: (() => void) | undefined;
    function attach() {
      if (!audio) return;
      release?.();
      send({ type: 'stream', url: null });
      const src = audio.currentSrc || audio.src;
      const relay = () => send({ type: 'stream', url: meterRelay(src) });
      // A cross-origin station without CORS yields muted capture tracks.
      const capture = audio.crossOrigin || src.startsWith(location.origin + '/') || src.startsWith('blob:');
      release = capture ? captureBands(audio, levels, relay) : undefined;
      if (!release) relay();
    }
    attach();
    audio.addEventListener('loadeddata', attach);
    return () => {
      audio.removeEventListener('loadeddata', attach);
      release?.();
      send({ type: 'stream', url: null });
      send({ type: 'levels', bands: [0, 0, 0] });
    };
  }, [listen, audio, levels, send]);
  return { listening, error, toggle };
}
