import { useCallback, useEffect, useRef, useState } from 'react';
import { useChromecast } from '@/hooks/useChromecast';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from '@/hooks/useTranslation';
import { previewCopy } from './song-preview-copy';
import type { AppleSong } from './visuals/appleSongCatalog';

type Session = {
  key: string;
  audio: HTMLAudioElement;
  stationId?: string;
  restore?: () => void;
  deadline?: number;
  stall?: number;
};

function release(session: Session) {
  const { audio } = session;
  window.clearTimeout(session.deadline);
  window.clearTimeout(session.stall);
  audio.onplaying = audio.onwaiting = audio.onpause = audio.onended = audio.onerror = audio.ontimeupdate = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
}

export function useSongPreview() {
  const { currentStation, isPlaying, isLoading, pauseForPreview, volume, isMuted } = useGlobalPlayer();
  const cast = useChromecast();
  const blocked = !!cast.station || cast.busy || isLoading;
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const session = useRef<Session | null>(null);
  const [active, setActive] = useState<{ key: string; audible: boolean } | null>(null);
  const [selected, setSelected] = useState<AppleSong>();

  const stop = useCallback((restore = true) => {
    const previous = session.current;
    if (!previous) return;
    session.current = null;
    release(previous);
    setActive(null);
    if (restore) previous.restore?.();
  }, []);

  useEffect(() => () => stop(), [stop]);
  useEffect(() => {
    if (blocked || isPlaying || session.current?.stationId !== currentStation?._id) stop(false);
  }, [blocked, isPlaying, currentStation?._id, stop]);
  useEffect(() => {
    if (!session.current) return;
    session.current.audio.volume = volume;
    session.current.audio.muted = isMuted;
  }, [volume, isMuted]);

  function select(key: string, match: AppleSong) {
    if (blocked || !match.previewUrl) return;
    const previous = session.current;
    if (previous?.key === key) return stop();
    // Changing tracks transfers the original pause without restarting the radio.
    const audio = new Audio();
    const restore = previous ? previous.restore : pauseForPreview?.();
    if (previous) release(previous);
    const next: Session = { key, audio, restore, stationId: currentStation?._id };
    session.current = next;
    setSelected(match);
    setActive({ key, audible: false });

    const finish = () => { if (session.current === next) stop(); };
    const fail = () => {
      if (session.current !== next) return;
      finish();
      toast({ description: t('song_preview_error', previewCopy(language).error) });
    };
    const waiting = () => {
      if (session.current !== next) return;
      setActive({ key, audible: false });
      window.clearTimeout(next.stall);
      next.stall = window.setTimeout(fail, 12_000);
    };
    audio.onwaiting = waiting;
    audio.onplaying = () => {
      if (session.current !== next) return;
      window.clearTimeout(next.stall);
      next.deadline ??= window.setTimeout(finish, 30_000);
      setActive({ key, audible: true });
    };
    audio.ontimeupdate = () => { if (audio.currentTime >= 30) finish(); };
    audio.onpause = audio.onended = finish;
    audio.onerror = fail;
    try {
      waiting();
      audio.preload = 'none';
      audio.volume = volume;
      audio.muted = isMuted;
      audio.src = match.previewUrl;
      void audio.play().catch(fail);
    } catch { fail(); }
  }

  return { active, selected, select, stop, blocked };
}
