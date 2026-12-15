import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type RefObject } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, LoaderCircle, Pause, Play } from 'lucide-react';
import { ChatFrequencyCarousel, carouselIndex, FrequencyCountryBadge } from '@/components/chat-frequency-carousel';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { ChatGroupMusicStyles } from '@/components/chat-group-music-styles';
import { PublicProfileAvatar } from '@/components/ui/public-profile-avatar';
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer.shell';
import { useIsMobile } from '@/hooks/use-mobile';
import { groupGenreLabel, getChatWorkflowCopy, type ChatContact } from '@/lib/chat-workflow';
import { discoveryStationIsEligible, loadDiscoveryDeck, recentlyDiscovered, rejectDiscoveryStation, rememberDiscovery, verifyDiscoveryStation, type DiscoveryStation } from '@/lib/chat-group-discovery';

const asset = '/images/chat/';
const releaseThreshold = 26;
const maxPull = 86;

type Direction = -1 | 1;
type DiscoveryMotion = { repeat?: boolean; pullDistance?: number };

function GroupFrequencyMark() {
  return <span aria-hidden="true" className="group-frequency-mark" />;
}

function needleOffset(pull: number) {
  return Math.max(-110, Math.min(110, pull * 1.45));
}

function FrequencyLine({ pull = 0, release, playing = false, wave = false }: {
  pull?: number;
  release?: number;
  playing?: boolean;
  wave?: boolean;
}) {
  const needle = useRef<SVGGElement>(null);
  const flash = useRef<SVGRectElement>(null);
  useLayoutEffect(() => {
    if (!release || !needle.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = needleOffset(release);
    const direction = Math.sign(start);
    const impact = -direction * 144;
    const motion = needle.current.animate([
      { transform: 'translateX(' + start + 'px)', offset: 0, easing: 'cubic-bezier(.39,.04,.74,.38)' },
      { transform: 'translateX(' + impact + 'px)', offset: .39, easing: 'cubic-bezier(.15,.55,.3,1)' },
      { transform: 'translateX(' + (impact + direction * 13) + 'px)', offset: .46, easing: 'cubic-bezier(.24,.74,.28,1)' },
      { transform: 'translateX(' + (direction * 9) + 'px)', offset: .79, easing: 'ease-out' },
      { transform: 'translateX(' + (-direction * 3) + 'px)', offset: .91, easing: 'ease-out' },
      { transform: 'translateX(0px)', offset: 1 },
    ], 510);
    const glow = flash.current?.animate([
      { opacity: .14, offset: 0 },
      { opacity: .47, offset: .34 },
      { opacity: .68, offset: .39 },
      { opacity: .12, offset: .69 },
      { opacity: 0, offset: 1 },
    ], 510);
    return () => { motion.cancel(); glow?.cancel(); };
  }, [release]);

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
  const strength = Math.abs(tension);
  const offset = needleOffset(pull);
  const cursor = 152 + offset;
  const line = points.map(point => point.x + ',' + point.y).join(' ');
  return <svg viewBox="0 0 304 58" preserveAspectRatio="none" className={wave ? 'group-frequency-wave' : 'group-frequency-line'} aria-hidden="true">
    {!wave && <>
      <polyline points={line} fill="none" stroke="#ff4199" strokeWidth="5" strokeLinecap="round" opacity={strength * .13} />
      <polyline points={line} fill="none" stroke="#ff4199" strokeWidth="1.25" opacity={.16 + strength * .57} />
    </>}
    {points.map(({ x, y, envelope }, index) => {
      const height = wave && playing ? 4 + envelope * (10 + 16 * (Math.sin(index * 1.9) + 1) / 2) : index % 5 === 0 ? 16 : index % 2 === 0 ? 10 : 6;
      const glow = wave ? 0 : strength * Math.max(0, 1 - Math.abs(x - cursor) / 40);
      return <rect key={index} x={wave ? 8 + index * 6 : x} y={(wave ? 29 : y) - height / 2}
        width={1.5 + glow * .4} height={height} rx=".75"
        fill={playing || glow > .12 ? '#ff4199' : '#d8d7df'} opacity={Math.min(1, .12 + envelope * .52 + glow * .53)}
        className={playing ? 'group-frequency-tick' : undefined} style={{ animationDelay: -(index % 11) * .083 + 's' }} />;
    })}
    {!wave && <g ref={needle} className="group-frequency-needle" style={{ transform: 'translateX(' + offset + 'px)' }}>
      <rect ref={flash} x="149.3" y={16 - strength * 4} width="5.4" height={31 + strength * 6} rx="2.7" fill="#ff4199" opacity={strength * .25} />
      <rect x="151" y={16 - strength * 4} width="2" height={31 + strength * 6} rx="1" fill="#ff4199" />
    </g>}
  </svg>;
}

function moveCarousel(from: number, to: number, duration: number, update: (value: number) => void, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) {
    update(to);
    return Promise.resolve();
  }
  return new Promise<void>(resolve => {
    const start = performance.now();
    let frame = 0;
    const finish = () => {
      cancelAnimationFrame(frame);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const tick = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / duration));
      update(from + (to - from) * (1 - (1 - progress) ** 3));
      if (progress === 1) finish();
      else frame = requestAnimationFrame(tick);
    };
    signal.addEventListener('abort', finish, { once: true });
    frame = requestAnimationFrame(tick);
  });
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

