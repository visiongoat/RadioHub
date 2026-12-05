import type { MouseEvent } from 'react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { useGlobalPlayer } from './useGlobalPlayer.shell';

type StationResult = Pick<Station, 'name'> & Partial<Station>;

/** Start inside the click when the catalog already has the stream URL. */
export function usePlaySelectedStation() {
  const { currentStation, isPlaying, isLoading, playStation } = useGlobalPlayer();

  return (station: StationResult, event?: MouseEvent<HTMLAnchorElement>) => {
    if (event && (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) return;
    if (!station._id || !(station.urlResolved || station.url)) return;
    if (currentStation?._id === station._id && (isPlaying || isLoading)) return;
    void playStation({ ...station, _id: station._id, url: station.url || '' });
  };
}
