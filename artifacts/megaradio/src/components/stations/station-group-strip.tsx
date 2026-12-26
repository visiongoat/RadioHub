import { useEffect, useRef, type ReactNode } from 'react';

function updateEdges(track: HTMLDivElement) {
  const offset = Math.abs(track.scrollLeft);
  const remaining = track.scrollWidth - track.clientWidth - offset;
  track.toggleAttribute('data-before', offset > 1);
  track.toggleAttribute('data-after', remaining > 1);
  return remaining;
}

type Props = {
  title: string;
  children: ReactNode;
  onNearEnd: () => void;
};

// Native scrolling handles trackpads, touch and tab focus. Mouse drags capture the
// pointer only after movement, so a plain click still activates the station link.
export function StationGroupStrip({ title, children, onNearEnd }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; left: number } | null>(null);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    updateEdges(track);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => updateEdges(track));
    observer.observe(track);
    if (track.firstElementChild) observer.observe(track.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <nav className="station-strip" aria-labelledby="station-strip-title">
      <div className="container station-strip__inner">
        <h2 id="station-strip-title">{title}</h2>
        <div className="station-strip__track scrollbar-hide" ref={trackRef}
          onScroll={({ currentTarget }) => {
            if (updateEdges(currentTarget) <= currentTarget.clientWidth / 2) onNearEnd();
          }}
          onDragStart={event => event.preventDefault()}
          onPointerDown={event => {
            if (event.pointerType === 'mouse' && event.button === 0) {
              drag.current = { x: event.clientX, left: event.currentTarget.scrollLeft };
            }
          }}
          onPointerMove={event => {
            if (!drag.current || !(event.buttons & 1)) return;
            const track = event.currentTarget;
            const delta = event.clientX - drag.current.x;
            if (!track.hasPointerCapture(event.pointerId)) {
              if (Math.abs(delta) < 5) return;
              track.setPointerCapture(event.pointerId);
            }
            track.scrollLeft = drag.current.left - delta;
          }}
          onPointerUp={() => { drag.current = null; }}
          onPointerCancel={() => { drag.current = null; }}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const link = event.target as HTMLAnchorElement;
            const next = event.currentTarget.matches(':dir(rtl)') ? 'ArrowLeft' : 'ArrowRight';
            const target = event.key === 'Home' ? link.parentElement?.firstElementChild
              : event.key === 'End' ? link.parentElement?.lastElementChild
              : event.key === next ? link.nextElementSibling
              : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? link.previousElementSibling : null;
            if (target instanceof HTMLAnchorElement) {
              event.preventDefault();
              target.focus();
            }
          }}
        >
          <div className="station-strip__items">{children}</div>
        </div>
      </div>
    </nav>
  );
}
