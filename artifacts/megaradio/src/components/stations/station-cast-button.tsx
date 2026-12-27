import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Airplay } from 'lucide-react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import type { CastTrack } from '@/lib/cast-media';
import { useChromecast } from '@/hooks/useChromecast';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer.shell';
import { useAirPlay } from '@/hooks/useAirPlay';
import { useTranslation } from '@/hooks/useTranslation';
import { ActionTooltip } from '@/components/ui/action-tooltip';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Dialog } from '@/components/ui/dialog';
const StationDevicePicker = lazy(() => import('./station-device-picker'));

interface Props {
  station: Station;
  accountId?: string | null;
  metadata?: CastTrack | null;
  genre?: string;
  iconSize?: number;
}

export function StationCastButton({ station, metadata, genre, accountId, iconSize = 26 }: Props) {
  const cast = useChromecast();
  const player = useGlobalPlayer();
  const wireless = useAirPlay(player.audioElement);
  const { language = 'en', t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [failure, setFailure] = useState<'timeout' | 'failed' | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const sending = useRef(false);
  const selected = player.currentStation?._id === station._id;
  const active = cast.station?._id === station._id || (wireless.connected && selected);
  const label = t('cast_title', language === 'tr' ? 'Cihaza aktar' : language === 'de' ? 'Übertragen' : 'Cast to device');
  const useApple = wireless.airPlay && !cast.station && !cast.isAvailable;

  useEffect(() => () => {
    if (sending.current) cast.cancelTransfer();
  }, [station._id]);

  async function send(start: () => Promise<boolean>) {
    if (sending.current || cast.busy) return;
    sending.current = true;
    setFailure(null);
    try {
      if (await start()) setOpen(false);
    } catch (error) {
      const reason = error as { name?: string; code?: string; message?: string };
      if (reason?.name === 'AbortError' || /cancel/i.test(String(reason?.code || reason?.message || error))) return;
      setFailure(reason?.name === 'TimeoutError' ? 'timeout' : 'failed');
      setOpen(true);
    } finally {
      sending.current = false;
    }
  }

  const sendCast = () => send(() => cast.sendStation(station, language, metadata, genre));
  const openPicker = () => {
    setFailure(null);
    // With just one available route, keep Chrome's picker in this click.
    if (!accountId && !cast.station && !cast.busy && cast.isAvailable && !wireless.connected) {
      void sendCast();
      return;
    }
    setOpen(true);
    cast.refresh();
  };

  return <Dialog open={open} onOpenChange={next => {
    if (!next && sending.current) cast.cancelTransfer();
    setOpen(next);
  }}>
    <TooltipProvider delayDuration={220}>
      <ActionTooltip label={label}>
        <button ref={trigger} type="button" aria-label={label} aria-pressed={active} aria-busy={cast.busy}
          aria-haspopup="dialog" aria-expanded={open} data-testid="chromecast-button" onClick={openPicker}
          className="relative inline-grid shrink-0 place-items-center rounded-full bg-[#f7f9fc] text-black hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white aria-pressed:ring-2 aria-pressed:ring-[#ff4199] aria-busy:opacity-60 after:absolute after:-inset-1"
          style={{ width: iconSize, height: iconSize }}>
          {useApple ? <Airplay size={iconSize * .69} aria-hidden /> :
            <img src="/icons/tv-connect/mirroring-screen.svg" alt="" width={iconSize * .69} height={iconSize * .69} className="brightness-0" />}
        </button>
      </ActionTooltip>
    </TooltipProvider>
    {open && <Suspense fallback={null}><StationDevicePicker key={accountId || 'guest'} title={label} station={station} accountId={accountId}
      cast={cast} wireless={wireless} player={player} selected={selected} failure={failure}
      sendCast={sendCast} sendTV={tv => accountId && void send(() => cast.sendToTV(tv, accountId, station))}
      resetError={() => setFailure(null)} close={() => setOpen(false)} restoreFocus={() => trigger.current?.focus({ preventScroll: true })} /></Suspense>}
  </Dialog>;
}
