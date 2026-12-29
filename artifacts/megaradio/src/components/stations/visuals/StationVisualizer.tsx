import { OfferLink } from '@/components/OfferLink';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Layers, Maximize, Mic, MicOff, Minimize, Pause, Play } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import type copy from './copy.json';
import tickUrl from './tuner-tick.wav';
import type { VisualProps } from './StationArtwork';
import { playerStageDocument } from './engine/PlayerFluidDocument';
import { openInkHistory, type InkHistory } from './playerInkHistory';
import { colorFlowKey, fullInkKey } from './colorFlowUsage';
import { useVisualMeter } from './useVisualMeter';
import { useVisualAudio, type Send } from './useVisualAudio';

// The original renderer calls the colourful Pavel simulation "ink".
type Mode = 'ferrofluid' | 'ink';
type Props = VisualProps & {
  messages: typeof copy.en;
  visible: boolean;
  onClose: (failed?: boolean) => void;
  onReady: () => void;
  anchor: RefObject<HTMLDivElement | null>;
};

export default function StationVisualizer({
  messages: m, labels, playing, buffering, audio, onPlay, onClose, onReady, anchor, visible, userId, premium, premiumUrl,
}: Props) {
  const panel = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const expand = useRef<HTMLButtonElement>(null);
  const [ready, setReady] = useState(false);
  const [history, setHistory] = useState<InkHistory>();
  const [mode, setMode] = useState<Mode>('ferrofluid');
  const [stage, setStage] = useState<'inline' | 'full' | 'closing'>('inline');
  const [limit, setLimit] = useState<Mode>();
  const [signal, setSignal] = useState<'stream' | 'microphone'>();
  const [reduced, setReduced] = useState(false);
  const [foreground, setForeground] = useState(!document.hidden);
  const { toast } = useToast();
  const color = mode === 'ink';
  const full = stage !== 'inline';
  const active = ready && foreground && (full || visible) && !limit && !buffering;
  const audible = playing ? signal === 'stream' : signal === 'microphone';
  const colors = useVisualMeter(colorFlowKey(userId, false), premium, active && color && (full || audible));
  const ink = useVisualMeter(fullInkKey(userId, false), premium, active && full && !color);
  const access = color ? colors : full ? ink : 'free';
  const suspended = !foreground || (!full && !visible) || !!limit || access !== 'free';
  const send = useCallback<Send>(message => {
    frame.current?.contentWindow?.postMessage({ megaFluid: message }, '*');
  }, []);
  const enabled = ready && !suspended && !buffering && !(color && reduced);
  const mic = useVisualAudio(audio, enabled && playing, enabled && !playing, send);

  useEffect(() => {
    let current = true;
    void openInkHistory(userId, false).then(data => { if (current) setHistory(data); });
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const sync = () => { setReduced(!!media?.matches); setForeground(!document.hidden); };
    sync();
    media?.addEventListener?.('change', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      current = false;
      media?.removeEventListener?.('change', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [userId]);

  function showLimit(which: Mode) {
    setStage('inline');
    setMode('ferrofluid');
    setLimit(which);
  }
  useEffect(() => {
    if (access === 'locked') showLimit(mode);
  }, [access, mode]);

  // Keep the SAME sandboxed GPU document alive while the browser promotes
  // its containing dialog into the top layer. Escape always returns to the logo.
  const native = useRef(false);
  function toggleStage() {
    if (full) { setStage('closing'); return; }
    if (!color && ink !== 'free') { if (ink === 'locked') showLimit(mode); return; }
    if (!document.fullscreenElement && document.fullscreenEnabled && window.self === window.top) {
      native.current = true;
      void document.documentElement.requestFullscreen().catch(() => { native.current = false; });
    }
    setStage('full');
  }
  useLayoutEffect(() => {
    const node = panel.current!;
    if (!full) {
      node.open = true;
      return;
    }
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = 'hidden';
    node.open = false;
    if (node.showModal) node.showModal();
    else node.open = true;
    expand.current?.focus({ preventScroll: true });
    const change = () => {
      if (native.current && !document.fullscreenElement) setStage('inline');
    };
    document.addEventListener('fullscreenchange', change);
    return () => {
      document.removeEventListener('fullscreenchange', change);
      root.style.overflow = before;
      node.close?.();
      if (native.current && document.fullscreenElement === root) void document.exitFullscreen().catch(() => {});
      native.current = false;
    };
  }, [full]);

  useEffect(() => {
    if (stage !== 'closing') return;
    const timer = setTimeout(() => setStage('inline'), 850);
    return () => clearTimeout(timer);
  }, [stage]);

  const syncAppearance = useCallback(() => {
    const box = anchor.current?.getBoundingClientRect();
    if (!box || !box.width) return;
    send({ type: 'appearance', reduced, mode, suspended, paused: !playing, inkMemory: history?.snapshot,
      stage: {
        expanded: stage === 'full', closing: stage === 'closing', size: box.width,
        left: full ? box.left : 0, top: full ? box.top : 0,
      },
    });
  }, [anchor, send, mode, stage, full, reduced, suspended, playing, history]);

  useLayoutEffect(() => {
    if (!ready) return;
    syncAppearance();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncAppearance) : null;
    if (anchor.current) observer?.observe(anchor.current);
    window.addEventListener('resize', syncAppearance);
    return () => {
      window.removeEventListener('resize', syncAppearance);
      observer?.disconnect();
    };
  }, [syncAppearance, ready, anchor]);

  useLayoutEffect(() => {
    function receive(event: MessageEvent) {
      if (!frame.current || event.source !== frame.current.contentWindow) return;
      const type = event.data?.type;
      switch (type) {
        case 'mega-fluid-ready': onReady(); break;
        case 'mega-fluid-lamp':
          if (stage === 'full' && !color && playing && !buffering && !suspended && audio && !audio.muted && audio.volume > 0) {
            const tick = new Audio(tickUrl);
            tick.volume = Math.min(.12, audio.volume);
            void tick.play().catch(() => {});
          }
          break;
        case 'mega-fluid-failed': onClose(true); break;
        case 'mega-fluid-ink-unavailable':
          setMode('ferrofluid');
          toast({ description: m.player_fluid_unavailable });
          break;
        case 'mega-fluid-collapsed': setStage('inline'); break;
        case 'mega-fluid-exit': if (full) setStage('closing'); break;
        case 'mega-fluid-color-active': setSignal('stream'); break;
        case 'mega-fluid-microphone-active': setSignal('microphone'); break;
        case 'mega-fluid-color-idle': setSignal(undefined); break;
        default:
          if (typeof type === 'string' && type.startsWith('mega-ink:')) history?.remember(type.slice(9));
      }
    }
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [full, stage, color, playing, buffering, suspended, audio, history, m, onClose, onReady, toast]);

  useEffect(() => {
    if (suspended || reduced || !ready) return;
    let last = 0;
    function move(event: PointerEvent) {
      if (event.pointerType !== 'mouse' || event.buttons || event.timeStamp - last < 32) return;
      last = event.timeStamp;
      const box = frame.current?.getBoundingClientRect();
      if (!box?.width) return;
      const x = 2 * (event.clientX - box.left) / box.width - 1;
      const y = 1 - 2 * (event.clientY - box.top) / box.height;
      if (Math.abs(x) > 1 || Math.abs(y) > 1) return;
      send({ type: 'tilt', x: x * .96, y: !playing && !color ? y * .96 : -.79 + y * .5 });
    }
    function tilt({ gamma, beta }: DeviceOrientationEvent) {
      if (gamma === null || beta === null) return;
      const b = beta * Math.PI / 180;
      send({ type: 'tilt', x: Math.sin(gamma * Math.PI / 180) * Math.cos(b), y: -Math.sin(b) });
    }
    window.addEventListener('deviceorientation', tilt);
    window.addEventListener('pointermove', move, { passive: true });
    return () => {
      window.removeEventListener('deviceorientation', tilt);
      window.removeEventListener('pointermove', move);
    };
  }, [playing, color, reduced, suspended, ready, send]);

  useEffect(() => {
    if (mic.error && !full) toast({ description: m[mic.error] });
  }, [mic.error, full, m, toast]);

  const layerText = color ? m.player_fluid_show_ferrofluid : m.player_fluid_show_ink;
  const screenText = full ? m.player_fluid_collapse : m.player_fluid_expand;
  const micText = mic.listening ? m.player_mic_stop : m.player_mic_start;
  function switchMode() {
    const next = color ? 'ferrofluid' : 'ink';
    if ((color ? full && ink === 'locked' : colors === 'locked')) showLimit(next);
    else setMode(next);
  }
  return <>
    <dialog ref={panel} className="station-visual" aria-label={m.player_show_visualizer}
      data-full={full || undefined} data-color={color || undefined}
      onCancel={event => { event.preventDefault(); setStage('closing'); }}>
      <iframe ref={frame} srcDoc={playerStageDocument} sandbox="allow-scripts" tabIndex={-1}
        title={m.player_show_visualizer} aria-hidden="true" onLoad={() => { syncAppearance(); setReady(true); }} />
      {!full && <button className="station-art-trigger" type="button" aria-label={m.player_show_station_logo}
        title={m.player_show_station_logo} onClick={() => onClose()} />}
      <div className="visual-tools">
        {!playing && !buffering && !(color && reduced) &&
          <button type="button" onClick={mic.toggle} aria-label={micText} title={micText} aria-pressed={mic.listening}>
            {mic.listening ? <MicOff /> : <Mic />}
          </button>}
        <button type="button" onClick={switchMode} disabled={!ready || colors === 'pending' || (full && ink === 'pending')}
          aria-label={layerText} title={!color && !premium ? m.player_fluid_free_hint : layerText}>
          <Layers />
        </button>
        <button type="button" ref={expand} disabled={!ready || (!full && ink === 'pending')}
          onClick={toggleStage} aria-label={screenText} title={screenText}>
          {full ? <Minimize /> : <Maximize />}
        </button>
        {full && <button type="button" onClick={onPlay} disabled={buffering}
          title={playing ? labels.stop : labels.play} aria-label={playing ? labels.stop : labels.play}>
          {playing ? <Pause /> : <Play />}
        </button>}
      </div>
      {mic.error && full && <button type="button" className="visual-message" onClick={mic.toggle}>{m[mic.error]}</button>}
    </dialog>
    <Dialog open={!!limit} onOpenChange={open => { if (!open) setLimit(undefined); }}>
      <DialogContent className="max-w-sm border-[#393939] bg-[#191919] text-white">
        <DialogTitle>{limit === 'ink' ? m.player_fluid_limit_title : m.player_fluid_ink_title}</DialogTitle>
        <DialogDescription className="text-gray-300">{m.player_fluid_limit_reached}</DialogDescription>
        <OfferLink href={premiumUrl} onOpen={() => setLimit(undefined)} className="rounded-full bg-[#ff4199] py-3 text-center font-medium">MegaRadio Premium</OfferLink>
      </DialogContent>
    </Dialog>
  </>;
}
