import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { LoaderCircle, Pause, Play, Plus, Search, X } from 'lucide-react';
import type { StationWithCountry as Station } from '@workspace/db-shared/schema';
import { StationLogo } from '@/components/ui/station-logo';
import { useDebounce } from '@/hooks/use-debounce';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer.shell';
import { chatGet, getChatWorkflowCopy } from '@/lib/chat-workflow';
import { availableStations } from '@/utils/station-availability';

const sources = ['favorites', 'catalog'] as const;
type Source = typeof sources[number];
type StationResults = Station[] | { stations?: Station[]; data?: Station[] };

const validStations = (results?: StationResults) => availableStations(
  Array.isArray(results) ? results : results?.stations ?? results?.data ?? [],
).filter(station => /^[a-f0-9]{24}$/i.test(station._id));

function searchKey(value: string) {
  return value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');
}

interface ChatStationPickerProps {
  id: string;
  owner: string;
  language: string;
  onClose: () => void;
  onSelect: (station: Station) => void;
}

export default function ChatStationPicker({ id, owner, language, onSelect, onClose }: ChatStationPickerProps) {
  const copy = getChatWorkflowCopy(language);
  const player = useGlobalPlayer();
  const [pickedSource, setPickedSource] = useState<Source>();
  const [input, setInput] = useState('');
  const query = useDebounce(input.trim(), 280);
  const [requestedPreview, setRequestedPreview] = useState<string>();
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const previewRequest = useRef<AbortController | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const tabButtons = useRef<Partial<Record<Source, HTMLButtonElement>>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const labelId = useId();

  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
    const abortWhenHidden = () => {
      if (document.visibilityState === 'hidden') previewRequest.current?.abort();
    };
    document.addEventListener('visibilitychange', abortWhenHidden);
    return () => {
      document.removeEventListener('visibilitychange', abortWhenHidden);
      previewRequest.current?.abort();
      previewRequest.current = null;
    };
  }, []);

  const favorites = useQuery({
    queryKey: ['/api/user/favorites', owner, 'chat-picker'],
    queryFn: ({ signal }) => chatGet<StationResults>('/api/user/favorites?sort=newest', signal),
    select: validStations,
    refetchOnMount: true,
    retry: false,
  });
  const source = pickedSource ?? (favorites.isPending || favorites.isError || favorites.data?.length ? 'favorites' : 'catalog');
  const catalog = useQuery({
    queryKey: ['/api/stations', 'chat-picker', query],
    async queryFn({ signal }) {
      const params = new URLSearchParams({ limit: '24', sort: 'votes', order: 'desc', excludeBroken: 'true' });
      if (query) params.set('search', query);
      return chatGet<StationResults>(`/api/stations?${params}`, signal);
    },
    select: validStations,
    enabled: source === 'catalog' && query === input.trim(),
    staleTime: 60_000,
    retry: false,
  });
  const favoriteResults = useMemo(() => {
    const term = searchKey(input.trim());
    if (!term) return favorites.data;
    return favorites.data?.filter(station =>
      searchKey([station.name, station.country, station.state, station.tags].filter(Boolean).join(' ')).includes(term),
    );
  }, [favorites.data, input]);
  const activeQuery = source === 'favorites' ? favorites : catalog;
  const waitingForSearch = source === 'catalog' && query !== input.trim();
  const stations = source === 'favorites' ? favoriteResults : waitingForSearch ? undefined : catalog.data;
  const busy = waitingForSearch || activeQuery.isPending;
  const showError = !waitingForSearch && activeQuery.isError;

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [source, input]);

  async function preview(station: Station) {
    if (previewRequest.current) return;
    setPreviewError(false);
    setRequestedPreview(station._id);
    if (player.currentStation?._id === station._id && player.isPlaying) {
      player.pause();
      return;
    }
    const request = new AbortController();
    previewRequest.current = request;
    setLoadingPreview(true);
    try {
      const playable = station.url || station.urlResolved ? station : await chatGet<Station>(`/api/station/${station._id}`, request.signal);
      if (!request.signal.aborted) await player.playStation(playable);
    } catch {
      if (!request.signal.aborted) setPreviewError(true);
    } finally {
      if (previewRequest.current === request) {
        previewRequest.current = null;
        setLoadingPreview(false);
      }
    }
  }

  return (
    <section id={id} className="chat-radio-picker" aria-labelledby={labelId}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}>
      <header className="chat-radio-picker-heading">
        <span className="group-frequency-mark" aria-hidden="true" />
        <h2 id={labelId}>{copy.chat_radio_choose}</h2>
        <button ref={closeButton} type="button" className="chat-radio-picker-action" aria-label={copy.close} onClick={onClose}>
          <X size={21} aria-hidden="true" />
        </button>
      </header>
      <label className="chat-radio-picker-search">
        <Search size={20} aria-hidden="true" />
        <input type="search" dir="auto" autoComplete="off" maxLength={100} value={input}
          placeholder={copy.chat_radio_search} aria-label={copy.chat_radio_search}
          onChange={event => setInput(event.target.value)} />
      </label>
      <div className="chat-radio-picker-tabs" role="tablist" aria-labelledby={labelId}>
        {sources.map(value => (
          <button key={value} ref={button => { if (button) tabButtons.current[value] = button; }} type="button" role="tab"
            id={`${id}-${value}`} aria-controls={`${id}-results`} aria-selected={source === value} tabIndex={source === value ? 0 : -1}
            onClick={() => setPickedSource(value)}
            onKeyDown={event => {
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === 'Home' ? 'favorites' : event.key === 'End' ? 'catalog' : value === 'favorites' ? 'catalog' : 'favorites';
              setPickedSource(next);
              tabButtons.current[next]?.focus();
            }}>
            {value === 'favorites' ? copy.chat_radio_favorites : copy.chat_radio_library}
          </button>
        ))}
      </div>
      <div ref={listRef} id={`${id}-results`} className="chat-radio-picker-results" role="tabpanel"
        aria-labelledby={`${id}-${source}`} aria-busy={busy}>
        {busy ? <p className="chat-radio-picker-status" role="status">{copy.loading}</p>
          : showError ? <div className="chat-radio-picker-status" role="alert">
            <p>{copy.chat_radio_load_error}</p>
            <button type="button" onClick={() => void activeQuery.refetch()}>{copy.retry}</button>
          </div> : !stations?.length ? <p className="chat-radio-picker-status" role="status">{copy.chat_radio_empty}</p>
          : stations.map(station => {
            const selected = player.currentStation?._id === station._id;
            const playing = selected && player.isPlaying;
            const opening = requestedPreview === station._id && (loadingPreview || selected && player.isLoading);
            return (
              <div key={station._id} className="chat-radio-picker-row">
                <button type="button" className="chat-radio-picker-station" onClick={() => onSelect(station)}>
                  <StationLogo station={station} size="sm" className="chat-radio-picker-logo" />
                  <span className="min-w-0">
                    <strong className="block truncate">{station.name}</strong>
                    <small className="block truncate">{station.country || station.tags?.split(',')[0]}</small>
                  </span>
                </button>
                <button type="button" className="chat-radio-picker-action" onClick={() => void preview(station)}
                  disabled={loadingPreview || opening || !player.isHydrated}
                  aria-label={`${playing ? copy.chat_radio_pause : copy.chat_radio_listen} ${station.name}`}>
                  {opening ? <LoaderCircle size={20} className="animate-spin" aria-hidden="true" />
                    : playing ? <Pause size={20} aria-hidden="true" /> : <Play size={20} aria-hidden="true" />}
                </button>
                <button type="button" className="chat-radio-picker-action chat-radio-picker-add"
                  aria-label={`${copy.chat_radio_choose} · ${station.name}`} onClick={() => onSelect(station)}>
                  <Plus size={21} aria-hidden="true" />
                </button>
              </div>
            );
          })}
      </div>
      {(previewError || requestedPreview && requestedPreview === player.currentStation?._id && player.hasError) &&
        <p className="chat-radio-picker-error" role="alert">{copy.chat_radio_unavailable}</p>}
    </section>
  );
}
