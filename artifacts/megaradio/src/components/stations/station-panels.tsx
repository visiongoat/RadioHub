import { useState, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from 'wouter';
import { genreDisplayName } from '@workspace/seo-shared/genre-localization';
import { useTranslation } from '@/hooks/useTranslation';
import { useSeoRouting } from '@/hooks/useSeoRouting';
import { useStationRecommendations } from '@/hooks/useMLRecommendations';
import { apiRequest } from '@/lib/queryClient';
import { availableStations } from '@/utils/station-availability';
import StationLogo from '@/components/ui/station-logo';
import { playbackTrack } from '@/components/playback-subtitle';
import musicIcon from './assets/music-circle.svg';
import radioIcon from './assets/affiliated-radio.svg';
import { StationGroupStrip } from './station-group-strip';
import { panelCopy } from './station-panels-copy';
import './station-panels.css';

type Station = {
  _id: string;
  name: string;
  slug?: string;
  mediaGroupId?: string | null;
  countryCode?: string;
  genres?: string[];
  genre?: string;
  tags?: string;
};
type GroupPage = { stations: Station[]; nextOffset: number | null };
type Track = { title: string; artist?: string; playedAt?: number; spotifyTrackId?: string; artworkUrl?: string };
type Props = {
  station: Station;
  playing: boolean;
  track?: string;
  /** Opt back into the paired song history and station list below the strip. */
  showPanels?: boolean;
  similar: readonly { _id: string }[];
  onPlay: (station: Station) => void;
};

function SongRow({ song, region }: { song: Track; region: string }) {
  const [failed, setFailed] = useState(false);
  const { data: artwork } = useQuery({
    queryKey: ['station-history-artwork', region, song.artist, song.title, song.spotifyTrackId],
    queryFn: async () => {
      const { broadcastCover } = await import('./visuals/broadcastCover');
      const cover = await broadcastCover({ ...song, artist: song.artist || '' }, region);
      return cover?.fallback || cover?.image || null;
    },
    enabled: !song.artworkUrl, staleTime: 15 * 60_000, retry: false,
  });
  const image = song.artworkUrl || artwork;
  return (
    <li className="station-panel__row">
      <img className="station-panel__art" src={!failed && image ? image : musicIcon} alt=""
        loading="lazy" onError={() => setFailed(true)} />
      <span className="truncate" title={[song.artist, song.title].filter(Boolean).join(' - ')}>
        {song.artist && <><strong>{song.artist}</strong> - </>}{song.title}
      </span>
    </li>
  );
}

function useHistory(station: Station, playing: boolean, track?: string) {
  // A new broadcast title refreshes the five-song window. No per-card polling.
  const path = '/api/now-playing/' + encodeURIComponent(station._id);
  const { data } = useQuery<{ recentTracks?: Track[] }>({
    queryKey: [path, playing, track],
    queryFn: async ({ signal }) => (await apiRequest('GET', playing ? path : path + '?snapshot=1', { signal })).json(),
    staleTime: 15_000, gcTime: 60_000, retry: false, refetchOnMount: true, refetchOnWindowFocus: true,
    placeholderData: previous => previous,
  });
  const rows: Track[] = [];
  let previous: string | undefined;
  for (const song of data?.recentTracks || []) {
    const label = playbackTrack(song, station.name);
    if (!label || previous === label || !song.title?.trim()) continue;
    const [artist, ...title] = label.split(/\s+[-–—]\s+/);
    rows.push(song.artist && label === song.artist + ' - ' + song.title
      ? song : { ...song, artist: title.length ? artist : '', title: title.length ? title.join(' - ') : label });
    previous = label;
    if (rows.length === 5) break;
  }
  return rows;
}

function uniqueStations(stations: Station[], exclude: Set<string>) {
  return availableStations(stations).filter(row => {
    if (!row?._id || !row.name || exclude.has(row._id)) return false;
    exclude.add(row._id);
    return true;
  });
}

function useMediaGroup(station: Station) {
  const group = station.mediaGroupId?.trim();
  const groupQuery = useInfiniteQuery({
    queryKey: ['station-media-group', station._id, group],
    enabled: !!group,
    initialPageParam: 0,
    queryFn: async ({ signal, pageParam }): Promise<GroupPage> => {
      const path = '/api/stations/' + encodeURIComponent(station._id) + '/media-group?offset=' + pageParam;
      return (await apiRequest('GET', path, { signal })).json();
    },
    getNextPageParam: page => page.nextOffset ?? undefined,
    staleTime: 60_000, retry: 1, refetchOnMount: true,
  });
  const members = uniqueStations(groupQuery.data?.pages.flatMap(page => page.stations) || [], new Set([station._id]));
  const loadMore = () => {
    if (groupQuery.hasNextPage && !groupQuery.isFetching && !groupQuery.isFetchNextPageError) {
      void groupQuery.fetchNextPage({ cancelRefetch: false });
    }
  };
  return { group, groupQuery, members, loadMore };
}

export function StationPanels({ station, playing, track, similar, onPlay, showPanels = false }: Props) {
  const { language, localeTranslations } = useTranslation();
  const { getLocalizedUrl } = useSeoRouting();
  const media = useMediaGroup(station);
  if (!showPanels && !media.members.length) return null;

  const stationLink = (row: Station, strip: boolean) => {
    const genre = (Array.isArray(row.genres) && row.genres[0]) || row.genre || row.tags?.split(/[,;|]/)[0];
    const label = typeof genre === 'string' ? genreDisplayName({ name: genre }, language) : '';
    const current = row._id === station._id;
    return (
      <Link key={row._id} className={strip ? 'station-strip__card' : 'station-panel__row'}
        href={getLocalizedUrl('/station/' + (row.slug || row._id))}
        title={[row.name, label].filter(Boolean).join(' - ')} aria-current={current ? 'page' : undefined}
        onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          if (!current || !playing) onPlay(row);
        }}>
        <StationLogo station={row} size="sm" alt="" sizes={strip ? '38px' : '28px'}
          className={strip ? '!size-[38px] !rounded-[4.3px] shrink-0' : '!size-7 !rounded-[4px] shrink-0'} />
        {strip ? (
          <span className="station-strip__text">
            <strong className="truncate" dir="auto">{row.name}</strong>
            {label && <span className="truncate" dir="auto">{label}</span>}
          </span>
        ) : (
          <span className="truncate"><strong>{row.name}</strong>{label && ' - ' + label}</span>
        )}
      </Link>
    );
  };
  return (
    <>
      {media.members.length > 0 && (
        <StationGroupStrip title={panelCopy(language, localeTranslations).groupRadios} onNearEnd={media.loadMore}>
          {stationLink(station, true)}
          {media.members.map(row => stationLink(row, true))}
        </StationGroupStrip>
      )}
      {showPanels && (
        <StationPanelPair station={station} playing={playing} track={track} similar={similar}
          media={media} stationLink={stationLink} />
      )}
    </>
  );
}

