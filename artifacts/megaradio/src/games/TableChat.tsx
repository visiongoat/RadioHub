import { PremiumBadge } from './PremiumBadge'
import { GameDialog as DialogContent } from '@/games/GameDialog'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Heart,
  ArrowDown,
  CheckSquare,
  Copy,
  MoreHorizontal,
  Pin,
  PinOff,
  Reply,
  Trash2,
  X,
} from 'lucide-react'
import { gifReference, gifSlug, recordGifShare, type ChatGif } from '@/lib/chat-gifs'
import { ChatMediaPicker, MessageGif } from '@/components/chat-media-picker'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { TableMessage, ChatEvent } from '../../../api-server/src/games/chatTypes'
import type { Room, Table, Watch } from './connection'

export function updateChat(list: TableMessage[], e: ChatEvent): TableMessage[] {
  switch (e.action) {
    case 'history':
      return e.messages
    case 'post': {
      if (list.some((x) => x.id === e.message.id)) return list
      const next = [...list, e.message]
      if (next.length > 100)
        next.splice(
          next.findIndex((m) => !m.pinned),
          1,
        )
      return next
    }
    case 'pin':
      return list.map((x) => ({ ...x, pinned: x.id === e.id }))
    case 'remove':
      return list.filter((x) => !e.ids.includes(x.id))
    default:
      return list
  }
}
// A heart reply is also readable by earlier builds. The existing message
// audience, removal permissions and 48-hour lifetime apply to reactions.
export const tableHeart = '♥️'
export function isTableLike(m: TableMessage) {
  return !!m.reply && m.body === tableHeart && !m.pinned
}
export function tableMessages(rows: TableMessage[], self?: string) {
  const likes = new Map<string, { authors: Set<string>; own: string[] }>()
  const messages = rows.filter((m) => {
    if (!isTableLike(m)) return true
    const id = m.reply!
    const entry = likes.get(id) ?? { authors: new Set<string>(), own: [] as string[] }
    entry.authors.add(m.author)
    if (m.author === self) entry.own.push(m.id)
    likes.set(id, entry)
    return false
  })
  return { messages, likes }
}

