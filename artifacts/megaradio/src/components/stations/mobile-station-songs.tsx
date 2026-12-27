import { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useTranslation } from '@/hooks/useTranslation';
import AnimatedEqualizer from '@/components/ui/animated-equalizer';
import { lookupAppleSong, storefront } from './visuals/appleSongCatalog';
import { appleCover } from './visuals/broadcastCover';
import { useHistory, normalizeSong, type Track } from './use-station-history';
import { useSongPreview } from './use-song-preview';
import { previewCopy } from './song-preview-copy';
import { panelCopy } from './station-panels-copy';
import musicIcon from './assets/music-circle.svg';
import storeBadge from './visuals/itunes.svg';
import './mobile-station-songs.css';

type Props = {
  station: { _id: string; name: string; countryCode?: string | null };
  playing: boolean;
  track?: string;
};

const keyFor = (song: Track) => [song.artist, song.title].filter(Boolean).join(' - ')
  .normalize('NFKC').toLowerCase().replace(/\u0307/g, '');
const recentWindow = 2 * 60 * 60_000;

class DeferredLookup extends Error {
  constructor(readonly retryAfter: number) {
    super('Song catalog temporarily unavailable');
  }
}

function useRecentSongs({ station, playing, track }: Props) {
  const snapshot = useHistory(station, playing, track);
  const [songs, setSongs] = useState<Track[]>([]);
  useEffect(() => {
    // The parent keys the component by station. Keep its observed ICY changes
    // through gaps in the feed and the pause caused by a song preview.
    const live = playing && track ? normalizeSong({ title: track }, station.name) : null;
    const now = Date.now();
    setSongs(previous => {
      const byTitle = new Map<string, Track>();
      const frames = live ? [live, ...snapshot] : snapshot;
      for (const song of [...frames, ...previous]) {
        if (song.playedAt && now - song.playedAt > recentWindow) continue;
        const key = keyFor(song);
        if (!byTitle.has(key)) byTitle.set(key, { ...song, playedAt: song.playedAt || now });
        if (byTitle.size === 5) break;
      }
      return Array.from(byTitle.values());
    });
  }, [snapshot, station.name, playing, track]);
  return songs;
}

export default function MobileStationSongs(props: Props) {
  const { language, localeTranslations, t } = useTranslation();
  const songs = useRecentSongs(props);
  const region = storefront(globalThis.navigator?.language?.match(/-([a-z]{2})$/i)?.[1] || props.station.countryCode);
  const matches = useQueries({
    queries: songs.map(song => ({
      queryKey: ['station-preview', region, keyFor(song)],
      queryFn: async () => {
        let delay = 0;
        const match = await lookupAppleSong({ artist: song.artist || '', title: song.title }, region, ms => { delay = ms; });
        if (delay) throw new DeferredLookup(delay);
        return match;
      },
      staleTime: 3 * 60_000, gcTime: 15 * 60_000, retry: 1,
      retryDelay: (_: number, error: Error) => error instanceof DeferredLookup ? error.retryAfter : 3500,
    })),
  });
  const { active, selected, select, stop, blocked } = useSongPreview();
  const promoted = selected ?? matches.find(result => !!result.data)?.data;
  useEffect(() => {
    if (active && !songs.some(song => keyFor(song) === active.key)) stop();
  }, [active, songs, stop]);

  if (!songs.length) return null;
  const copy = previewCopy(language);
  const playLabel = t('song_preview_play', copy.play);
  const stopLabel = t('song_preview_stop', copy.stop);
  return (
    <div className="container station-panels station-song-history">
      <section className="station-panel station-panel--songs" aria-labelledby="station-history">
        <header>
          <img src={musicIcon} alt="" />
          <h2 id="station-history">{panelCopy(language, localeTranslations).songs}</h2>
        </header>
        <ol>
          {songs.map((song, index) => {
            const match = matches[index].data;
            const key = keyFor(song);
            const label = [song.artist, song.title].filter(Boolean).join(' - ');
            const current = active?.key === key;
            const playing = current && active.audible;
            const content = <>
              <span className="station-song-cover">
                <img className="station-panel__art" src={match?.artworkUrl || song.artworkUrl || musicIcon}
                  loading="lazy" alt="" onError={e => {
                    if (e.currentTarget.getAttribute('src') !== musicIcon) e.currentTarget.src = musicIcon;
                  }} />
                {current && <span aria-hidden="true">
                  {playing ? <svg width="23" height="23" viewBox="0 0 24 24" fill="#fff">
                    <path d="M4.5 7.5a3 3 0 013-3h9a3 3 0 013 3v9a3 3 0 01-3 3h-9a3 3 0 01-3-3v-9z" />
                  </svg> : <span className="size-4 rounded-full border-2 border-t-transparent motion-safe:animate-spin" />}
                </span>}
              </span>
              <span className="station-song-title" dir="auto">
                {song.artist && <><strong>{song.artist}</strong> - </>}{song.title}
              </span>
              {playing && <span className="station-playing-equalizer">
                <AnimatedEqualizer isPlaying color="#F2F2F7" />
              </span>}
            </>;
            return <li key={key}>
              {match?.previewUrl && !blocked ? (
                <button type="button" className="station-panel__row" onClick={() => select(key, match)}
                  aria-label={label + ', ' + (current ? stopLabel : playLabel)}
                  aria-pressed={current} aria-busy={current && !playing}>{content}</button>
              ) : match ? (
                <a className="station-panel__row" href={appleCover(match).link} target="_blank" rel="noopener noreferrer"
                  aria-label={label + ', iTunes Store'}>{content}</a>
              ) : <div className="station-panel__row">{content}</div>}
            </li>;
          })}
        </ol>
      </section>
      {promoted && <div className="station-song-credit">
        <span lang="en">Provided courtesy of iTunes</span>
        <a href={appleCover(promoted).link} target="_blank" rel="noopener noreferrer"
          aria-label={[promoted.artist, promoted.title, 'iTunes Store'].join(', ')}>
          <img src={storeBadge} alt="iTunes Store" width={80} height={16} />
        </a>
      </div>}
    </div>
  );
}
