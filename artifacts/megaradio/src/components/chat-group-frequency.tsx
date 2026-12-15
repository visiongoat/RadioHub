import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, LoaderCircle, Pause } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer.shell';
import { groupGenreLabel, getChatWorkflowCopy, type WebChatGroup } from '@/lib/chat-workflow';
import { discoveryStationIsEligible, loadDiscoveryDeck, recentlyDiscovered, rejectDiscoveryStation, rememberDiscovery, verifyDiscoveryStation, type DiscoveryStation } from '@/lib/chat-group-discovery';

const asset = '/images/chat/';

function GroupFrequencyMark() {
  return <span aria-hidden="true" className="group-frequency-mark" />;
}

function FrequencyLine({ pull = 0, playing = false, wave = false }: { pull?: number; playing?: boolean; wave?: boolean }) {
  const tension = Math.max(-1, Math.min(1, pull / 76));
  const points = Array.from({ length: 49 }, (_, index) => {
    const position = (index - 24) / 24;
    const envelope = 1 - position * position;
    return {
      x: 152 + 144 * position + 18 * tension * envelope,
      y: 33 - (5 + Math.abs(tension) * 10) * envelope * (1 + tension * position * .35),
      envelope: 1 - Math.abs(position),
    };
  });
  const cursor = 152 + Math.max(-110, Math.min(110, pull * 1.45));
  return <svg viewBox="0 0 304 58" className={wave ? 'group-frequency-wave' : 'group-frequency-line'} aria-hidden="true">
    {!wave && <polyline points={points.map(point => point.x + ',' + point.y).join(' ')} fill="none" stroke="#ff4199" opacity={.12 + Math.abs(tension) * .5} />}
    {points.map(({ x, y, envelope }, index) => {
      const height = wave && playing ? 4 + envelope * (10 + 16 * (Math.sin(index * 1.9) + 1) / 2) : index % 5 === 0 ? 16 : index % 2 === 0 ? 10 : 6;
      return <rect key={index} x={wave ? 8 + index * 6 : x} y={(wave ? 29 : y) - height / 2} width="1.5" height={height} rx=".75"
        fill={playing || Math.abs(pull) > 10 && Math.abs(x - cursor) < 16 ? '#ff4199' : '#d8d7df'} opacity={.12 + envelope * .52}
        className={playing ? 'group-frequency-tick' : undefined} style={{ animationDelay: -(index % 11) * .083 + 's' }} />;
    })}
    {!wave && <rect x={cursor - 1} y={16 - Math.abs(tension) * 3} width="2" height="31" rx="1" fill="#ff4199" />}
  </svg>;
}

function waitForMainPlayback(audio: HTMLMediaElement, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const finish = (ok: boolean) => {
      signal.removeEventListener('abort', failed);
      audio.removeEventListener('timeupdate', onTime);
      if (ok) resolve(); else reject(new Error('Broadcast unavailable'));
    };
    const failed = () => finish(false);
    const onTime = () => {
      if (!audio.paused && audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && audio.currentTime > .1) finish(true);
    };
    if (signal.aborted) { failed(); return; }
    signal.addEventListener('abort', failed, { once: true });
    audio.addEventListener('timeupdate', onTime);
    // The global player can recover from a failed source. Let it use its normal retry path.
  });
}

interface Props {
  group: WebChatGroup;
  owner: string;
  language: string;
  trigger: HTMLElement | null;
  onClose: () => void;
  onDetails: () => void;
  onShare: (station: DiscoveryStation) => Promise<void>;
}

