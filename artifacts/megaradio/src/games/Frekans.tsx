import { memo, useEffect, useState } from 'react'
import { Shuffle } from 'lucide-react'
import type { Card, Cards, Table, Room } from './connection'
import { Vinyl } from './visuals'
import { Clock } from './Clock'

export function targets(game: Cards, card: Card) {
  return game.lanes.flatMap((lane, i) => {
    const fits = !card.fx && (card.c === lane.c || Math.abs(card.n! - lane.n!) === 1)
    return (game.bonus < 0 ? card.fx || fits : game.bonus === i && fits) ? [i] : []
  })
}
export function Frekans({ room, table, game: g }: { room: Room; table: Table; game: Cards }) {
  const [chosen, pick] = useState<Card>()
  const [swaps, swap] = useState<number[]>([])
  const [channel, tune] = useState(0)
  const mine = room.online && g.winner < 0 && g.turn === 0
  const hand = g.hands[0]
  const remix = chosen?.fx === 'remix',
    dj = chosen?.fx === 'dj'
  const radar = g.deck.length > 0 ? hand.find((c) => c.fx === 'radar') : undefined
  const play = (action: Record<string, unknown>) => room.send('cardMove', { action })
  useEffect(() => {
    pick(undefined)
    swap([])
  }, [g.move])
  function choose(c: Card) {
    if (remix && chosen !== c && chosen.id !== c.id) {
      swap((prev) =>
        prev.includes(c.id) ? prev.filter((t) => t !== c.id) : prev.length < 2 ? [...prev, c.id] : prev,
      )
      return
    }
    if (c.fx === 'radar') room.send('radar')
    else if (c.fx === 'spin' || c.fx === 'bass') play({ id: c.id })
    else {
      pick(chosen?.id === c.id ? undefined : c)
      swap([])
    }
  }
  const canPlay = hand.some((c) => targets(g, c).length > 0)
  return (
    <div className="mg-cards">
      <WavesBoard />
      <div className="mg-lanes">
        {g.lanes.map((card, i) => (
          <button
            key={i}
            aria-pressed={dj && channel === i}
            disabled={!mine || !chosen || remix || !!radar || !targets(g, chosen).includes(i)}
            onClick={() => (dj ? tune(i) : play({ id: chosen?.id, lane: i }))}
          >
            <Vinyl key={card.id} card={card} />
            FM {i + 1}
          </button>
        ))}
        <Shuffle />
      </div>
      <div className="mg-turn">
        <strong aria-live="polite">
          {!mine
            ? table.people[g.turn].name + ' oynuyor'
            : radar
              ? 'Bir kartı eline al'
              : remix
                ? 'Değiştireceğin kartları seç'
                : dj
                  ? 'Frekansı ve rengi seç'
                  : chosen
                    ? 'Frekansı seç'
                    : g.bonus >= 0
                      ? 'Ek hamle'
                      : canPlay
                        ? 'Sıra sende'
                        : 'Desteden kart çek'}
        </strong>
        {table.until && <Clock end={table.until} offset={room.offset} />}
        {mine && !canPlay && g.bonus < 0 && (
          <button className="mg-pill" onClick={() => play({ draw: true })}>
            Kart çek
          </button>
        )}
        {mine && g.bonus >= 0 && (
          <button className="mg-pill" onClick={() => play({ skip: true })}>
            Pas
          </button>
        )}
        {mine && remix && (
          <button
            className="mg-pill"
            disabled={!swaps.length && hand.length > 1}
            onClick={() => play({ id: chosen.id, swap: swaps })}
          >
            Değiştir
          </button>
        )}
        {mine &&
          dj &&
          ['Mor', 'Mavi', 'Pembe', 'Turuncu'].map((name, i) => (
            <button
              key={i}
              className={'mg-color tone-' + i}
              aria-label={name}
              disabled={i === g.lanes[channel].c}
              onClick={() => play({ id: chosen.id, lane: channel, color: i })}
            />
          ))}
      </div>
      <div className="mg-hand">
        {(radar ? g.deck : hand).map((c, i) => (
          <button
            key={c.id}
            aria-pressed={chosen?.id === c.id || swaps.includes(c.id)}
            disabled={!mine || (!radar && !remix && !targets(g, c).length)}
            style={{ transform: 'rotate(' + (i - (hand.length - 1) / 2) * (radar ? 0 : 1.6) + 'deg)' }}
            onClick={() => (radar ? play({ id: radar.id, keep: c.id }) : choose(c))}
          >
            <Vinyl card={c} />
          </button>
        ))}
      </div>
    </div>
  )
}
const WavesBoard = memo(function WavesBoard() {
  return (
    <svg viewBox="0 0 760 180" className="mg-waves" aria-hidden="true">
      {Array.from({ length: 16 }, (_, i) => (
        <path
          key={i}
          fill="none"
          stroke="currentColor"
          d={`M0 ${i * 5}Q120 180 230 90T440 ${120 - i * 6}T760 80`}
        />
      ))}
    </svg>
  )
})
