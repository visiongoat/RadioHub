import { useGlobalPlayer } from '@/hooks/useGlobalPlayer';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/lib/utils';
import './playback-volume-control.css';

export function PlaybackVolumeControl({ className }: { className?: string }) {
  const { volume = 0.7, setVolume } = useGlobalPlayer();
  const { t } = useTranslation();
  return (
    <div className={cn('playback-volume flex', className)}>
      <img src="/icons/mini-player/volume.svg" width="30" height="30" alt="" />
      <div className="playback-volume__track">
        <div className="playback-volume__fill" style={{ width: `${volume * 100}%` }} />
        <input type="range" min="0" max="100" value={Math.round(volume * 100)}
          aria-label={t('player_volume', 'Volume')}
          onChange={event => setVolume(Number(event.target.value) / 100)} />
      </div>
    </div>
  );
}
