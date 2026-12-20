import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import type { StationControlLabels } from '@/utils/station-control-labels';
import type { Cover } from './broadcastCover';
import copy from './copy.json';
import itunes from './itunes.svg';
import spotify from './spotify.svg';
import './artwork.css';

const Visualizer = lazy(() => import('./StationVisualizer'));

export type VisualProps = {
  userId?: string;
  premium: boolean;
  premiumUrl: string;
  playing: boolean;
  buffering: boolean;
  audio: HTMLAudioElement | null;
  labels: StationControlLabels;
  onPlay: () => void;
};

type Props = VisualProps & {
  language: string;
  country?: string;
  track?: string;
  spotifyTrackId?: string;
  onStep: (forward: boolean) => void;
};

function splitTrack(track: string) {
  const [artist, ...rest] = track.trim().split(/\s+[-–—]\s+/);
  return rest.length ? { artist, title: rest.join(' - ') } : { artist: '', title: artist };
}

// Remount only for a new broadcast, never for a metadata heartbeat.
function Album({ track, country, spotifyTrackId, visible }: Pick<Props, 'country' | 'spotifyTrackId'> & {
  track: string; visible: boolean;
}) {
  const [cover, setCover] = useState<Cover | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [phase, setPhase] = useState<'waiting' | 'shown' | 'done'>('waiting');
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const { broadcastCover } = await import('./broadcastCover');
        if (!current) return;
        const region = navigator.language.match(/-([a-z]{2})$/i)?.[1] || country || 'US';
        const match = await broadcastCover({ ...splitTrack(track), spotifyTrackId }, region);
        if (current) setCover(match);
      } catch { /* Logo remains the fallback when the catalog is unavailable. */ }
    }, 450);
    return () => { clearTimeout(timer); current = false; };
  }, [country, track, spotifyTrackId]);

  const ready = loaded && (visible || phase === 'shown');
  useEffect(() => {
    if (!ready || phase === 'done') return;
    const timer = phase === 'waiting'
      ? setTimeout(() => setPhase('shown'), 3000)
      : setTimeout(() => setPhase('done'), 5000);
    return () => clearTimeout(timer);
  }, [ready, phase]);

  if (!cover) return null;
  const showing = phase === 'shown' && visible;
  const apple = cover.source === 'apple';
  return <>
    <span className="station-album" data-show={showing || undefined}>
      <img src={cover.image} loading="eager" alt=""
        referrerPolicy="no-referrer" draggable={false} onLoad={() => setLoaded(true)}
        onError={() => setCover(cover.fallback ? { ...cover, image: cover.fallback, fallback: undefined } : null)} />
    </span>
    {showing && <a className="station-album-link" href={cover.link} target="_blank" rel="noopener noreferrer">
      <img src={apple ? itunes : spotify} alt={apple ? 'iTunes Store' : 'Spotify'} width={apple ? 80 : 18} />
    </a>}
  </>;
}

export default function StationArtwork({ language, track, country, spotifyTrackId, onStep, ...props }: Props) {
  const [open, setOpen] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [visible, setVisible] = useState(() => typeof document !== 'undefined' && !document.hidden);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const start = useRef<number | null>(null);
  const swiped = useRef(false);
  const { toast } = useToast();
  const messages = copy[language as keyof typeof copy] ?? copy.en;

  useEffect(() => {
    let onscreen = true;
    const check = () => setVisible(onscreen && !document.hidden);
    const observer = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver(([entry]) => {
      onscreen = entry.isIntersecting;
      check();
    }) : null;
    if (anchor.current) observer?.observe(anchor.current);
    document.addEventListener('visibilitychange', check);
    return () => { observer?.disconnect(); document.removeEventListener('visibilitychange', check); };
  }, []);

  function close(failed = false) {
    setOpen(false);
    setRendering(false);
    if (failed) toast({ description: messages.player_fluid_unavailable });
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  return <div ref={anchor} className="station-art">
    {track && props.playing && <Album key={track} track={track} country={country} spotifyTrackId={spotifyTrackId} visible={visible && !rendering} />}
    <button ref={trigger} aria-hidden={open || undefined} type="button" className="station-art-trigger" disabled={open}
      aria-label={messages.player_show_visualizer} title={messages.player_show_visualizer}
      onPointerDown={event => {
        if (!event.isPrimary) return;
        start.current = event.clientX;
        swiped.current = false;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }}
      onPointerCancel={() => { start.current = null; }}
      onPointerUp={event => {
        if (!event.isPrimary || start.current === null) return;
        const dx = event.clientX - start.current;
        start.current = null;
        if (Math.abs(dx) >= 42) { swiped.current = true; onStep(dx < 0); }
      }}
      onClick={event => { if (!swiped.current || !event.detail) setOpen(true); }} />
    {open && <Suspense fallback={<span className="station-visual-loader" role="status" aria-label={messages.player_show_visualizer} />}>
      <Visualizer {...props} key={props.userId || 'guest'} messages={messages} visible={visible}
        onReady={() => setRendering(true)} onClose={close} anchor={anchor} />
    </Suspense>}
  </div>;
}
