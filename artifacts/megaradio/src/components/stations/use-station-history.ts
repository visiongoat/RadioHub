import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { playbackTrack } from '@/components/playback-subtitle';
import { apiRequest } from '@/lib/queryClient';

export type Track = { title: string; artist?: string; playedAt?: number; spotifyTrackId?: string; artworkUrl?: string };

export function normalizeSong(song: Partial<Track>, station: string): Track | undefined {
  const label = playbackTrack(song, station);
  if (!label || typeof song?.title !== 'string' || !song.title.trim()) return;
  if (song.artist && label === song.artist + ' - ' + song.title) return { ...song, title: song.title };
  const [artist, ...title] = label.split(/\s+[-–—]\s+/);
  return { ...song, artist: title.length ? artist : '', title: title.length ? title.join(' - ') : label };
}

export function useHistory(station: { _id: string; name: string }, playing: boolean, track?: string) {
  // A new broadcast title refreshes the five-song window. No per-card polling.
  const path = '/api/now-playing/' + encodeURIComponent(station._id);
  const { data } = useQuery<Partial<Track> & { recentTracks?: Track[]; isAd?: boolean }>({
    queryKey: [path, playing, track],
    queryFn: async ({ signal }) => (await apiRequest('GET', playing ? path : path + '?snapshot=1', { signal })).json(),
    staleTime: 15_000, gcTime: 60_000, retry: false, refetchOnMount: true, refetchOnWindowFocus: true,
    placeholderData: previous => previous,
  });
  return useMemo(() => {
    const rows: Track[] = [];
    // Some stations report only the currently observed frame.
    const recent = Array.isArray(data?.recentTracks) ? data.recentTracks : [];
    const frames = recent.length ? recent : data && !data.isAd ? [data] : [];
    for (const song of frames) {
      const row = normalizeSong(song, station.name);
      if (!row || (rows.at(-1)?.artist === row.artist && rows.at(-1)?.title === row.title)) continue;
      rows.push(row);
      if (rows.length === 5) break;
    }
    return rows;
  }, [data, station.name]);
}