interface CommonProps {
  owner: string;
  language: string;
  trigger: HTMLElement | null;
  onClose: () => void;
  onShare: (station: DiscoveryStation) => Promise<void>;
}

type FrequencyProps = CommonProps & (
  | { kind: 'group'; genres: string[]; onDetails: () => void }
  | { kind: 'direct'; partnerName: string; partner?: ChatContact | null }
);

export default function ChatFrequency(props: FrequencyProps) {
  const { language, trigger, onClose } = props;
  const copy = getChatWorkflowCopy(language);
  const isMobile = useIsMobile();
  const [choosing, setChoosing] = useState(props.kind === 'direct');
  const [choices, setChoices] = useState<string[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const posting = useRef(false);

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [choosing]);

  return (
    <Dialog open onOpenChange={open => { if (!open && !posting.current) onClose(); }}>
      <DialogContent className={choosing ? 'chat-frequency-choices' : 'group-frequency-dialog'}
        dir={/^(ar|he)(-|$)/.test(language) ? 'rtl' : 'ltr'} dismiss={false}
        onOpenAutoFocus={event => {
          if (!heading.current) return;
          event.preventDefault();
          heading.current.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          if (!trigger?.isConnected) return;
          event.preventDefault();
          trigger.focus({ preventScroll: true });
        }}>
        {props.kind === 'direct' && choosing ? (
          <>
            <div className="chat-frequency-choices-backdrop" aria-hidden="true">
              <img src={asset + 'discovery-world-higgsfield.webp'} width="780" height="518" alt="" draggable={false} />
            </div>
            <header className="chat-frequency-choices-brand">
              <GroupFrequencyMark />
              <img src={asset + 'mega-wordmark-figma.svg'} width="106" height="23" alt="MegaRadio" />
              <DialogClose aria-label={copy.close} className="group-frequency-touch ms-auto">
                <img width="28" height="28" src={asset + 'discovery-close.svg'} alt="" />
              </DialogClose>
            </header>
            <div className="chat-frequency-choices-content">
              <div className="chat-frequency-choices-intro">
                {props.partnerName && <div className="chat-frequency-choices-partner">
                  <PublicProfileAvatar profile={props.partner ?? {}} name={props.partnerName} size={32} className="size-8" />
                  <span className="truncate">{copy.chat_discovery_with.replace('{{name}}', props.partnerName)}</span>
                </div>}
                <DialogTitle ref={heading} tabIndex={-1}>{copy.chat_discovery_choose}</DialogTitle>
                <DialogDescription>{copy.chat_discovery_world_hint}</DialogDescription>
              </div>
              <ChatGroupMusicStyles language={language} genres={choices} onChange={setChoices} saving={false} privateChat compact={isMobile} />
            </div>
            <footer className="chat-frequency-choices-footer">
              <div>
                <button type="button" className="group-frequency-share" disabled={!choices.length} onClick={() => setChoosing(false)}>
                  {copy.chat_discovery_start}<ArrowRight size={20} aria-hidden="true" className="rtl:rotate-180" />
                </button>
                <p>{copy.chat_discovery_next_hint}</p>
              </div>
            </footer>
          </>
        ) : (
          <FrequencyExperience {...props} heading={heading} posting={posting}
            genres={props.kind === 'group' ? props.genres : choices}
            onChangeStyles={props.kind === 'group' ? props.onDetails : () => setChoosing(true)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function FrequencyExperience({ kind, genres, owner, language, onClose, onChangeStyles, onShare, heading, posting }: CommonProps & {
  kind: FrequencyProps['kind'];
  genres: string[];
  onChangeStyles: () => void;
  heading: RefObject<HTMLHeadingElement | null>;
  posting: RefObject<boolean>;
}) {
  const copy = getChatWorkflowCopy(language);
  const direct = kind === 'direct';
  const dialLabel = direct ? copy.chat_discovery_dial : copy.group_discovery_dial;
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
  const [releasedPull, setReleasedPull] = useState<number>();
  const [position, setPosition] = useState(0);
  const wheel = useRef(0);
  const settle = (next: number) => {
    wheel.current = next;
    setPosition(next);
  };
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [problem, setProblem] = useState<'preview' | 'share'>();
  const request = useRef<AbortController | undefined>(undefined);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drag = useRef<{ id: number; x: number; delta: number } | undefined>(undefined);
  const ignoreClick = useRef(false);
  const started = useRef<string | undefined>(undefined);
  const pendingAudition = useRef<{ direction: Direction; motion: DiscoveryMotion } | undefined>(undefined);
  const playing = ready && player.currentStation?._id === station?._id && player.isPlaying && !player.isLoading && !player.hasError;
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
      pendingAudition.current = undefined;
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

  const audition = async (direction: Direction, motion: DiscoveryMotion = {}) => {
    const { repeat = false, pullDistance = 0 } = motion;
    if (document.hidden || request.current || posting.current) return;
    if (catalog.isPending && !deck.length || !player.isHydrated) {
      pendingAudition.current = { direction, motion };
      return;
    }
    if (!deck.length || !player.audioElement) return;
    pendingAudition.current = undefined;
    const origin = wheel.current;
    const drawn = !revealed || pullDistance >= releaseThreshold;
    const steps = drawn ? 2 + Math.floor(2 * Math.min(1, pullDistance / 135)) : 1;
    const firstTarget = Math.round(origin) + steps * direction;
    const visited = recentlyDiscovered(owner);
    const ordered = deck.map((_, offset) => {
      const target = firstTarget + direction * offset;
      return { station: deck[carouselIndex(target, deck.length)], target };
    }).filter(item => discoveryStationIsEligible(item.station._id));
    const alternatives = ordered.filter(item => item.station._id !== station?._id);
    const available = alternatives.length ? alternatives : ordered;
    const fresh = available.filter(item => !visited.includes(item.station._id));
    const pool = drawn && fresh.length ? fresh : available;
    const candidates = repeat && station ? [{ station, target: origin }] : pool.slice(0, 2);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    clearTimeout(delay.current);
    setProblem(undefined);
    setOffer(false);
    setReady(false);
    setRevealed(true);
    if (!repeat) setStation(undefined);
    if (playing) player.pause();
    const budget = AbortSignal.any([controller.signal, AbortSignal.timeout(8500)]);
    const target = candidates[0]?.target ?? origin;
    // The first glide starts with the release. Decoder checks run while the cards move.
    const duration = Math.min(1120, (drawn ? 680 : 300) + Math.abs(target - origin) * 70);
    const rolling = moveCarousel(origin, target, duration, settle, budget);
    try {
      const probes = new AbortController();
      const probeSignal = AbortSignal.any([budget, probes.signal]);
      const [primary, backup] = candidates.map(async item => {
        const verified = await verifyDiscoveryStation(item.station, probeSignal);
        return verified ? { station: verified, target: item.target } : null;
      });
      const chooseStation = async () => {
        try {
          const selected = await primary ?? await backup;
          if (!selected) throw new Error('Station unavailable');
          return selected;
        } finally { probes.abort(); }
      };
      const [selection] = await Promise.all([chooseStation(), rolling]);
      if (budget.aborted) throw new Error('Broadcast unavailable');
      if (selection.target !== target) {
        await moveCarousel(wheel.current, selection.target, 360, settle, budget);
      }
      if (budget.aborted) throw new Error('Broadcast unavailable');
      const candidate = selection.station;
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
        await rolling;
        if (controller.signal.aborted) return;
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
    if (!catalog.isFetching && !deck.length) pendingAudition.current = undefined;
    const pending = pendingAudition.current;
    if (pending && deck.length && player.isHydrated) void audition(pending.direction, pending.motion);
  }, [catalog.isFetching, deck.length, player.isHydrated]);

  const share = async () => {
    if (!station || !playing || !offer || posting.current) return;
    posting.current = true;
    setSharing(true);
    setProblem(undefined);
    try {
      await onShare(station);
      onClose();
    } catch {
      setProblem('share');
      setSharing(false);
    } finally { posting.current = false; }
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
    setReleasedPull(undefined);
    drag.current = { id: event.pointerId, x: event.clientX, delta: 0 };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const delta = event.clientX - drag.current.x;
    drag.current.delta = delta;
    setPull(maxPull * Math.tanh(delta / 96));
  };
  const end = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    if (drag.current?.id !== event.pointerId) return;
    const delta = drag.current.delta;
    drag.current = undefined;
    setPull(0);
    // Pointer capture can still deliver a click after a short, uncommitted pull.
    ignoreClick.current = Math.abs(delta) >= 6;
    if (cancelled || Math.abs(delta) < releaseThreshold) return;
    setReleasedPull(maxPull * Math.tanh(delta / 96));
    void audition(delta < 0 ? 1 : -1, { pullDistance: Math.abs(delta) });
  };
  const pullHandlers = {
    onPointerDown: begin,
    onPointerMove: move,
    onPointerUp: end,
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => end(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => end(event, true),
  };
  const pullClick = (event: React.MouseEvent<HTMLButtonElement>, action: () => void) => {
    const suppressed = ignoreClick.current && event.detail !== 0;
    ignoreClick.current = false;
    if (!suppressed) action();
  };
  const steerWithKeyboard = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    void audition(event.key === 'ArrowLeft' ? -1 : 1);
  };
  const togglePreview = () => {
    if (!station || busy || sharing) return;
    if (playing) player.pause();
    else if (ready && player.currentStation?._id === station._id) player.resume();
    else void audition(1, { repeat: true });
  };

  return <>
      <header className="group-frequency-heading">
        <GroupFrequencyMark />
        <div className="min-w-0 flex-1">
          <DialogTitle ref={heading} tabIndex={-1}>{copy.group_discovery_title}</DialogTitle>
          <DialogDescription>{genres.map(genre => groupGenreLabel(copy, genre)).join(' · ') || copy.group_music_title}</DialogDescription>
          {direct && <button type="button" className="group-frequency-edit" disabled={busy || sharing} onClick={onChangeStyles}>
            {copy.chat_discovery_edit}
          </button>}
        </div>
        <DialogClose aria-label={copy.close} className="group-frequency-touch" disabled={sharing}>
          <img width="28" height="28" src={asset + 'discovery-close.svg'} alt="" />
        </DialogClose>
      </header>
      {!genres.length || !catalog.isPending && !deck.length ? <div className="group-frequency-empty">
        <p>{!genres.length ? copy.group_discovery_no_genres : catalog.isError ? copy.group_discovery_load_failed : copy.group_discovery_empty}</p>
        {!genres.length ? <button className="group-frequency-link" onClick={onChangeStyles}>{copy.group_details}</button>
          : <button className="group-frequency-link" onClick={() => void catalog.refetch()}>{copy.retry}</button>}
      </div> : <>
        <button type="button" className="group-frequency-dial" aria-label={dialLabel} title={copy.group_discovery_hint}
          disabled={busy || sharing} {...pullHandlers} onKeyDown={steerWithKeyboard}
          onClick={event => pullClick(event, () => void audition(1, { pullDistance: maxPull }))}>
          <FrequencyLine pull={pull} release={releasedPull} />
          <span className="group-frequency-dial-label">{Math.abs(drag.current?.delta ?? 0) >= releaseThreshold ? copy.group_discovery_release : revealed && station ? copy.group_discovery_found : copy.group_discovery_dial_label}</span>
        </button>
        <div className="group-frequency-visual" data-pulling={pull !== 0 || undefined}
          style={{ '--pull-load': Math.abs(pull) / maxPull, '--pull-tilt': (pull / maxPull * 7) + 'deg' } as CSSProperties}>
          {!revealed ? <button type="button" className="group-frequency-sphere" aria-label={dialLabel}
            {...pullHandlers} onClick={event => pullClick(event, () => void audition(1))}>
            <img className="group-frequency-resonance" src={asset + 'discovery-resonance.webp'} alt="" />
            <img className="group-frequency-glass" src={asset + 'discovery-glass-orb.webp'} alt="" />
            <GroupFrequencyMark />
            <img width="132" height="28" src={asset + 'mega-wordmark-figma.svg'} alt="" />
          </button> : <button type="button" className="group-frequency-reel" aria-label={station
            ? station.name + ' · ' + (playing ? copy.chat_radio_pause : copy.chat_radio_listen) : dialLabel}
            disabled={busy || sharing} {...pullHandlers}
            onKeyDown={steerWithKeyboard}
            onClick={event => pullClick(event, togglePreview)}>
            <ChatFrequencyCarousel deck={deck} position={position} />
          </button>}
          {revealed && station && !busy && <FrequencyCountryBadge key={station._id} station={station} language={language} />}
        </div>
        {revealed ? <>
          <div className="group-frequency-station"><strong dir="auto">{station?.name}</strong>{station?.country && <span>{station.country}</span>}</div>
          <div className="group-frequency-controls">
            <button type="button" className="group-frequency-touch" disabled={busy || sharing} aria-label={copy.group_discovery_previous} onClick={() => void audition(-1)}>
              <img src={asset + 'discovery-previous.svg'} width="22" height="22" alt="" />
            </button>
            <div className="group-frequency-play-field">
              <FrequencyLine wave playing={playing} />
              <button type="button" className="group-frequency-play" disabled={busy || sharing || !station}
                aria-label={playing ? copy.chat_radio_pause : copy.chat_radio_listen} onClick={togglePreview}>
                {busy ? <LoaderCircle aria-hidden="true" className="animate-spin" size={20} /> : playing
                  ? <Pause size={21} fill="currentColor" aria-hidden="true" />
                  : <Play size={25} fill="currentColor" aria-hidden="true" />}
              </button>
            </div>
            <button type="button" className="group-frequency-touch" disabled={busy || sharing} aria-label={copy.group_discovery_next} onClick={() => void audition(1)}>
              <img src={asset + 'discovery-next.svg'} width="22" height="22" alt="" />
            </button>
          </div>
        </> : <p className="group-frequency-instruction">{copy.group_discovery_orb_hint}</p>}
        <div className="group-frequency-decision" aria-live="polite">
          {(catalog.isPending || busy) && <p role="status"><LoaderCircle aria-hidden="true" className="animate-spin" size={16} />{busy ? copy.group_discovery_preview_loading : direct ? copy.chat_discovery_loading : copy.group_discovery_loading}</p>}
          {problem === 'preview' && <><p role="alert">{copy.group_discovery_preview_failed}</p>
            <button className="group-frequency-link" onClick={() => void audition(1)}>{copy.group_discovery_rediscover}</button></>}
          {station && ready && offer && <><button type="button" className="group-frequency-share" disabled={sharing || !playing} onClick={() => void share()}>
            {sharing ? copy.loading : copy.group_discovery_share}
          </button><button type="button" className="group-frequency-again" disabled={sharing} onClick={rediscover}>{copy.group_discovery_rediscover}</button></>}
          {ready && !offer && playing && <p>{copy.group_discovery_private}</p>}
          {problem === 'share' && <p role="alert">{copy.group_discovery_failed}</p>}
        </div>
      </>}
  </>;
}