type PairProps = Pick<Props, 'station' | 'playing' | 'track' | 'similar'> & {
  media: ReturnType<typeof useMediaGroup>;
  stationLink: (row: Station, strip: boolean) => ReactNode;
};

// Mount the pair only when requested so the strip never fetches history or recommendations.
function StationPanelPair({ station, playing, track, similar, media, stationLink }: PairProps) {
  const { language, localeTranslations, t } = useTranslation();
  const { group, groupQuery, members, loadMore } = media;
  const songs = useHistory(station, playing, track);
  const [firstRow, setFirstRow] = useState(0);
  const showGroup = members.length > 0;
  const suggest = !group || (!groupQuery.isPending && !showGroup);
  const recommendations = useStationRecommendations(suggest);
  const stations = showGroup ? members : suggest
    ? uniqueStations(recommendations.data || [], new Set([station._id, ...similar.map(item => item._id)])).slice(0, 5)
    : [];
  if (!songs.length && !stations.length) return null;

  const copy = panelCopy(language, localeTranslations);
  const displayGroup = group && !/^(?:[\da-f]{24}|[\da-f-]{36}|\d+)$/i.test(group) ? group : '';
  const groupTitle = displayGroup && language === 'tr'
    ? displayGroup + ' Grubu Radyoları'
    : [displayGroup, copy.affiliated].filter(Boolean).join(': ');
  const scrollable = showGroup && (members.length > 5 || groupQuery.hasNextPage);
  const first = Math.max(0, Math.min(firstRow, members.length - 5));
  const scrollMembers = (list: HTMLUListElement) => {
    if (!scrollable || !list.clientHeight) return;
    const rowHeight = list.clientHeight / 5;
    setFirstRow(Math.round(list.scrollTop / rowHeight));
    if (list.scrollHeight - list.scrollTop - list.clientHeight <= 2 * rowHeight) loadMore();
  };
  return (
    <div className="station-panels-band">
      <div className="container station-panels">
        <section className="station-panel station-panel--songs" aria-labelledby="station-history">
          <header><img src={musicIcon} alt="" /><h2 id="station-history">{copy.songs}</h2></header>
          {songs.length ? (
            <ol>{songs.map(song => (
              <SongRow key={JSON.stringify([song.playedAt, song.artist, song.title])} song={song} region={station.countryCode || ''} />
            ))}</ol>
          ) : <p className="station-panel__empty">{copy.empty}</p>}
        </section>
        {!!stations.length && (
          <section className="station-panel" aria-labelledby="station-affiliates">
            <header>
              <img src={radioIcon} alt="" />
              <h2 id="station-affiliates">{showGroup ? groupTitle : copy.forYou}</h2>
              {scrollable && <span className="station-panel__range" aria-hidden="true" dir="ltr">
                {first + 1}–{first + 5} / {members.length}{groupQuery.hasNextPage && '+'}
              </span>}
            </header>
            <ul id="station-members" aria-labelledby="station-affiliates" aria-busy={groupQuery.isFetchingNextPage}
              tabIndex={scrollable ? 0 : undefined} onScroll={event => scrollMembers(event.currentTarget)}>
              {stations.map(row => <li key={row._id}>{stationLink(row, false)}</li>)}
              {groupQuery.isFetchNextPageError && <li><button type="button"
                onClick={() => void groupQuery.fetchNextPage()}>{t('general_retry', 'Retry')}</button></li>}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
