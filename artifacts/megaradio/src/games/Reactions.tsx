import { useEffect, useRef, useState } from 'react'
import { TileReaction } from './TableArt'
import type { Room, Table } from './connection'

// Wire indices shared with the mobile table. The server fans out to the sender too.
const labels = [
  'Helal!',
  'Koptum!',
  'Bayıldım!',
  'Seriye bağladım!',
  'Nasıl ya?',
  'Kıl payı!',
  'Yıkıldım!',
  'Kazandım!',
  'İyi oyunlar!',
  'Güzel hamle!',
  'Tebrikler!',
  'Rövanş?',
]
type Message = { index: number; stamp: number }
export function useReactions({ send, subscribe, online }: Room, { id, state: { round } }: Table) {
  const [messages, update] = useState<Record<string, Message>>({})
  const [cooldown, wait] = useState(false)
  const ready = useRef<number>(0)
  useEffect(() => {
    update({})
    const timers = new Map<string, number>()
    const stop = subscribe((e) => {
      if (e.type !== 'reaction' || e.table !== id || e.round !== round || !labels[e.index]) return
      const { from, index } = e
      clearTimeout(timers.get(from))
      update((all) => ({ ...all, [from]: { index, stamp: Date.now() } }))
      timers.set(
        from,
        window.setTimeout(() => {
          timers.delete(from)
          update((all) => {
            const next = { ...all }
            delete next[from]
            return next
          })
        }, 2600),
      )
    })
    return () => {
      stop()
      timers.forEach((t) => clearTimeout(t))
    }
  }, [id, round, subscribe])
  useEffect(() => () => clearTimeout(ready.current), [])
  function react(index: number) {
    if (cooldown || !online) return
    send('reaction', { index, round })
    wait(true)
    ready.current = window.setTimeout(() => wait(false), 1200)
  }
  return { messages, react, disabled: cooldown || !online }
}
export type Reactions = ReturnType<typeof useReactions>
export function Bubble({ message }: { message?: Message }) {
  if (!message) return null
  const { index, stamp } = message
  return (
    <span key={stamp} className="mg-bubble" role="status">
      {index < 8 && <TileReaction size={39} kind={index} />} {labels[index]}
    </span>
  )
}
export function Responses({
  indices,
  reactions,
  close,
}: {
  indices: number[]
  reactions: Reactions
  close?: () => void
}) {
  return (
    <div className="mg-responses">
      {indices.map((i) => (
        <button
          key={i}
          title={labels[i]}
          aria-label={labels[i]}
          disabled={reactions.disabled}
          onClick={() => {
            reactions.react(i)
            close?.()
          }}
        >
          {i < 8 ? <TileReaction size={38} kind={i} /> : labels[i]}
        </button>
      ))}
    </div>
  )
}
export function ReactionTray({ reactions, self }: { reactions: Reactions; self?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [open, show] = useState(false)
  const [words, change] = useState(false)
  useEffect(() => {
    if (!open) return
    const hide = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) show(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        show(false)
        ref.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])
  return (
    <div ref={ref} className="mg-reactions">
      <button
        className="mg-expression"
        aria-label="Masaya tepki gönder"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <img width="23" src="/icons/station-chat/station-chat-emoji.svg" alt="" />
      </button>
      {open ? (
        <div className="mg-tray" role="group" aria-label="Masa tepkileri">
          <Responses
            indices={words ? [8, 9, 10, 11] : [0, 1, 2, 3, 4, 5, 6, 7]}
            reactions={reactions}
            close={() => show(false)}
          />
          <button aria-label={words ? 'Emojiler' : 'Hazır mesajlar'} onClick={() => change(!words)}>
            <img
              width="21"
              src={'/icons/station-chat/station-chat-' + (words ? 'emoji' : 'heading') + '.svg'}
              alt=""
            />
          </button>
        </div>
      ) : (
        <Bubble message={self ? reactions.messages[self] : undefined} />
      )}
    </div>
  )
}
