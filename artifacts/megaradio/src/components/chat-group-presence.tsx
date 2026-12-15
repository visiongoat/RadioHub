import { useEffect, useRef } from 'react';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer.shell';
import { apiRequest, oauthBearerHeader } from '@/lib/queryClient';

export function ChatGroupPresence({ groupId, stationId }: { groupId: string; stationId: string }) {
  const { audioElement, currentStation, isPlaying, isLoading, hasError } = useGlobalPlayer();
  const client = useRef('web-group-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
  const revision = useRef(0);

  useEffect(() => {
    if (!audioElement || currentStation?._id !== stationId || !isPlaying || isLoading || hasError) return;
    let published = false;
    const update = () => {
      const active = !document.hidden && !audioElement.paused && audioElement.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      if (active || published) report(active);
    };
    const report = (listening: boolean) => {
      published = listening;
      void apiRequest('POST', '/api/messages/groups/' + groupId + '/listening', {
        headers: oauthBearerHeader(), body: { stationId, clientId: client.current, revision: ++revision.current, listening },
      }).catch(() => {});
    };
    update();
    document.addEventListener('visibilitychange', update);
    const interval = setInterval(update, 15_000);
    return () => {
      document.removeEventListener('visibilitychange', update);
      clearInterval(interval);
      if (published) report(false);
    };
  }, [audioElement, currentStation?._id, groupId, hasError, isLoading, isPlaying, stationId]);
  return null;
}
