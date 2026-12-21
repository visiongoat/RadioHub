import { Music2, Radio, UserRound, Disc3, Zap, Headphones, AudioLines, Shuffle } from 'lucide-react'
import { color, faceOf, isWild, rank } from '../../../api-server/src/games/okey'
import type { Card, Kind, Person } from './connection'

export function Portrait({ person: p }: { person: Person }) {
  const src = p.bot ? ['', '/games/ece.jpg', '/games/deniz.jpg', '/games/lina.jpg'][p.photo ?? 0] : p.avatar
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
const colors = ['kırmızı', 'mavi', 'siyah', 'sarı']
export function tileLabel(id: number, wild: number) {
  const f = faceOf(id, wild)
  return [id >= 104 ? 'Baklava' : isWild(id, wild) ? 'Okey' : '', colors[color(f)], rank(f)].join(' ').trim()
}
export function Tile({ id, wild = -1 }: { id: number; wild?: number }) {
  const face = faceOf(id, wild)
  return (
    <span className={'mg-stone stone-' + color(face)}>
      {rank(face)}
      {isWild(id, wild) ? <Music2 fill="currentColor" /> : <i className={id >= 104 ? 'mg-diamond' : ''} />}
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
export function Vinyl({ card }: { card: Card }) {
  const fx = effects[card.fx as keyof typeof effects]
  const Symbol = fx?.[1] ?? [Disc3, AudioLines, Music2, Zap][card.c ?? 0]
  return (
    <span className={'mg-vinyl tone-' + (card.c ?? 4)}>
      <small>{fx?.[0] || card.n}</small>
      <b>{fx ? <Symbol /> : card.n}</b>
      <Symbol />
    </span>
  )
}
export function Art({ kind }: { kind: Kind }) {
  return (
    <span className={'mg-art art-' + kind} aria-hidden="true">
      {kind === 'frekans' ? (
        <>
          <Vinyl card={{ n: 4, c: 0, id: 0 }} />
          <Vinyl card={{ n: 7, c: 1, id: 1 }} />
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
export function Waves() {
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
}
