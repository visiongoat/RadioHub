import { memo, useState } from 'react'
import { Music2, Radio, UserRound, Disc3, Zap, Headphones, AudioLines, Shuffle } from 'lucide-react'
import { color, faceOf, isWild, rank } from '../../../api-server/src/games/okey'
import four from './frekans-four.svg'
import seven from './frekans-seven.svg'
import dj from './frekans-dj.svg'
import type { Card, Kind, Person } from './connection'

export function Portrait({ person: p }: { person: Person }) {
  const src = p.avatar
  return (
    <span className="mg-avatar">
      {src ? (
        <img src={src} alt="" draggable={false} onError={(e) => (e.currentTarget.hidden = true)} />
      ) : (
        p.name?.[0] || <UserRound size={20} />
      )}
    </span>
  )
}
export function SeatScore({ score }: { score: number }) {
  return (
    <span className="mg-seat-score" title="Masa puanı">
      <span className="sr-only">Masa puanı </span>
      {score}
    </span>
  )
}
const colors = ['kırmızı', 'mavi', 'siyah', 'sarı']
export function tileLabel(id: number, wild: number) {
  const f = faceOf(id, wild)
  const value = colors[color(f)] + ' ' + rank(f)
  return id >= 104 ? 'Sahte okey · ' + value + ' yerine geçer' : isWild(id, wild) ? 'Okey ' + value : value
}
export function Indicator({ id, wild }: { id: number; wild: number }) {
  const [detail, show] = useState(false)
  const label = 'Gösterge ' + tileLabel(id, -1) + ', okey ' + tileLabel(wild, -1)
  return (
    <button
      type="button"
      className="mg-indicator"
      title={label}
      aria-label={label}
      aria-pressed={detail}
      onClick={() => show(!detail)}
    >
      <Tile id={id} />
      <small>{detail ? 'Okey · ' + tileLabel(wild, -1) : 'Gösterge'}</small>
    </button>
  )
}
export const Tile = memo(function Tile({
  id,
  wild = -1,
  represented,
}: {
  id: number
  wild?: number
  represented?: number
}) {
  const face = represented ?? faceOf(id, wild)
  const printed = id >= 104
  const joker = isWild(id, wild)
  const kind = printed ? ' mg-printed' : joker ? ' mg-joker' : ''
  const label =
    joker && represented !== undefined ? 'Okey · ' + tileLabel(represented, -1) : tileLabel(id, wild)
  return (
    <span
      className={'mg-stone stone-' + color(face) + kind}
      title={label}
      role={kind ? 'img' : undefined}
      aria-label={kind ? label : undefined}
    >
      {printed && represented === undefined ? (
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <path d="M24 0 45 24 24 48 3 24Z" fill="var(--shade)" />
          <path d="M24 2 43 24 24 46 5 24Z" fill="currentColor" />
          <path d="M24 2 5 24H14L24 12Z" fill="white" opacity=".55" />
          <path d="M24 2 43 24H34L24 12Z" fill="white" opacity=".2" />
          <path d="M5 24H14L24 36V46Z" fill="white" opacity=".12" />
          <path d="M43 24H34L24 36V46Z" fill="var(--shade)" />
          <path d="M24 12 34 24 24 36 14 24Z" fill="none" stroke="#fffbea" strokeWidth="1.6" />
        </svg>
      ) : (
        <span className={rank(face) >= 10 ? 'mg-value two' : 'mg-value'}>{rank(face)}</span>
      )}
      {kind ? (
        <span className="mg-tile-tag" aria-hidden="true">
          {printed ? 'SAHTE' : 'OKEY'}
        </span>
      ) : (
        <i />
      )}
    </span>
  )
})
// The foot stays still while the top sinks. Use the same opening stock
// and five visible layers as the mobile table, including for spectators.
export function TileStack({ count, hundred }: { count: number; hundred: boolean }) {
  const capacity = hundred ? 20 : 48
  const fraction = Math.max(0, Math.min(1, (count - 1) / (capacity - 1)))
  const depth = fraction ? 0.16 + 0.84 * fraction : 0
  const layers = Math.ceil(fraction * 5)
  return (
    <span className="mg-stack">
      {count > 0 ? (
        <>
          {Array.from({ length: layers }, (_, i) => (
            <span
              key={i}
              aria-hidden="true"
              className="mg-layer"
              style={{ top: `calc((0.25 - ${(depth * i) / layers}) * var(--rise))` }}
            />
          ))}
          <span className="mg-stone" style={{ top: `calc((0.25 - ${depth}) * var(--rise))` }}>
            <span className="mg-remaining">{count}</span>
          </span>
        </>
      ) : (
        <span className="mg-stack-empty">0</span>
      )}
    </span>
  )
}

const effects = {
  dj: ['DJ', Headphones],
  spin: ['FM', Radio],
  bass: ['Bass', AudioLines],
  remix: ['Remix', Shuffle],
  radar: ['Sinyal', Radio],
} as const
export const Vinyl = memo(
  function Vinyl({ card }: { card: Card }) {
    const fx = effects[card.fx as keyof typeof effects]
    const Symbol = fx?.[1] ?? [Disc3, AudioLines, Music2, Zap][card.c ?? 0]
    return (
      <span className={'mg-vinyl tone-' + (card.c ?? 4)}>
        <small>{fx?.[0] || card.n}</small>
        <b>{fx ? <Symbol /> : card.n}</b>
        <Symbol />
      </span>
    )
  },
  (prev, next) => prev.card.c === next.card.c && prev.card.n === next.card.n && prev.card.fx === next.card.fx,
)
export function Art({ kind }: { kind: Kind }) {
  return (
    <span className={'mg-art art-' + kind} aria-hidden="true">
      {kind === 'frekans' ? (
        <>
          <img src={four} alt="" draggable={false} />
          <img src={seven} alt="" draggable={false} />
          <img src={dj} alt="" draggable={false} />
        </>
      ) : (
        (kind === 'classic' ? [6, 7, 8] : kind === '101' ? [11, 24, 37] : [4, 4]).map((id, i) => (
          <Tile key={i} id={id} />
        ))
      )}
      {kind === 'classic' && <i className="mg-rail" />}
      {kind === 'canak' && (
        <i className="mg-bowl">
          <Music2 size={16} fill="currentColor" />
        </i>
      )}
    </span>
  )
}
export const Waves = memo(function Waves() {
  return (
    <svg className="mg-waves" aria-hidden="true" viewBox="0 0 360 180" preserveAspectRatio="none">
      {Array.from({ length: 18 }, (_, i) => (
        <path
          key={i}
          d={`M-8 ${111 + i * 2} C80 ${225 - i * 4} 125 ${33 + i * 7} 210 ${85 + i * 2} S348 ${163 - i * 7} 370 ${2 + i * 4}`}
          stroke="currentColor"
          strokeWidth=".8"
          fill="none"
        />
      ))}
    </svg>
  )
})
