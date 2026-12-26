import { useEffect, useRef } from 'react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import type { CastTrack } from '@/lib/cast-media';
import { useChromecast } from '@/hooks/useChromecast';
import { useTranslation } from '@/hooks/useTranslation';
import { useToast } from '@/hooks/use-toast';
import { ActionTooltip } from '@/components/ui/action-tooltip';
import { TooltipProvider } from '@/components/ui/tooltip';
import chromecastIcon from '@assets/chromecast.png';

interface Props {
  station: Station;
  metadata?: CastTrack | null;
  genre?: string;
  iconSize?: number;
}

export function StationCastButton({ station, metadata, genre, iconSize = 26 }: Props) {
  const cast = useChromecast();
  const { language = 'en', t } = useTranslation();
  const { toast } = useToast();
  const active = cast.station?._id === station._id;
  const sending = useRef(false);
  const local = (tr: string, de: string, en: string) => language === 'tr' ? tr : language === 'de' ? de : en;
  const label = active
    ? [t('cast_stop', local('Aktarımı durdur', 'Übertragung beenden', 'Stop casting')), cast.deviceName].filter(Boolean).join(' · ')
    : t('cast_title', local('Cihaza aktar', 'Übertragen', 'Cast to device'));

  useEffect(() => () => {
    if (sending.current) cast.cancelTransfer();
  }, [station._id]);

  async function onClick() {
    if (cast.busy) return;
    if (active) return cast.stopCasting();
    if (!cast.isAvailable && !cast.station) {
      toast({ title: 'Chromecast', description: t('cast_browser_hint', local(
        'Chrome kullanın ve cihazınızın aynı Wi-Fi ağına bağlı olduğundan emin olun.',
        'Nutze Chrome und verbinde dein Gerät mit demselben WLAN.',
        'Use Chrome and make sure your device is on the same Wi-Fi network.')) });
      return;
    }
    sending.current = true;
    try {
      await cast.sendStation(station, language, metadata, genre);
    } catch (error) {
      const reason = error as { name?: string; code?: string; message?: string };
      if (reason?.name === 'AbortError' || /cancel/i.test(String(reason?.code || reason?.message || error))) return;
      toast({ title: 'Chromecast', variant: 'destructive', description: t('cast_connection_failed', local(
        'Yayın aktarılamadı. Lütfen tekrar deneyin.', 'Übertragung fehlgeschlagen. Versuche es erneut.',
        'Unable to cast. Please try again.')) });
    } finally {
      sending.current = false;
    }
  }

  return <TooltipProvider delayDuration={220}>
    <ActionTooltip label={label}>
      <button type="button" aria-label={label} aria-pressed={active} aria-busy={cast.busy}
        aria-disabled={cast.busy} data-testid="chromecast-button" onClick={onClick}
        className="inline-grid shrink-0 place-items-center rounded-full hover:opacity-80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white aria-pressed:ring-2 aria-pressed:ring-[#ff4199] aria-busy:opacity-60"
        style={{ width: iconSize, height: iconSize }}>
        <img src={chromecastIcon} alt="" width={iconSize} height={iconSize} />
      </button>
    </ActionTooltip>
  </TooltipProvider>;
}
