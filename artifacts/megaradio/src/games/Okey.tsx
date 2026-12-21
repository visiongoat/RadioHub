import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ArrowUp, ChevronDown, Layers } from 'lucide-react'
import { isWild, type Game } from '../../../api-server/src/games/okey'
import {
  contiguousGroup,
  dealtOrder,
  discardTarget,
  dragThreshold,
  holdMs,
  moveSpan,
  previewDraw,
  quickDiscard,
  rackTarget,
  reconcile,
  slotAt,
  tapMs,
} from './rackOrder'
import type { Room, Table } from './connection'
import { Tile, tileLabel } from './visuals'
import { Clock } from './Clock'

type Drag = {
  from: number
  id: number
  start: number
  x: number
  y: number
  pointer: number
  timer: number
  moved: boolean
  bundle: number[]
  rect: DOMRect
  to: number
}
type Props = { game: Game; table: Table; room: Room; sound: boolean; fast: boolean }
function play(name: string) {
  const audio = new Audio('/games/' + name + '.wav')
  audio.volume = 0.46
  void audio.play().catch(() => {})
}
export function Okey({ game: g, room, table, sound, fast }: Props) {
  const hand = g.hands[0],
    signature = hand.join(',')
  const [order, arrange] = useState(() => dealtOrder(hand))
  const [selection, select] = useState<number[]>([])
  const [groups, mark] = useState<number[][]>([])
  const [waitForJoker, wait] = useState(false)
  const [showInfo, info] = useState(true)
  const [melds, showMelds] = useState(false)
  const [hover, preview] = useState<{ from: number; bundle: number[]; next: number[] }>()
  const drawTo = useRef(-1)
  const board = useRef<HTMLDivElement>(null)
  const shelf = useRef<HTMLDivElement>(null)
  const pointer = useRef<Drag | null>(null)
  const busy = useRef(false)
  const manualDiscard = useRef<number | null>(null)
  const mine = room.online && g.winner === null && g.turn === 0
  const is101 = g.mode === '101'
  const canThrow = mine && g.drawn && g.pendingSide === undefined
  const canDraw = mine && !g.drawn
  const left = g.discards[3].at(-1)
  const cue = (name: string) => {
    if (sound) play(name)
  }
  const prevMove = useRef(g.moves)
  useEffect(() => {
    const timer = setTimeout(() => info(false), 5000)
    return () => {
      clearTimeout(timer)
      clearTimeout(pointer.current?.timer)
    }
  }, [])
  useEffect(() => {
    if (g.moves !== prevMove.current) {
      cue(g.finish?.pot ? 'bowl' : g.finish?.joker ? 'slam' : 'drop' + (1 + (g.moves % 3)))
      prevMove.current = g.moves
    }
  }, [g.moves])
  // Audience and audio updates also deliver a table snapshot. Only an actual
  // move, a rejection or disconnect should release the pending drag.
  useLayoutEffect(() => {
    busy.current = false
    if (!pointer.current) preview(undefined)
  }, [table.rev])
  useLayoutEffect(() => {
    if (room.online && !room.error) return
    busy.current = false
    manualDiscard.current = null
    drawTo.current = -1
    if (!pointer.current) preview(undefined)
  }, [room.online, room.error])
  useLayoutEffect(() => {
    clearTimeout(pointer.current?.timer)
    pointer.current = null
    preview(undefined)
    const target = drawTo.current
    arrange((prev) => reconcile(prev, hand, target))
    drawTo.current = -1
    select([])
    mark([])
    wait(false)
  }, [signature])
  function send(type: string, data?: Record<string, unknown>) {
    if (busy.current || !mine) return
    busy.current = true
    room.send(type, data)
  }
  function throwTile(tile: number) {
    if (canThrow && hand.includes(tile)) send('discard', { tile, waitForJoker })
  }
  function draw(side: boolean, to = -1) {
    if (!canDraw || busy.current || (side && left == null)) return
    drawTo.current = to
    cue('draw1')
    send('draw', { side })
  }
  function tap(tile: number, keyboard = false) {
    if (
      !keyboard &&
      quickDiscard(fast, tile, g.wild, g.mode, g.drawn, mine, busy.current || !!selection.length)
    )
      return throwTile(tile)
    if (groups.flat().includes(tile)) return
    if (isWild(tile, g.wild)) wait(false)
    select((prev) =>
      prev.includes(tile) ? prev.filter((t) => t !== tile) : is101 ? [...prev, tile] : [tile],
    )
  }
  function begin(e: ReactPointerEvent<HTMLButtonElement>, from: number, id: number) {
    if (pointer.current || busy.current || !e.isPrimary || e.button !== 0 || !shelf.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const d: Drag = {
      from,
      id,
      start: performance.now(),
      x: e.clientX,
      y: e.clientY,
      pointer: e.pointerId,
      timer: 0,
      moved: false,
      bundle: [],
      rect: shelf.current.getBoundingClientRect(),
      to: from,
    }
    pointer.current = d
    if (from >= 0)
      d.timer = window.setTimeout(() => {
        if (pointer.current !== d || d.moved) return
        d.bundle = contiguousGroup(order, from)
        position(0, 0)
        preview({ from, bundle: d.bundle, next: order })
        cue('rack1')
      }, holdMs)
  }
  function position(x: number, y: number) {
    const style = board.current?.style
    style?.setProperty('--drag-x', x + 'px')
    style?.setProperty('--drag-y', y + 'px')
  }
  function move(e: ReactPointerEvent) {
    const d = pointer.current
    if (!d || d.pointer !== e.pointerId) return
    const x = e.clientX - d.x,
      y = e.clientY - d.y
    if (!d.moved && x * x + y * y < dragThreshold ** 2) return
    clearTimeout(d.timer)
    const first = !d.moved
    d.moved = true
    position(x, y)
    const step = d.rect.width / 16,
      row = d.rect.height / 2
    const to =
      d.from >= 0
        ? rackTarget(order, d.from, x, y, step, row, d.bundle.length > 1)
        : slotAt(e.clientX - d.rect.x, e.clientY - d.rect.y, step, row, order)
    if (first || to !== d.to) {
      d.to = to
      preview({
        from: d.from,
        bundle: d.bundle,
        next: d.from < 0 ? previewDraw(order, to) : moveSpan(order, d.from, to, d.bundle),
      })
    }
  }
  function finish(e: ReactPointerEvent, cancel = false) {
    const d = pointer.current
    if (!d || d.pointer !== e.pointerId) return
    if (!cancel) move(e)
    clearTimeout(d.timer)
    pointer.current = null
    if (cancel) return preview(undefined)
    if (d.from < 0) {
      if (!d.moved || d.to >= 0) draw(d.from === -2, d.to)
    } else if (!d.moved) {
      if (performance.now() - d.start < tapMs) tap(d.id)
    } else if (d.to === discardTarget && d.bundle.length < 2 && canThrow) {
      manualDiscard.current = d.id
      throwTile(d.id)
    } else if (d.to >= 0 && d.to !== d.from) {
      arrange(moveSpan(order, d.from, d.to, d.bundle))
      cue(order[d.to] === -1 ? 'rack2' : 'clack1')
    }
    if (!busy.current || !d.moved) preview(undefined)
  }
  const events = {
    onPointerMove: move,
    onPointerUp: (e: ReactPointerEvent) => finish(e),
    onPointerCancel: (e: ReactPointerEvent) => finish(e, true),
    onLostPointerCapture: (e: ReactPointerEvent) => finish(e, true),
  }
  const helper = waitForJoker
    ? 'Normal bitişi bu tur ertele'
    : !mine
      ? table.people[g.turn].name + ' oynuyor'
      : !g.drawn
        ? 'Ortadan ya da soldan taş çek'
        : g.pendingSide !== undefined
          ? 'Yandan aldığın taşı kullan veya geri bırak'
          : g.moves === 0
            ? 'İlk taşı sen at'
            : fast && !is101
              ? 'Atacağın taşa dokun'
              : 'Atacağın taşı sürükle'
  const discard = (seat: number) => {
    const tile = g.discards[seat].at(-1)
    const isLeft = seat === 3
    return (
      <button
        key={seat}
        className={'mg-discard pile-' + seat + (isLeft && hover?.from === -2 ? ' moving' : '')}
        aria-label={isLeft ? 'Soldan taş al' : seat === 0 ? 'Seçili taşı at' : 'Atılan taş'}
        disabled={isLeft ? !canDraw || left === undefined : seat !== 0 || !canThrow || selection.length !== 1}
        onClick={(e) => {
          if (isLeft) {
            if (!e.detail) draw(true)
          } else throwTile(selection[0])
        }}
        onPointerDown={(e) => {
          if (isLeft) begin(e, -2, left!)
        }}
      >
        {tile != null ? (
          <span className={seat === 0 && tile === manualDiscard.current ? '' : 'mg-drop'} key={tile}>
            <Tile id={tile} wild={g.wild} />
          </span>
        ) : (
          seat === 0 && <ArrowUp />
        )}
        {isLeft && canDraw && left != null && <ChevronDown />}
      </button>
    )
  }
  return (
    <div ref={board} className="mg-okey" {...events}>
      <div className="mg-felt">
        {[2, 1, 3, 0].map(discard)}
        <div className="mg-middle">
          <div className={showInfo ? '' : 'faded'}>
            <Tile id={g.indicator} wild={g.wild} />
            <small>Gösterge</small>
          </div>
          <button
            disabled={!canDraw}
            className={'mg-stock' + (hover?.from === -1 ? ' moving' : '')}
            aria-label="Ortadan taş çek"
            onPointerDown={(e) => begin(e, -1, -1)}
            onClick={(e) => {
              if (!e.detail) draw(false)
            }}
          >
            <span className="mg-stone">{g.stock.length}</span>
            {canDraw && <ChevronDown />}
          </button>
          <div>
            <Tile id={g.wild} wild={g.wild} />
            <small>Okey</small>
          </div>
        </div>
        {is101 && (
          <button className="mg-meld-open" onClick={() => showMelds(!melds)}>
            <Layers size={16} /> Perler ({g.pile.length})
          </button>
        )}
        {melds && (
          <div className="mg-melds">
            {g.pile.length
              ? g.pile.map((m, i) => (
                  <div key={i}>
                    {m.tiles.map((t) => (
                      <Tile key={t} id={t} wild={g.wild} />
                    ))}
                  </div>
                ))
              : 'Henüz per açılmadı.'}
          </div>
        )}
      </div>
      <div className="mg-turn">
        <span>{hand.length} taş</span>
        <strong aria-live="polite">{helper}</strong>
        {table.until && <Clock end={table.until} offset={room.offset} />}
        {!is101 && canThrow && g.stock.length > 0 && hand.some((t) => isWild(t, g.wild)) && (
          <button className="mg-wild" aria-pressed={waitForJoker} onClick={() => wait(!waitForJoker)}>
            {waitForJoker ? 'Okeye dönmekten vazgeç' : 'Okeye dön'}
          </button>
        )}
        {g.mode === 'canak' && <span>Çanak · {g.pot}</span>}
      </div>
      {is101 && (
        <div className="mg-actions" style={{ visibility: mine && g.drawn ? 'visible' : 'hidden' }}>
          {g.pendingSide !== undefined && <button onClick={() => send('return')}>Geri bırak</button>}
          <button
            disabled={selection.length < 2}
            onClick={() => {
              mark([...groups, selection])
              select([])
            }}
          >
            Per ekle ({groups.length})
          </button>
          <button
            disabled={!groups.length && !selection.length}
            onClick={() => {
              mark([])
              select([])
            }}
          >
            Temizle
          </button>
          <button
            disabled={!groups.length && selection.length < 2}
            onClick={() => send('open', { groups: selection.length ? [...groups, selection] : groups })}
          >
            Aç
          </button>
          {g.opened[0] && (
            <button disabled={selection.length !== 1} onClick={() => send('attach', { tile: selection[0] })}>
              İşle
            </button>
          )}
        </div>
      )}
      <div className="mg-rack">
        <div ref={shelf} className={'mg-slots' + (hover ? ' sorting' : '')}>
          {order.map((tile, from) => {
            if (tile < 0) return null
            const moving = hover?.from === from || hover?.bundle.includes(tile)
            const dest = moving || !hover ? from : hover.next.indexOf(tile)
            // Only neighbours slide during preview. Commit the actual slot and clear
            // the drag offset in one paint, without tweening back via the old slot.
            const shift =
              dest === from
                ? undefined
                : `translate3d(${((dest % 16) - (from % 16)) * 100}%, ${(Math.floor(dest / 16) - Math.floor(from / 16)) * 100}%, 0)`
            const chosen = selection.includes(tile) || groups.some((a) => a.includes(tile))
            return (
              <button
                key={tile}
                data-slot={from}
                aria-label={tileLabel(tile, g.wild)}
                aria-pressed={chosen}
                className={'mg-piece' + (moving ? ' moving' : '') + (g.last === tile ? ' fresh' : '')}
                style={{ left: (from % 16) * 6.25 + '%', top: from >= 16 ? '50%' : '0%', transform: shift }}
                onPointerDown={(e) => begin(e, from, tile)}
                onClick={(e) => {
                  if (!e.detail) tap(tile, true)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Delete' || (e.key === 'Enter' && chosen)) {
                    e.preventDefault()
                    throwTile(tile)
                  }
                }}
              >
                <Tile id={tile} wild={g.wild} />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
