import { useEffect, useState } from 'react';

type WirelessAudio = HTMLAudioElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
};

// Use the player's actual element, including when its lazy provider mounts late.
export function useAirPlay(audio: WirelessAudio | null) {
  const [connected, setConnected] = useState(false);
  const airPlay = typeof audio?.webkitShowPlaybackTargetPicker === 'function';
  const remote = !airPlay && typeof audio?.remote?.prompt === 'function' ? audio.remote : null;

  useEffect(() => {
    const update = () => setConnected(!!audio?.webkitCurrentPlaybackTargetIsWireless || remote?.state === 'connected');
    update();
    audio?.addEventListener('webkitcurrentplaybacktargetiswirelesschanged', update);
    remote?.addEventListener('connect', update);
    remote?.addEventListener('disconnect', update);
    return () => {
      audio?.removeEventListener('webkitcurrentplaybacktargetiswirelesschanged', update);
      remote?.removeEventListener('connect', update);
      remote?.removeEventListener('disconnect', update);
    };
  }, [audio, remote]);

  return {
    airPlay, connected, supported: airPlay || !!remote,
    // Both pickers require the original user gesture. Never wait for discovery.
    showPicker() {
      if (airPlay) return audio!.webkitShowPlaybackTargetPicker!();
      if (remote) return remote.prompt();
      throw new Error('Wireless playback unavailable');
    },
  };
}
