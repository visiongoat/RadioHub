import { PremiumBadge } from './PremiumBadge'
import { RackRadio } from './RackRadio'
import { Bubble, ReactionTray, useReactions } from './Reactions'
import { OkeyResult } from './OkeyResult'
import { prepareLandscape } from './landscape'
import { GameDialog as DialogContent } from '@/games/GameDialog'
import { useEffect, useState, type ReactNode } from 'react'
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer'
import { ArrowLeft, Check, CircleHelp, Mic, AudioLines, Play, Pause, Radio } from 'lucide-react'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Portrait } from './visuals'
import { titles, type Room, type Table } from './connection'
import { Clock } from './Clock'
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
  const pending = table.pending ?? []
  const open = 4 - table.seated - pending.length
  const suggestions = friends.filter((p) => !p.pending && !pending.some((o) => o.ref === p.id))
  const deadline = pending.length ? table.botsAfter : undefined
  const [unlocked, unlock] = useState<number>()
  useEffect(() => {
    if (!deadline) return
    const timeout = setTimeout(() => unlock(deadline), Math.max(0, deadline - room.offset - Date.now()))
    return () => clearTimeout(timeout)
  }, [deadline, room.offset])
  const ready = table.people.every((p) => !p.id || (p.prepared && !p.awayUntil))
  const waiting = !!deadline && deadline !== unlocked
  const canStart = room.online && ready && (pending.length ? !!deadline && !waiting : table.seated >= 2)
  const vacancies = table.people.flatMap((p, i) => (p.id ? [] : [i]))
  return (
    <div className="mg-wait">
      <h2>{table.seated === 4 ? (ready ? 'Masa hazır' : 'Oyuncular hazırlanıyor') : 'Arkadaş masası'}</h2>
      <div className="mg-people" aria-live="polite">
        {table.people.map((p, i) => {
          const offer = !p.id ? pending.find((o, n) => (o.slot ?? vacancies[n]) === i) : undefined
          const name = offer ? offer.name || 'Davetli' : p.name || 'Boş'
          return (
            <div key={i} className={offer ? 'is-pending' : p.id ? 'is-seated' : 'is-empty'}>
              <span className="mg-wait-face">
                <Portrait person={offer ?? p} />
                {offer && table.host && (
                  <button
                    aria-label={name + ' için daveti geri al'}
                    title="Daveti geri al"
                    onClick={() => send('cancelInvite', { id: offer.id })}
                  >
                    <img src="/icons/home-search/close-circle.svg" alt="" width={18} height={18} />
                  </button>
                )}
              </span>
              <b title={name}>{name}</b>
              <small>
                {offer ? (
                  'Davet edildi'
                ) : !p.id ? (
                  ''
                ) : p.awayUntil ? (
                  'Bağlanıyor…'
                ) : p.prepared ? (
                  <>
                    <Check size={14} />
                    {p.owner ? 'Kurucu' : 'Hazır'}
                  </>
                ) : (
                  'Hazırlanıyor'
                )}
              </small>
            </div>
          )
        })}
      </div>
      {table.host ? (
        <>
          {open > 0 && (
            <div className="mg-friend-list">
              <label>
                <img src="/icons/search-normal.svg" width={18} height={18} alt="" />
                <input
                  placeholder="Arkadaş ara"
                  aria-label="Arkadaş ara"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              <div className="mg-list">
                {suggestions.length ? (
                  suggestions.map((p) => (
                    <button
                      key={p.id}
                      className="mg-row"
                      disabled={p.busy || !room.online}
                      onClick={() => send('invite', { id: p.id })}
                    >
                      <Portrait person={p} />
                      <strong>{p.name}</strong>
                      <span>{p.busy ? 'Meşgul' : 'Davet et'}</span>
                    </button>
                  ))
                ) : (
                  <small>{query ? 'Arkadaş bulunamadı.' : 'Davet edebileceğin başka arkadaş yok.'}</small>
                )}
              </div>
            </div>
          )}
          <div className="mg-host-start">
            <p>
              {pending.length
                ? deadline
                  ? 'Geç gelen davetliler botun yerine oyuna katılabilir.'
                  : 'Davetlere yanıt bekleniyor.'
                : table.seated === 1
                  ? 'Başlamak için bir arkadaşını davet et.'
                  : !ready
                    ? 'Masadaki herkes hazır olduğunda başlayabilirsin.'
                    : table.seated < 4
                      ? 'Boş koltukları botlar dolduracak.'
                      : 'Tüm oyuncular hazır.'}
            </p>
            <button
              className="mg-pill"
              disabled={!canStart}
              onClick={() => {
                if ('mode' in table.state) prepareLandscape()
                send('startHand', { bots: 4 - table.seated })
              }}
            >
              <Play size={14} fill="currentColor" />
              {table.seated < 4 ? 'Botlarla başlat' : 'Oyunu başlat'}
              {waiting && <Clock end={deadline} offset={room.offset} />}
            </button>
          </div>
        </>
      ) : (
        <button className="mg-pill" onClick={() => send('prepare', { ready: !table.people[0].prepared })}>
          {table.people[0].prepared ? 'Hazır durumunu kaldır' : 'Hazırım'}
        </button>
      )}
    </div>
  )
}
export function GameTable({
  room,
  table,
  controls,
  expanded,
  immersive,
}: Props & { controls: ReactNode; expanded: boolean; immersive: boolean }) {
  const { send, online } = room,
    g = table.state,
    mode = 'mode' in g ? g.mode : 'frekans'
  const over = 'mode' in g ? g.winner !== null : g.winner >= 0
  const reactions = useReactions(room, table)
  const [panel, set] = useState<'leave' | 'help'>()
  const [notice, showNotice] = useState(room.error)
  useEffect(() => {
    showNotice(room.error)
    if (!room.error) return
    const id = setTimeout(() => showNotice(''), 9000)
    return () => clearTimeout(id)
  }, [room.error])
  const [sound, mute] = useState(true)
  const [fast, toggle] = useState(() => {
    try {
      return localStorage.getItem('mega.fastThrow') !== 'off'
    } catch {
      return true
    }
  })
  return (
    <section className={'mg-table game-' + mode + (expanded ? ' mg-full' : '')} data-table={table.id}>
      <header>
        <button aria-label="Masadan kalk" onClick={() => set('leave')}>
          <ArrowLeft />
        </button>
        <h2>{titles[mode]}</h2>
        <small>{g.round}. el</small>
        <span className="mg-table-info">
          {mode === 'frekans' && <StationControl />}
          {table.ranked ? 'Lig' : table.public ? 'Serbest oyun' : 'Arkadaş masası'} · {table.seated}/4
          {table.public && ' · ' + (table.viewers ?? 0) + ' izleyici'}
        </span>
        {mode !== 'frekans' && (
          <button
            className="mg-effects"
            aria-pressed={sound}
            title={sound ? 'Taş seslerini kapat' : 'Taş seslerini aç'}
            aria-label={sound ? 'Taş seslerini kapat' : 'Taş seslerini aç'}
            onClick={() => mute(!sound)}
          >
            <AudioLines />
          </button>
        )}
        <button aria-label="Oyun ayarları ve kurallar" onClick={() => set('help')}>
          <CircleHelp />
        </button>
        {controls}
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
                  <div className="mg-face">
                    <Portrait person={p} />
                    <PremiumBadge active={p.premium} />
                    {p.mic && <Mic size={14} aria-label="Mikrofon açık" />}
                  </div>
                  <div>
                    <b>
                      {p.name}
                      {p.bot && ' · Bot'}
                    </b>
                    <small>
                      {p.awayUntil
                        ? 'Bağlanıyor…'
                        : g.hands[i].length + (mode === 'frekans' ? ' kart' : ' taş')}
                    </small>
                    {p.listeningStation && (
                      <span className="mg-hearing" title={p.listeningStation.name + ' dinliyor'}>
                        <AudioLines size={13} />
                        <span>{p.listeningStation.name}</span>
                      </span>
                    )}
                    {p.id && <Bubble message={reactions.messages[p.id]} />}
                  </div>
                </div>
              )
            })}
          </div>
          {'mode' in g ? (
            <Okey
              extras={
                <>
                  <RackRadio room={room} table={table} />
                  <ReactionTray reactions={reactions} self={table.people[0].id} />
                </>
              }
              immersive={immersive}
              key={table.id + g.round}
              game={g}
              sound={sound}
              fast={fast}
              room={room}
              table={table}
            />
          ) : (
            <Frekans key={table.id + g.round} game={g} room={room} table={table} />
          )}
          {over && 'mode' in g && <OkeyResult table={table} game={g} room={room} reactions={reactions} />}
          {over && !('mode' in g) && (
            <div className="mg-result">
              <div className="mg-pane">
                <h2>
                  {g.winner === 0
                    ? 'Kazandın!'
                    : g.winner === null || g.winner < 0
                      ? 'El berabere'
                      : table.people[g.winner].name + ' kazandı'}
                </h2>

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
        <DialogContent
          className={
            'mg mg-dialog mg-table-panel ' + (panel === 'leave' ? 'mg-leave-dialog' : 'mg-help-dialog')
          }
        >
          {panel === 'leave' && <span className="mg-exit-art" aria-hidden="true" />}
          <DialogTitle>{panel === 'leave' ? 'Masadan kalkılsın mı?' : 'Nasıl oynanır?'}</DialogTitle>
          <DialogDescription>
            {panel === 'leave'
              ? table.waiting
                ? 'Lobiden ayrılacaksın. Lig puanın değişmez.'
                : over
                  ? 'El tamamlandı. Sonuç değişmez.'
                  : table.ranked
                    ? 'Puan kaybetmezsin. Şimdi ayrılırsan bu el hiç kimseye lig puanı kazandırmaz.'
                    : 'Yerine bir bot geçebilir. Lig puanın değişmez.'
              : mode === 'frekans'
                ? 'Aynı renk veya komşu sayıyı seç, ardından frekansa dokun. İki frekansa da uyan kart ek hamle kazandırabilir.'
                : 'Ortadan veya soldan taş çek. Taşı atmak için ıstakanın dışına sürükle. Göstergenin aynı renkte bir üstü okeydir. 13’ten sonra 1 gelir. Baklavalı taş, okeyin üzerindeki sayı ve renkte oynanır.'}
          </DialogDescription>
          {panel === 'help' && mode !== 'frekans' && (
            <p>
              Grubu taşımak için basılı tut. Seri diz ve Çift diz yalnızca ıstakayı düzenler.{' '}
              {immersive && 'Sohbet için boş alanda aşağı kaydır. Süren devam eder.'}
            </p>
          )}
          {panel === 'leave' ? null : mode === '101' ? (
            <p>
              El açmak için taşları seçip her gruptan sonra “Per ekle”ye dokun. En az 101 puan veya 5 çift
              gerekir. Yandan alınan taşı aynı turda kullan.
            </p>
          ) : (
            mode !== 'frekans' && (
              <>
                <label className="mg-row mg-quick-throw">
                  <strong>
                    Tek dokunuşla at
                    <small>
                      Eli bitiren dokunuşta onay istenir. Okey ve baklava taşlarını sürükleyerek atabilirsin.
                    </small>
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
                  Seçtiğin taşı sağdaki alana dokunarak da atabilirsin. Aynı renk sıralar, farklı renk
                  grupları veya yedi çiftle bitir.
                </p>
              </>
            )
          )}
          <footer className="mg-panel-actions">
            {panel === 'leave' && <button onClick={() => send('leave')}>Masadan kalk</button>}
            <button className="mg-pill" onClick={() => set(undefined)}>
              Masaya dön
            </button>
          </footer>
        </DialogContent>
      </Dialog>
    </section>
  )
}