export default function ChatGroupFrequency({ group, owner, language, trigger, onClose, onDetails, onShare }: Props) {
  const copy = getChatWorkflowCopy(language);
  const genres = group.genres ?? [];
  const player = useGlobalPlayer();
  const latestPlayer = useRef(player);
  latestPlayer.current = player;
  const catalog = useQuery({ queryKey: ['chat-shared-frequency', ...genres], enabled: genres.length > 0,
    queryFn: ({ signal }) => loadDiscoveryDeck(genres, signal), staleTime: 60_000 });
  const deck = catalog.data ?? [];
  const [station, setStation] = useState<DiscoveryStation>();
  const [revealed, setRevealed] = useState(false);
  const [ready, setReady] = useState(false);
  const [offer, setOffer] = useState(false);
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [problem, setProblem] = useState<'preview' | 'share'>();
  const [shared, setShared] = useState(() => new Set<string>());
  const request = useRef<AbortController | undefined>(undefined);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drag = useRef<{ id: number; x: number; delta: number } | undefined>(undefined);
  const ignoreClick = useRef(false);
  const posting = useRef(false);
  const started = useRef<string | undefined>(undefined);
  const pendingDirection = useRef<-1 | 1 | undefined>(undefined);
  const playing = ready && player.currentStation?._id === station?._id && player.isPlaying && !player.isLoading && !player.hasError;
  const close = () => { if (!posting.current) onClose(); };
  const cancel = () => {
    request.current?.abort();
    request.current = undefined;
    clearTimeout(delay.current);
    const candidate = started.current;
    started.current = undefined;
    if (candidate && latestPlayer.current.currentStation?._id === candidate) latestPlayer.current.stop();
  };

  useEffect(() => {
    const onVisibility = () => {
      if (!document.hidden) return;
      pendingDirection.current = undefined;
      cancel();
      setBusy(false);
      setPull(0);
      drag.current = undefined;
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { cancel(); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);

  useEffect(() => {
    if (!station || player.currentStation?._id !== station._id || !player.hasError || !ready) return;
    rejectDiscoveryStation(station._id);
    setReady(false);
    setOffer(false);
    setProblem('preview');
  }, [player.currentStation?._id, player.hasError, ready, station]);

  const audition = async (direction: -1 | 1, same = false) => {
    if (document.hidden || request.current || posting.current) return;
    if (catalog.isPending && !deck.length || !player.isHydrated) { pendingDirection.current = direction; return; }
    if (!deck.length || !player.audioElement) return;
    pendingDirection.current = undefined;
    const current = station ? deck.findIndex(item => item._id === station._id) : direction === 1 ? -1 : 0;
    const ordered = deck.map((_, offset) => deck[(current + direction * (offset + 1) + deck.length) % deck.length])
      .filter(item => discoveryStationIsEligible(item._id));
    const fresh = ordered.filter(item => !recentlyDiscovered(owner).includes(item._id));
    const pool = same && station ? [station] : fresh.length ? fresh : ordered;
    const differentCountry = pool.filter(item => (item.countrycode || item.country) !== (station?.countrycode || station?.country));
    const candidates = same || !differentCountry.length ? pool.slice(0, 2) : differentCountry.slice(0, 2);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    clearTimeout(delay.current);
    setProblem(undefined);
    setOffer(false);
    setReady(false);
    setRevealed(true);
    if (!same) setStation(undefined);
    if (playing) player.pause();
    const budget = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    try {
      const probes = new AbortController();
      const probeSignal = AbortSignal.any([budget, probes.signal]);
      const candidate = await Promise.any(candidates.map(async item => {
        const verified = await verifyDiscoveryStation(item, probeSignal);
        if (!verified) throw new Error('Station unavailable');
        return verified;
      })).finally(() => probes.abort());
      if (budget.aborted) throw new Error('Broadcast unavailable');
      setStation(candidate);
      started.current = candidate._id;
      await player.playStation(candidate);
      await waitForMainPlayback(player.audioElement, budget);
      if (budget.aborted || latestPlayer.current.currentStation?._id !== candidate._id) throw new Error('Playback changed');
      started.current = undefined;
      rememberDiscovery(owner, candidate._id);
      setReady(true);
      delay.current = setTimeout(() => setOffer(true), 1800);
    } catch {
      if (!controller.signal.aborted) {
        if (started.current) {
          rejectDiscoveryStation(started.current);
          if (latestPlayer.current.currentStation?._id === started.current) latestPlayer.current.stop();
        }
        setProblem('preview');
      }
    } finally {
      controller.abort();
      if (request.current === controller) {
        request.current = undefined;
        started.current = undefined;
        setBusy(false);
      }
    }
  };

  useEffect(() => {
    if (!catalog.isFetching && !deck.length) pendingDirection.current = undefined;
    if (pendingDirection.current && deck.length && player.isHydrated) void audition(pendingDirection.current);
  }, [catalog.isFetching, deck.length, player.isHydrated]);

  const share = async () => {
    if (!station || !playing || !offer || posting.current || shared.has(station._id)) return;
    posting.current = true;
    setSharing(true);
    setProblem(undefined);
    try {
      await onShare(station);
      setShared(previous => new Set(previous).add(station._id));
    } catch { setProblem('share'); }
    finally { posting.current = false; setSharing(false); }
  };

  const rediscover = () => {
    if (playing) player.pause();
    clearTimeout(delay.current);
    setRevealed(false);
    setReady(false);
    setOffer(false);
    setProblem(undefined);
  };

  const begin = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    ignoreClick.current = false;
    drag.current = { id: event.pointerId, x: event.clientX, delta: 0 };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const delta = event.clientX - drag.current.x;
    drag.current.delta = delta;
    setPull(Math.max(-86, Math.min(86, delta)));
  };
  const end = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    if (drag.current?.id !== event.pointerId) return;
    const delta = drag.current.delta;
    drag.current = undefined;
    setPull(0);
    if (cancelled || Math.abs(delta) < 26) return;
    ignoreClick.current = true;
    void audition(delta < 0 ? 1 : -1);
  };

  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className="group-frequency-dialog" dir={/^(ar|he)(-|$)/.test(language) ? 'rtl' : 'ltr'} dismiss={false} onCloseAutoFocus={event => {
      if (trigger?.isConnected) { event.preventDefault(); trigger.focus(); }
    }}>
      <header className="group-frequency-heading">
        <GroupFrequencyMark />
        <div className="min-w-0 flex-1">
          <DialogTitle>{copy.group_discovery_title}</DialogTitle>
          <DialogDescription>{genres.map(genre => groupGenreLabel(copy, genre)).join(' · ') || copy.group_music_title}</DialogDescription>
        </div>
        <DialogClose aria-label={copy.close} className="group-frequency-touch" disabled={sharing}>
          <img width="28" height="28" src={asset + 'discovery-close.svg'} alt="" />
        </DialogClose>
      </header>
      {!genres.length || !catalog.isPending && !deck.length ? <div className="group-frequency-empty">
        <p>{!genres.length ? copy.group_discovery_no_genres : catalog.isError ? copy.group_discovery_load_failed : copy.group_discovery_empty}</p>
        {!genres.length ? <button className="group-frequency-link" onClick={onDetails}>{copy.group_details}</button>
          : <button className="group-frequency-link" onClick={() => void catalog.refetch()}>{copy.retry}</button>}
      </div> : <>
        <button type="button" className="group-frequency-dial" aria-label={copy.group_discovery_dial} title={copy.group_discovery_hint}
          disabled={busy || sharing} onPointerDown={begin} onPointerMove={move} onPointerUp={event => end(event)}
          onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}
          onClick={() => { if (ignoreClick.current) { ignoreClick.current = false; return; } void audition(1); }}>
          <FrequencyLine pull={pull} />
          <span className="group-frequency-dial-arrow start"><ChevronLeft size={17}/></span>
          <span className="group-frequency-dial-arrow end"><ChevronRight size={17}/></span>
          <span className="group-frequency-dial-label">{Math.abs(pull) >= 26 ? copy.group_discovery_release : revealed ? copy.group_discovery_found : copy.group_discovery_dial_label}</span>
        </button>
        <div className="group-frequency-visual" style={{ '--pull': pull + 'px', '--pull-scale': 1 + Math.abs(pull) / 1100 } as CSSProperties}>
          {!revealed ? <button type="button" className="group-frequency-sphere" aria-label={copy.group_discovery_dial} onClick={() => void audition(1)}>
            <img className="group-frequency-resonance" src={asset + 'discovery-resonance.webp'} alt="" />
            <img className="group-frequency-glass" src={asset + 'discovery-glass-orb.webp'} alt="" />
            <GroupFrequencyMark />
            <img width="132" height="28" src={asset + 'mega-wordmark-figma.svg'} alt="" />
          </button> : station && <button type="button" className="group-frequency-artwork" aria-label={copy.group_discovery_dial} disabled={busy || sharing}
            onPointerDown={begin} onPointerMove={move} onPointerUp={event => end(event)}
            onPointerCancel={event => end(event, true)} onLostPointerCapture={event => end(event, true)}
            onClick={() => { if (ignoreClick.current) { ignoreClick.current = false; return; } if (playing) player.pause(); else if (ready && player.currentStation?._id === station._id) player.resume(); else void audition(1, true); }}>
            <img src={station.artwork} alt="" width="188" height="188" draggable={false} />
          </button>}
        </div>
        {revealed ? <>
          <div className="group-frequency-station"><strong dir="auto">{station?.name}</strong>{station?.country && <span>{station.country}</span>}</div>
          <div className="group-frequency-controls">
            <button type="button" className="group-frequency-touch" disabled={busy || sharing} aria-label={copy.group_discovery_previous} onClick={() => void audition(-1)}>
              <img src={asset + 'discovery-previous.svg'} width="22" height="22" alt="" />
            </button>
            <button type="button" className="group-frequency-play" disabled={busy || sharing || !station} aria-label={playing ? copy.chat_radio_pause : copy.chat_radio_listen}
              onClick={() => { if (playing) player.pause(); else if (ready && player.currentStation?._id === station?._id) player.resume(); else void audition(1, true); }}>
              {busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={18} /> : <><FrequencyLine wave playing={playing} />
                <span className="group-frequency-play-icon">{playing ? <Pause size={13} fill="currentColor" /> : <img src={asset + 'discovery-play.svg'} width="22" height="22" alt="" />}</span></>}
            </button>
            <button type="button" className="group-frequency-touch" disabled={busy || sharing} aria-label={copy.group_discovery_next} onClick={() => void audition(1)}>
              <img src={asset + 'discovery-next.svg'} width="22" height="22" alt="" />
            </button>
          </div>
        </> : <p className="group-frequency-instruction">{copy.group_discovery_orb_hint}</p>}
        <div className="group-frequency-decision" aria-live="polite">
          {(catalog.isPending || busy) && <p role="status"><LoaderCircle aria-hidden="true" className="animate-spin" size={16} />{busy ? copy.group_discovery_preview_loading : copy.group_discovery_loading}</p>}
          {problem === 'preview' && <><p role="alert">{copy.group_discovery_preview_failed}</p>
            <button className="group-frequency-link" onClick={() => void audition(1)}>{copy.group_discovery_rediscover}</button></>}
          {station && ready && offer && <><button type="button" className="group-frequency-share" disabled={sharing || shared.has(station._id) || !playing} onClick={() => void share()}>
            {sharing ? copy.loading : shared.has(station._id) ? copy.group_discovery_shared_button : copy.group_discovery_share}
          </button><button type="button" className="group-frequency-again" disabled={sharing} onClick={rediscover}>{copy.group_discovery_rediscover}</button></>}
          {ready && !offer && playing && <p>{copy.group_discovery_private}</p>}
          {problem === 'share' && <p role="alert">{copy.group_discovery_failed}</p>}
        </div>
      </>}
    </DialogContent>
  </Dialog>;
}