const summary = (m: TableMessage) => (gifSlug(m.body) ? 'GIF' : m.body)
const AuthModal = lazy(() => import('@/components/auth/auth-modal'))
const time = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' })
export function TableChat({ room, view }: { room: Room; view: Table | Watch }) {
  const { send, subscribe, online, member } = room
  const viewer = 'self' in view
  const self = viewer ? view.self : view.people[0].id
  const key = 'mega.game.draft.' + view.id + '.' + self
  const [auth, showAuth] = useState(false)
  const [rows, setList] = useState<TableMessage[]>([])
  const { messages: list, likes } = tableMessages(rows, self)
  const pendingGif = useRef<ChatGif | undefined>(undefined)
  const [draft, write] = useState(() => {
    try {
      return sessionStorage.getItem(key) ?? ''
    } catch {
      return ''
    }
  })
  const [picker, showEmoji] = useState(false)
  const [reply, setReply] = useState<string>()
  const [menu, open] = useState<string>()
  const [ids, select] = useState<string[]>([])
  const [confirm, ask] = useState(false)
  const [notice, feedback] = useState('')
  const [sending, busy] = useState(false)
  const [jump, setJump] = useState(false)
  const following = useRef(true)
  const history = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const timer = useRef(0)
  const byId = new Map(list.map((m) => [m.id, m]))
  const quote = reply ? byId.get(reply) : undefined
  const pinned = list.find((x) => x.pinned)
  const chosen = list.filter((x) => ids.includes(x.id))
  const canRemove =
    chosen.length === ids.length &&
    chosen.every((m) => m.author === self && Date.parse(m.sent) > Date.now() + room.offset - 48 * 3600000)
  useEffect(() => {
    try {
      if (draft) sessionStorage.setItem(key, draft)
      else sessionStorage.removeItem(key)
    } catch {}
  }, [draft, key])
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => feedback(''), notice === 'Mesaj kopyalandı.' ? 7000 : 9000)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    busy(false)
    pendingGif.current = undefined
    if (!online) return
    const unsubscribe = subscribe((m) => {
      if (m.type !== 'tableChat' || m.table !== view.id) return
      const e = m.event
      if (e.action === 'error') {
        pendingGif.current = undefined
        feedback(e.error)
        busy(false)
        return
      }
      if (e.action === 'post' && e.message.author === self) {
        const gif = pendingGif.current
        pendingGif.current = undefined
        if (!isTableLike(e.message)) {
          if (gif && e.message.body === gifReference(gif.slug)) void recordGifShare(gif)
          else write('')
          setReply(undefined)
          following.current = true
          setJump(false)
        }
        busy(false)
      }
      if (e.action === 'remove') {
        setReply((prev) => (prev && e.ids.includes(prev) ? undefined : prev))
        select((prev) => prev.filter((id) => !e.ids.includes(id)))
      }
      setList((prev) => updateChat(prev, e))
    })
    send('tableChat', { action: 'history' })
    return () => {
      unsubscribe()
      clearTimeout(timer.current)
    }
  }, [send, subscribe, online, view.id, self, viewer])
  useLayoutEffect(() => {
    const box = history.current
    if (box && following.current) box.scrollTop = box.scrollHeight
  }, [rows, pinned, quote, picker])
  function mark(id: string) {
    select((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }
  function remove(everyone: boolean) {
    send('tableChat', { action: 'remove', ids, everyone })
    ask(false)
    select([])
  }
  function focus() {
    input.current?.focus({ preventScroll: true })
  }
  function locate(id: string) {
    const box = history.current
    const el = box?.querySelector<HTMLElement>('[data-msg="' + id + '"]')
    if (!box || !el) return
    box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top
    el.focus({ preventScroll: true })
  }
  function clearHold() {
    clearTimeout(timer.current)
  }
  return (
    <section className="mg-pane mg-chat" aria-label="Masa sohbeti">
      <header>
        <img className="mg-symbol" src="/icons/station-chat/station-chat-heading.svg" alt="" />
        <h2>Masa sohbeti</h2>
        {(viewer || view.public) && (
          <small className="mg-audience" aria-live="polite">
            {view.viewers ?? 0} izleyici
          </small>
        )}
      </header>
      {notice && (
        <div className="mg-chat-notice" role="status">
          {notice}
        </div>
      )}
      {chosen.length ? (
        <div className="mg-strip">
          <button onClick={() => select([])} aria-label="Seçimi kaldır">
            <X size={18} />
          </button>
          <b>{chosen.length} mesaj seçildi</b>
          <button onClick={() => ask(true)} disabled={!online}>
            <Trash2 size={16} />
            Sil
          </button>
        </div>
      ) : member ? (
        <form
          className="mg-compose"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.trim() || sending || !online) return
            busy(true)
            feedback('')
            showEmoji(false)
            send('tableChat', { action: 'post', body: draft, reply: quote?.id })
            focus()
          }}
        >
          <button
            type="button"
            aria-label="Emoji ekle"
            aria-expanded={picker}
            onClick={() => showEmoji(!picker)}
          >
            <img className="mg-symbol" src="/icons/station-chat/station-chat-emoji.svg" alt="" />
          </button>
          <input
            ref={input}
            aria-label="Masaya mesaj yaz"
            value={draft}
            maxLength={300}
            readOnly={sending}
            placeholder={online ? 'Masaya mesaj yaz…' : 'Bağlantı bekleniyor…'}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setReply(undefined)
                showEmoji(false)
              }
            }}
          />
          <button type="submit" disabled={!draft.trim() || sending || !online} aria-label="Gönder">
            <img className="mg-symbol" src="/icons/station-chat/station-chat-send.svg" alt="" />
          </button>
        </form>
      ) : (
        <button className="mg-compose" onClick={() => showAuth(true)}>
          <img className="mg-symbol" src="/icons/station-chat/station-chat-emoji.svg" alt="" />
          Mesaj yazmak için giriş yap
          <img className="mg-symbol" src="/icons/station-chat/station-chat-send.svg" alt="" />
        </button>
      )}
      {auth && (
        <Suspense fallback={null}>
          <AuthModal isOpen onClose={() => showAuth(false)} />
        </Suspense>
      )}
      {picker && (
        <ChatMediaPicker
          language="tr"
          disabled={sending || !online}
          onGif={(gif) => {
            if (sending || !online || !member) return
            pendingGif.current = gif
            busy(true)
            showEmoji(false)
            send('tableChat', { action: 'post', body: gifReference(gif.slug), reply: quote?.id })
            focus()
          }}
          onClose={() => {
            showEmoji(false)
            focus()
          }}
          onEmoji={(emoji) => {
            write((v) => (v.length + emoji.length <= 300 ? v + emoji : v))
            showEmoji(false)
            focus()
          }}
        />
      )}
      {quote ? (
        <div className="mg-strip">
          <Reply size={16} />
          <span>
            {quote.name} · {summary(quote)}
          </span>
          <button aria-label="Yanıtı iptal et" onClick={() => setReply(undefined)}>
            <X size={18} />
          </button>
        </div>
      ) : (
        pinned && (
          <div className="mg-strip">
            <Pin size={16} />
            <button onClick={() => locate(pinned.id)}>
              <span>
                {pinned.name} · {summary(pinned)}
              </span>
            </button>
            {!viewer && member && (
              <button
                aria-label="Sabitlemeyi kaldır"
                onClick={() => send('tableChat', { action: 'unpin', id: pinned.id })}
              >
                <PinOff size={16} />
              </button>
            )}
          </div>
        )
      )}
      <div
        className="mg-chat-log"
        ref={history}
        role="log"
        aria-label="Masadaki mesajlar"
        tabIndex={0}
        onScroll={(e) => {
          clearHold()
          const box = e.currentTarget
          following.current = box.scrollHeight - box.scrollTop - box.clientHeight < 24
          setJump(!following.current)
        }}
      >
        {!list.length && (
          <div className="mg-chat-empty">
            <img className="mg-symbol" src="/icons/station-chat/station-chat-heading.svg" alt="" />
            <b>Henüz mesaj yok</b>
            <small>
              {viewer || view.public
                ? 'Bu masadaki oyuncular ve izleyiciler mesajları görebilir.'
                : 'Mesajlar bu masadaki oyunculara görünür.'}
            </small>
          </div>
        )}
        {list.map((m) => {
          const reaction = likes.get(m.id)
          const liked = !!reaction?.own.length
          const mine = m.author === self
          const src = m.reply ? byId.get(m.reply) : undefined
          return (
            <article
              key={m.id}
              data-msg={m.id}
              tabIndex={0}
              className={ids.includes(m.id) ? 'picked' : ''}
              onContextMenu={(e) => {
                if (member) {
                  e.preventDefault()
                  open(m.id)
                }
              }}
              onPointerDown={(e) => {
                clearHold()
                if (member && e.button === 0) timer.current = window.setTimeout(() => open(m.id), 460)
              }}
              onPointerUp={clearHold}
              onPointerCancel={clearHold}
              onPointerLeave={clearHold}
              onKeyDown={(e) => {
                if (member && e.target === e.currentTarget && e.key === 'Enter') {
                  if (ids.length) mark(m.id)
                  else open(m.id)
                }
              }}
              onClick={() => {
                if (ids.length) mark(m.id)
              }}
            >
              {ids.length > 0 && (
                <input type="checkbox" checked={ids.includes(m.id)} readOnly aria-label={m.body} />
              )}
              <div>
                {m.reply &&
                  (src ? (
                    <button className="mg-quote" onClick={() => locate(src.id)}>
                      {src.name} · {summary(src)}
                    </button>
                  ) : (
                    <small>Mesaj kaldırıldı</small>
                  ))}
                <b className={mine ? 'mine' : ''}>{mine ? 'Sen' : m.name}</b>
                <PremiumBadge active={m.premium} />
                {m.spectator && <small className="mg-viewer-label">İzleyici</small>}{' '}
                {gifSlug(m.body) ? (
                  <div className="mg-table-gif">
                    <MessageGif reference={m.body} language="tr" />
                  </div>
                ) : (
                  <span dir="auto">{m.body}</span>
                )}
              </div>
              {!ids.length && (
                <button
                  type="button"
                  className="mg-message-heart"
                  aria-pressed={liked}
                  aria-label={
                    (liked ? 'Beğeniyi geri al' : 'Mesajı beğen') +
                    (reaction ? ' · ' + reaction.authors.size : '')
                  }
                  disabled={sending || !online}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    if (!member) return showAuth(true)
                    if (liked) send('tableChat', { action: 'remove', ids: reaction!.own, everyone: true })
                    else {
                      busy(true)
                      send('tableChat', { action: 'post', body: tableHeart, reply: m.id })
                    }
                  }}
                >
                  <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
                  {reaction?.authors.size}
                </button>
              )}
              <time dateTime={m.sent}>{time.format(new Date(m.sent))}</time>
              {member && !ids.length && (
                <DropdownMenu
                  modal={false}
                  open={menu === m.id}
                  onOpenChange={(v) => open(v ? m.id : undefined)}
                >
                  <DropdownMenuTrigger aria-label="Mesaj seçenekleri">
                    <MoreHorizontal size={18} />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="mg-msg-menu"
                    onCloseAutoFocus={(e) => e.preventDefault()}
                  >
                    <DropdownMenuItem
                      onSelect={() => {
                        setReply(m.id)
                        focus()
                      }}
                    >
                      <Reply />
                      Cevapla
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={async () => {
                        try {
                          await navigator.clipboard.writeText(m.body)
                          feedback('Mesaj kopyalandı.')
                        } catch {
                          feedback('Kopyalanamadı.')
                        }
                      }}
                    >
                      <Copy />
                      Kopyala
                    </DropdownMenuItem>
                    {!viewer && (
                      <DropdownMenuItem
                        onSelect={() => send('tableChat', { action: m.pinned ? 'unpin' : 'pin', id: m.id })}
                      >
                        <Pin />
                        {m.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle'}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => mark(m.id)}>
                      <CheckSquare />
                      Seç
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        select([m.id])
                        ask(true)
                      }}
                    >
                      <Trash2 />
                      Sil
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </article>
          )
        })}
      </div>
      {jump && (
        <button
          className="mg-jump"
          aria-label="Son mesaja dön"
          onClick={() => {
            const box = history.current
            if (box) box.scrollTop = box.scrollHeight
          }}
        >
          <ArrowDown size={18} />
        </button>
      )}
      <Dialog open={confirm && chosen.length > 0} onOpenChange={ask}>
        <DialogContent className="mg mg-dialog mg-table-panel">
          <DialogTitle>Seçilen mesajlar silinsin mi?</DialogTitle>
          <DialogDescription>{chosen.length} mesaj seçildi.</DialogDescription>
          <button className="mg-row" onClick={() => remove(false)}>
            Benden sil
          </button>
          {canRemove && (
            <button className="mg-pill" onClick={() => remove(true)}>
              Herkesten sil
            </button>
          )}
          <button className="mg-row" onClick={() => ask(false)}>
            Vazgeç
          </button>
        </DialogContent>
      </Dialog>
    </section>
  )
}
