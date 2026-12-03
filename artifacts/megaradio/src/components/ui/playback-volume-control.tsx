import { useGlobalPlayer } from '@/hooks/useGlobalPlayer';
import { VolumeX } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/lib/utils';
import './playback-volume-control.css';

export function PlaybackVolumeControl({ className }: { className?: string }) {
  const { volume = 0.7, setVolume, isMuted, toggleMute } = useGlobalPlayer();
  const { t, language } = useTranslation();
  const displayVolume = isMuted ? 0 : Math.round(volume * 100);
  const muteLabel = isMuted
    ? t('player_unmute', language === 'tr' ? 'Sesi aç' : 'Unmute')
    : t('player_mute', language === 'tr' ? 'Sesi kapat' : 'Mute');
  return (
    <div className={cn('playback-volume flex', className)}>
      <button type="button" className="playback-volume__mute" onClick={toggleMute} aria-label={muteLabel} title={muteLabel}>
        {isMuted ? <VolumeX size={30} aria-hidden="true" /> : <img src="/icons/mini-player/volume.svg" width="30" height="30" alt="" />}
      </button>
      <div className="playback-volume__track">
        <div className="playback-volume__fill" style={{ width: `${displayVolume}%` }} />
        <input type="range" min="0" max="100" value={displayVolume}
          aria-label={t('player_volume', 'Volume')}
          onChange={event => setVolume(Number(event.target.value) / 100)} />
      </div>
    </div>
  );
}
