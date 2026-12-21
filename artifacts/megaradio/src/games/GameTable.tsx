import { useEffect, useState } from 'react'
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer'
import {
  ArrowLeft,
  Check,
  CircleHelp,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Radio,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Portrait } from './visuals'
import { titles, type Room, type Table } from './connection'
import { Okey } from './Okey'
import { Frekans } from './Frekans'

function StationControl() {
  const { currentStation, isPlaying, isLoading, pauseStation, resumeStation } = useGlobalPlayer()
  if (!currentStation) return null
  return (
    <button
      className="mg-station"
      disabled={isLoading}
      onClick={isPlaying ? pauseStation : resumeStation}
      aria-label={currentStation.name + (isPlaying ? ' duraklat' : ' dinle')}
    >
      <Radio size={18} />
      <span>{currentStation.name}</span>
      {isPlaying ? <Pause size={15} /> : <Play size={15} />}
    </button>
  )
}
type Props = { room: Room; table: Table }
function Waiting({ room, table }: Props) {
  const { send, friends } = room
  const [query, search] = useState('')
  useEffect(() => {
    if (!table.host) return
    const timer = setTimeout(() => send('inviteFriends', { query }), 400)
    return () => clearTimeout(timer)
  }, [query, table.id, table.host, table.rev])
  const canStart =
    table.seated >= 2 &&
    !table.pending?.length &&
    table.people.every((p) => !p.id || (p.prepared && !p.awayUntil))
  return (
    <div className="mg-wait">
      <h2>Arkadaşların bekleniyor</h2>
      <div className="mg-people">
        {table.people.map((p, i) => (
          <div key={i}>
            <Portrait person={p} />
            <b>{p.name || 'Boş'}</b>
            {p.prepared && <Check size={18} />}
          </div>
        ))}
      </div>
      {table.host ? (
        <>
          <input
            placeholder="Arkadaş ara"
            aria-label="Arkadaş ara"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="mg-list">
            {table.pending?.map((p) => (
              <button key={p.id} className="mg-row" onClick={() => send('cancelInvite', { id: p.id })}>
                <strong>{p.name}</strong>Daveti geri al
              </button>
            ))}
            {friends.length ? (
              friends.map((p) => (
                <button
                  key={p.id}
                  className="mg-row"
                  disabled={p.busy || p.pending}
                  onClick={() => send('invite', { id: p.id })}
                >
                  <Portrait person={p} />
                  <strong>{p.name}</strong>
                  {p.pending ? 'Davet edildi' : p.busy ? 'Meşgul' : 'Davet et'}
                </button>
              ))
            ) : (
              <small>Davet edebileceğin bir arkadaş bulunamadı.</small>
            )}
          </div>
          <button
            className="mg-pill"
            disabled={!canStart}
            onClick={() => send('startHand', { bots: 4 - table.seated })}
          >
            {table.seated < 4 ? 'Boş yerleri botlarla doldur ve başlat' : 'Oyunu başlat'}
          </button>
        </>
      ) : (
        <button className="mg-pill" onClick={() => send('prepare', { ready: !table.people[0].prepared })}>
          {table.people[0].prepared ? 'Hazır durumunu kaldır' : 'Hazırım'}
        </button>
      )}
    </div>
  )
}
export function GameTable({ room, table }: Props) {
  const { send, online } = room,
    g = table.state,
    mode = 'mode' in g ? g.mode : 'frekans'
  const over = 'mode' in g ? g.winner !== null : g.winner >= 0
  const [panel, set] = useState<'leave' | 'help'>()
  const [notice, showNotice] = useState(room.error)
  useEffect(() => {
    showNotice(room.error)
    if (!room.error) return
    const id = setTimeout(() => showNotice(''), 9000)
    return () => clearTimeout(id)
  }, [room.error])
  const [big, expand] = useState(false)
  const [sound, mute] = useState(true)
  const [fast, toggle] = useState(() => {
    try {
      return localStorage.getItem('mega.fastThrow') !== 'off'
    } catch {
      return true
    }
  })
  useEffect(() => {
    if (!big) return
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !panel) expand(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [big, panel])
  return (
    <section className={'mg-table game-' + mode + (big ? ' mg-full' : '')} data-table={table.id}>
      <header>
        <button aria-label="Masadan kalk" onClick={() => set('leave')}>
          <ArrowLeft />
        </button>
        <h2>{titles[mode]}</h2>
        <small>{g.round}. el</small>
        <span className="mg-table-info">
          <StationControl />
          {table.ranked ? 'Lig' : table.public ? 'Serbest oyun' : 'Arkadaş masası'} · {table.seated}/4
          {!!table.viewers && ' · ' + table.viewers + ' izleyici'}
        </span>
        {mode !== 'frekans' && (
          <button
            aria-label={sound ? 'Taş seslerini kapat' : 'Taş seslerini aç'}
            onClick={() => mute(!sound)}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
        )}
        <button aria-label="Oyun ayarları ve kurallar" onClick={() => set('help')}>
          <CircleHelp />
        </button>
        <button aria-label={big ? 'Küçült' : 'Büyüt'} onClick={() => expand(!big)}>
          {big ? <Minimize2 /> : <Maximize2 />}
        </button>
      </header>
      {!!notice && online && (
        <p role="alert" className="mg-error">
          {notice}
        </p>
      )}
      {!online && (
        <div className="mg-error">
          Bağlantı kesildi. Koltuğun 30 saniye korunur.{' '}
          <button onClick={room.reconnect}>Tekrar bağlan</button>
        </div>
      )}
      <small className="mg-rotate">Daha büyük taşlar için telefonunu yana çevir.</small>
      {table.waiting ? (
        <Waiting table={table} room={room} />
      ) : (
        <>
          <div className="mg-seats">
            {[3, 2, 1].map((i) => {
              const p = table.people[i]
              return (
                <div className={g.turn === i && !over ? 'current' : ''} key={i}>
                  <Portrait person={p} />
                  <div>
                    <b>{p.name}</b>
                    <small>
                      {p.awayUntil
                        ? 'Bağlanıyor…'
                        : g.hands[i].length + (mode === 'frekans' ? ' kart' : ' taş')}
                    </small>
                  </div>
                </div>
              )
            })}
          </div>
          {'mode' in g ? (
            <Okey key={table.id + g.round} game={g} sound={sound} fast={fast} room={room} table={table} />
          ) : (
            <Frekans key={table.id + g.round} game={g} room={room} table={table} />
          )}
          {over && (
            <div className="mg-result">
              <div className="mg-pane">
                <h2>
                  {g.winner === 0
                    ? 'Kazandın!'
                    : g.winner === null || g.winner < 0
                      ? 'El berabere'
                      : table.people[g.winner].name + ' kazandı'}
                </h2>
                {'reason' in g && <small>{g.reason}</small>}
                {table.people.map((p, i) => (
                  <div key={i} className="mg-row">
                    <Portrait person={p} />
                    <strong>{i === 0 ? 'Sen' : p.name}</strong>
                    {g.scores[i]} puan
                  </div>
                ))}
                <div className="mg-actions">
                  <button onClick={() => send('leave')}>Masadan kalk</button>
                  <button className="mg-pill" onClick={() => send('again', { ready: !table.voted })}>
                    {table.voted ? 'İptal et' : 'Rövanş'} · {table.votes}/{table.seated}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
      <Dialog
        open={!!panel}
        onOpenChange={(v) => {
          if (!v) set(undefined)
        }}
      >
        <DialogContent className="mg mg-dialog">
          <DialogTitle>{panel === 'leave' ? 'Masadan kalkmak istiyor musun?' : titles[mode]}</DialogTitle>
          <DialogDescription>
            {panel === 'leave'
              ? 'Koltuğun boşalacak.'
              : mode === 'frekans'
                ? 'Aynı renk veya komşu sayıyı seç, ardından frekansa dokun. İki frekansa da uyan kart ek hamle kazandırabilir.'
                : 'Taşı sürükleyerek diz. Bir grubu taşımak için basılı tut. Ortadan veya soldan çek, atmak için taşı ıstakanın üstüne sürükle.'}
          </DialogDescription>
          {panel === 'leave' ? (
            <button className="mg-pill" onClick={() => send('leave')}>
              Masadan kalk
            </button>
          ) : mode === '101' ? (
            <p>
              El açmak için taşları seçip her gruptan sonra “Per ekle”ye dokun. En az 101 puan veya 5 çift
              gerekir. Yandan alınan taşı aynı turda kullan.
            </p>
          ) : (
            mode !== 'frekans' && (
              <>
                <label className="mg-row">
                  <strong>
                    Tek dokunuşla at<small>Okey ve baklava taşlarını sürükleyerek atabilirsin.</small>
                  </strong>
                  <input
                    type="checkbox"
                    checked={fast}
                    onChange={(e) => {
                      toggle(e.target.checked)
                      try {
                        localStorage.setItem('mega.fastThrow', e.target.checked ? 'on' : 'off')
                      } catch {}
                    }}
                  />
                </label>
                <p>
                  Taşı seçip sağdaki alana dokunarak da atabilirsin. Aynı renk sıralar, farklı renk grupları
                  veya yedi çiftle bitir.
                </p>
              </>
            )
          )}
          <button className="mg-row" onClick={() => set(undefined)}>
            Masaya dön
          </button>
        </DialogContent>
      </Dialog>
    </section>
  )
}
