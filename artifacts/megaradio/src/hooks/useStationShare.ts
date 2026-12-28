import { useRef } from 'react';
import { playbackTrack } from '@/components/playback-subtitle';
import { stationInvitation } from '@/utils/station-invitation';
import { getSupportedLanguage } from '@workspace/seo-shared/language-preference';
import { translateUrl } from '@workspace/seo-shared/url-translations';
import { useGlobalPlayer } from './useGlobalPlayer';
import { useTranslation } from './useTranslation';
import { useToast } from './use-toast';

type ShareStation = { _id: string; slug?: string | null; name: string };
type ShareMethod = 'native' | 'clipboard';

export function stationShareMessage(station: ShareStation, locale: string, song?: string) {
  const language = getSupportedLanguage(locale?.replace('_', '-')) || 'en';
  const { name, text } = stationInvitation(station, language, song);
  // A station ID redirects to its canonical slug, including for older favorites.
  const slug = station.slug?.trim();
  const id = slug && !/^(?:\.|\.\.)$|[/?#\\]/.test(slug) ? slug : station._id;
  const path = translateUrl('/station/' + encodeURIComponent(id), language);
  const url = 'https://themegaradio.com/' + language + path;
  // Some share targets drop the text when given separate text and URL fields.
  return { title: name + ' - MegaRadio', text: text + '\n' + url };
}

async function recordShare(id: string, method: ShareMethod) {
  // The event belongs to this action only. Never send the song, message or recipient.
  const body = JSON.stringify({ eventId: crypto.randomUUID(), method, platform: 'web' });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch('/api/stations/' + encodeURIComponent(id) + '/share', {
        method: 'POST', credentials: 'omit', keepalive: true, referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' }, body,
      });
      if (response.status < 500) return;
    } catch { /* Retry a lost acknowledgement with the same event ID. */ }
    if (!attempt) await new Promise(resolve => setTimeout(resolve, 750));
  }
}

export function useStationShare(station: ShareStation | null | undefined) {
  const { language, t } = useTranslation();
  const { currentStation, stationMeta, isPlaying, isLoading, hasError } = useGlobalPlayer();
  const { toast } = useToast();
  const busy = useRef(false);

  return async () => {
    if (!station?._id || busy.current) return;
    busy.current = true;
    try {
      const now = Date.now();
      const observedAt = stationMeta?.observedAt;
      const fresh = observedAt == null || (Number.isFinite(observedAt) && observedAt > now - 120_000 && observedAt <= now + 5_000);
      const song = isPlaying && !isLoading && !hasError && currentStation?._id === station._id && fresh
        ? playbackTrack(stationMeta, station.name) : undefined;
      const message = stationShareMessage(station, language, song);
      if (navigator.share) {
        try {
          await navigator.share(message);
          void recordShare(station._id, 'native').catch(() => {});
          return;
        } catch (error) {
          if ((error as Error | null)?.name === 'AbortError') return;
        }
      }
      await navigator.clipboard.writeText(message.text);
      void recordShare(station._id, 'clipboard').catch(() => {});
      toast({ title: t('success_link_copied', 'Link copied') });
    } catch {
      toast({ variant: 'destructive', title: t('profile_copy_failed', 'Could not copy the link.') });
    } finally {
      busy.current = false;
    }
  };
}
