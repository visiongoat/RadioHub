import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { Eye, Maximize2, Minimize2, Trophy } from 'lucide-react'
import type { Room, Table, Watch } from './connection'
import { TableChat } from './TableChat'
import { voiceIndicators } from './voiceMeter'
import { TableVoice } from './TableVoice'
import { GameTable } from './GameTable'
import { WatchTable } from './WatchTable'

import { phone, enterLandscape, exitedFullscreen, prepareLandscape, releaseLandscape } from './landscape'
type Panel = 'chat' | 'score'

// iPhone browsers may leave fullscreen and orientation to the user. Keep the
// table in landscape in the visual viewport even without either platform API.
export function TableStage({ room, view, league }: { room: Room; view: Table | Watch; league: ReactNode }) {
  const spectator = 'self' in view
  const okey = spectator ? view.mode !== 'frekans' : !view.waiting && 'mode' in view.state
  const [mobile, setMobile] = useState(() => window.matchMedia(phone).matches)
  const [override, setOverride] = useState<boolean>()
  const full = okey && (override ?? mobile)
  const [panel, show] = useState<Panel>()
  const [expanded, setExpanded] = useState(false)
  const [indicators] = useState(voiceIndicators)
  const [mutedSeats, setMutedSeats] = useState<ReadonlySet<string>>(() => new Set())
  function toggleSeat(id: string) {
    setMutedSeats((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  const close = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const frame = useRef<HTMLDivElement>(null)
  const chatButton = useRef<HTMLButtonElement>(null)
  const swipe = useRef<{ x: number; y: number; rotated: boolean; close: boolean } | undefined>(undefined)
  function beginSwipe(e: TouchEvent<HTMLDivElement>) {
    swipe.current = undefined
    if (!full || e.touches.length !== 1) return
    const target = e.target as Element
    const handle = !!target.closest('.mg-sheet-handle')
    if (
      !handle &&
      (panel ||
        !target.closest('.mg-table') ||
        target.closest('button:enabled,a,input,select,textarea,.mg-rack,.mg-melds,.mg-result,[role=dialog]'))
    )
      return
    const touch = e.touches[0]
    swipe.current = {
      x: touch.clientX,
      y: touch.clientY,
      rotated: e.currentTarget.hasAttribute('data-rotated'),
      close: handle,
    }
  }
  function finishSwipe(e: TouchEvent<HTMLDivElement>) {
    const start = swipe.current
    swipe.current = undefined
    if (!start || !full || e.touches.length || !e.changedTouches.length) return
    const dx = e.changedTouches[0].clientX - start.x,
      dy = e.changedTouches[0].clientY - start.y
    const down = start.rotated ? -dx : dy
    if (down < 36 || down < 1.5 * Math.abs(start.rotated ? dy : dx)) return
    if (!start.close) opener.current = chatButton.current
    show(start.close ? undefined : 'chat')
  }
  // Joining from a scrolled lobby must not leave the controls under the site header.
  useLayoutEffect(() => {
    if (window.scrollY) window.scrollTo({ top: 0, behavior: 'instant' })
  }, [view.id])
  useEffect(() => {
    const media = window.matchMedia(phone)
    function update() {
      setMobile(media.matches)
    }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useLayoutEffect(() => {
    if (!full) {
      show(undefined)
      return
    }
    const root = document.documentElement
    const viewport = window.visualViewport
    const element = frame.current
    const restore = [root.style.overflow, document.body.style.overflow]
    root.style.overflow = document.body.style.overflow = 'hidden'
    function fit() {
      const box = frame.current
      if (!box || (viewport && Math.abs(viewport.scale - 1) > 0.02)) return
      const height = viewport?.height ?? window.innerHeight
      const width = viewport?.width ?? window.innerWidth
      box.style.setProperty('--screen-h', height + 'px')
      box.style.setProperty('--screen-w', width + 'px')
      box.style.top = (viewport?.offsetTop ?? 0) + 'px'
      box.style.left = (viewport?.offsetLeft ?? 0) + 'px'
      box.toggleAttribute('data-rotated', width < height)
      // Radix portals are mounted on body, outside the rotated surface.
      root.style.setProperty('--mg-vw', Math.max(height, width) + 'px')
      root.style.setProperty('--mg-vh', Math.min(height, width) + 'px')
      root.style.setProperty('--mg-cx', (viewport?.offsetLeft ?? 0) + width / 2 + 'px')
      root.style.setProperty('--mg-cy', (viewport?.offsetTop ?? 0) + height / 2 + 'px')
    }
    function onScreen() {
      if (exitedFullscreen() && !window.matchMedia(phone).matches) setOverride(false)
    }
    enterLandscape()
    fit()
    window.addEventListener('resize', fit)
    viewport?.addEventListener('resize', fit)
    viewport?.addEventListener('scroll', fit)
    document.addEventListener('fullscreenchange', onScreen)
    return () => {
      window.removeEventListener('resize', fit)
      viewport?.removeEventListener('resize', fit)
      viewport?.removeEventListener('scroll', fit)
      document.removeEventListener('fullscreenchange', onScreen)
      root.style.overflow = restore[0]
      document.body.style.overflow = restore[1]
      releaseLandscape()
      for (const prop of ['--mg-vw', '--mg-vh', '--mg-cx', '--mg-cy']) root.style.removeProperty(prop)
      element?.removeAttribute('data-rotated')
      element?.removeAttribute('style')
    }
  }, [full])
  useEffect(() => {
    if (!full && !expanded) return
    const key = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        document.querySelector('[role=dialog][data-state=open]')
      )
        return
      if (panel) show(undefined)
      else if (full) setOverride(false)
      else setExpanded(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [full, expanded, panel])
  useEffect(() => {
    if (panel) close.current?.focus({ preventScroll: true })
    else opener.current?.focus({ preventScroll: true })
  }, [panel])
  const controls = (
    <>
      {!spectator && view.voiceLocked ? (
        <span className="mg-voice-locked" title="Bu masada sesin oylamayla kapatıldı.">
          Ses kapalı
        </span>
      ) : (
        <TableVoice indicators={indicators} room={room} view={view} mutedSeats={mutedSeats} />
      )}
      {full && (
        <>
          <button
            ref={chatButton}
            aria-label="Masa sohbeti"
            aria-description={!spectator && view.public ? (view.viewers ?? 0) + ' izleyici' : undefined}
            className="mg-open-chat"
            aria-expanded={panel === 'chat'}
            onClick={(e) => {
              opener.current = e.currentTarget
              show('chat')
            }}
          >
            <img className="mg-symbol" src="/icons/station-chat/station-chat-heading.svg" alt="" />
            {!spectator && view.public && (
              <span className="mg-view-count" aria-label={(view.viewers ?? 0) + ' izleyici'}>
                <Eye />
                {view.viewers ?? 0}
              </span>
            )}
          </button>
          <button
            aria-label="Puanlar ve lig"
            className="mg-score-button"
            onClick={(e) => {
              opener.current = e.currentTarget
              show('score')
            }}
          >
            <Trophy />
          </button>
        </>
      )}
      <button
        className="mg-resize"
        aria-label={full || expanded ? 'Küçült' : 'Büyüt'}
        onClick={() => {
          if (!okey) return setExpanded(!expanded)
          if (!full) prepareLandscape(true)
          setOverride(!full)
        }}
      >
        {full || expanded ? <Minimize2 /> : <Maximize2 />}
      </button>
    </>
  )
  return (
    <div
      className={'mg-session' + (full ? ' mg-stage' : '')}
      ref={frame}
      onTouchStartCapture={beginSwipe}
      onTouchEndCapture={finishSwipe}
      onTouchCancelCapture={() => {
        swipe.current = undefined
      }}
    >
      {spectator ? (
        <WatchTable room={room} watch={view} controls={controls} expanded={expanded} />
      ) : (
        <GameTable
          indicators={indicators}
          mutedSeats={mutedSeats}
          toggleSeat={toggleSeat}
          immersive={full}
          room={room}
          table={view}
          controls={controls}
          expanded={!okey && expanded}
        />
      )}
      {full && panel && (
        <button className="mg-curtain" aria-label="Masaya dön" onClick={() => show(undefined)} />
      )}
      <div className="mg-columns mg-social" data-panel={panel} hidden={full && !panel}>
        {full && panel === 'chat' && <div className="mg-sheet-handle" aria-hidden="true" />}
        {full && (
          <button
            className="mg-drawer-close"
            ref={close}
            aria-label="Paneli kapat"
            onClick={() => show(undefined)}
          >
            <img width="22" src="/icons/home-search/close-circle.svg" alt="" />
          </button>
        )}
        <TableChat room={room} view={view} />
        {league}
      </div>
    </div>
  )
}
