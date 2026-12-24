import { PremiumBadge } from './PremiumBadge'
import { RackRadio } from './RackRadio'
import { Bubble, ReactionTray, useReactions } from './Reactions'
import { OkeyResult } from './OkeyResult'
import { prepareLandscape } from './landscape'
import { GameDialog as DialogContent } from '@/games/GameDialog'
import type { VoiceIndicators } from './voiceMeter'
import { useSyncExternalStore, useEffect, useState, type ReactNode } from 'react'
import { useGlobalPlayer } from '@/hooks/useGlobalPlayer'
import {
  ArrowLeft,
  Check,
  CircleHelp,
  Eye,
  Users,
  LockKeyhole,
  Mic,
  VolumeX,
  AudioLines,
  Play,
  Pause,
  Radio,
} from 'lucide-react'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Portrait, SeatScore, Tile, tileLabel } from './visuals'
import { titles, type Kind, type Room, type Table } from './connection'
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
function Waiting({ room, table, mode }: Props & { mode: Kind }) {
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
                if (mode !== 'frekans') prepareLandscape()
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
function VoicePoll({ room, table }: { room: Room; table: Table }) {
  const vote = table.voicePoll!
  const target = table.people.find((p) => p.id === vote.target)
  const [expires] = useState(() => Date.now() + vote.remaining)
  const [seconds, tick] = useState(() => Math.ceil(vote.remaining / 1000))
  useEffect(() => {
    const timer = setInterval(() => tick(Math.max(0, Math.ceil((expires - Date.now()) / 1000))), 1000)
    return () => clearInterval(timer)
  }, [expires])
  return (
    <div className="mg-voice-poll">
      <div>
        <b>
          {target?.name} · {vote.yes}/3 · {seconds} sn
        </b>
        <span>{vote.mute ? 'Masa sesi kapatılsın mı?' : 'Masadan çıkarılsın mı?'}</span>
      </div>
      {vote.respond &&
        [false, true].map((yes) => (
          <button
            type="button"
            disabled={!seconds}
            key={String(yes)}
            onClick={() =>
              room.send('voiceVote', { round: table.state.round, target: vote.target, key: vote.key, yes })
            }
          >
            {yes ? 'Evet' : 'Hayır'}
          </button>
        ))}
    </div>
  )
}
function SpeakerHalo({ id, indicators }: { id: string; indicators: VoiceIndicators }) {
  const active = useSyncExternalStore(
    indicators.subscribe,
    () => indicators.active(id),
    () => false,
  )
  return active ? <span aria-label="Konuşuyor" className="mg-speaking" /> : null
}
const finishes = [
  { id: 'walnut', name: 'Ceviz', premium: false },
  { id: 'oak', name: 'Meşe', premium: true },
  { id: 'graphite', name: 'Grafit', premium: false },
] as const

export function GameTable({
  indicators,
  room,
  table,
  controls,
  expanded,
  immersive,
  mutedSeats,
  toggleSeat,
}: Props & {
  controls: ReactNode
  expanded: boolean
  immersive: boolean
  indicators: VoiceIndicators
  mutedSeats: ReadonlySet<string>
  toggleSeat: (id: string) => void
}) {
  const { send, online } = room,
    g = table.state,
    mode = 'mode' in g ? g.mode : 'frekans'
  const over = !table.waiting && ('mode' in g ? g.winner !== null : g.winner >= 0)
  const reactions = useReactions(room, table)
  const [panel, set] = useState<'leave' | 'help'>()
  const showScores = !table.waiting && mode !== 'frekans' && g.scores?.some((score) => score !== 0)
  const [card, inspect] = useState<string>()
  const subject = card && table.people.find((p) => p.id === card)
  const [notice, showNotice] = useState(room.error)
  useEffect(() => {
    showNotice(room.error)
    if (!room.error) return
    const id = setTimeout(() => showNotice(''), 9000)
    return () => clearTimeout(id)
  }, [room.error])
  const [sound, mute] = useState(true)
  const finishKey = 'mega.okey.finish:' + (room.account || 'guest')
  const [finish, chooseFinish] = useState(() => {
    try {
      return localStorage.getItem(finishKey)
    } catch {
      return null
    }
  })
  const premium = table.people[0]?.premium
  const material = finishes.find((f) => f.id === finish && (!f.premium || premium)) ?? finishes[0]
  const [fast, toggle] = useState(() => {
    try {
      return localStorage.getItem('mega.fastThrow') !== 'off'
    } catch {
      return true
    }
  })
  return (
    <section
      className={'mg-table game-' + mode + (expanded ? ' mg-full' : '')}
      data-table={table.id}
      data-finish={mode !== 'frekans' ? material.id : undefined}
    >
      <header>
        <button aria-label="Masadan kalk" onClick={() => set('leave')}>
          <ArrowLeft />
        </button>
        {table.voicePoll ? (
          <VoicePoll key={table.voicePoll.key} table={table} room={room} />
        ) : (
          <>
            <h2>{titles[mode]}</h2>
            {!table.waiting && (
              <small>
                {g.round}. el{showScores && ' · ' + g.scores[0] + ' puan'}
              </small>
            )}
            {immersive && (
              <span className="mg-table-counts">
                <Users aria-hidden="true" /> {table.seated}/4
                {table.public && (
                  <>
                    <Eye aria-label="İzleyici" />
                    {table.viewers ?? 0}
                  </>
                )}
              </span>
            )}
            <span className="mg-table-info">
              {mode === 'frekans' && <StationControl />}
              {table.scoring || table.ranked
                ? 'Lig'
                : table.public
                  ? 'Serbest oyun'
                  : 'Arkadaş masası'} · {table.seated}/4
              {table.public && ' · ' + (table.viewers ?? 0) + ' izleyici'}
            </span>
          </>
        )}
        <div className="mg-table-tools">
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
          <button
            className="mg-help-control"
            aria-label="Oyun ayarları ve kurallar"
            onClick={() => set('help')}
          >
            <CircleHelp />
          </button>
          {controls}
        </div>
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
      {!table.waiting && mode !== 'frekans' && (
        <small className="mg-rotate">Daha büyük taşlar için telefonunu yana çevir.</small>
      )}
      {subject && card && (
        <div
          className="mg-person-layer"
          onClick={() => inspect(undefined)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') inspect(undefined)
          }}
        >
          <div
            className="mg-person-voice"
            role="dialog"
            aria-label={subject.name}
            onClick={(e) => e.stopPropagation()}
          >
            <Portrait person={subject} />
            <strong>{subject.name}</strong>
            <button
              autoFocus
              onClick={() => {
                toggleSeat(card)
                inspect(undefined)
              }}
            >
              {mutedSeats.has(card) ? 'Sesi aç' : 'Sessize al'}
            </button>
            {table.voiceTargets?.includes(card) && (
              <button
                className="mg-danger"
                onClick={() => {
                  send('voiceVote', { target: card, round: g.round, yes: true })
                  inspect(undefined)
                }}
              >
                {table.ranked ? 'Masa sesini kapatma oylaması başlat' : 'Masadan çıkarma oylaması başlat'}
              </button>
            )}
            <button onClick={() => inspect(undefined)}>Kapat</button>
          </div>
        </div>
      )}
      {table.waiting ? (
        <Waiting table={table} room={room} mode={mode} />
      ) : (
        <>
          <div className="mg-seats">
            {[3, 2, 1].map((i) => {
              const p = table.people[i]
              const id = p.id
              const silent = !!id && mutedSeats.has(id)
              const micLabel = p.name + (silent ? ' · Sesi aç' : ' · Sessize al')
              return (
                <div className={g.turn === i && !over ? 'current' : ''} key={i}>
                  <div className="mg-face">
                    <Portrait person={p} />
                    {id && mode !== 'frekans' && (
                      <button
                        type="button"
                        aria-label={p.name + ' · Oyuncu kartı'}
                        className="mg-seat-card"
                        onClick={() => inspect(id)}
                      />
                    )}
                    <PremiumBadge active={p.premium} />
                    {showScores && <SeatScore score={g.scores[i]} />}
                    {id && p.mic && !silent && <SpeakerHalo id={id} indicators={indicators} />}
                    {id && (p.mic || silent) && (
                      <button
                        type="button"
                        className="mg-seat-mic"
                        aria-label={micLabel}
                        title={micLabel}
                        aria-pressed={silent}
                        onClick={() => toggleSeat(id)}
                      >
                        {silent ? <VolumeX size={15} /> : <Mic size={15} />}
                      </button>
                    )}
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
              sound={
                sound &&
                !table.people.some(
                  (p, i) => p.mic && !p.awayUntil && (i === 0 || !p.id || !mutedSeats.has(p.id)),
                )
              }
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
          {panel === 'help' && mode !== 'frekans' && (
            <div className="mg-finishes" role="group" aria-label="Masa düzeni">
              {finishes.map((item) => {
                const locked = item.premium && !premium
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-finish={item.id}
                    disabled={locked}
                    aria-pressed={material.id === item.id}
                    title={locked ? 'Meşe · Premium' : item.name}
                    onClick={() => {
                      chooseFinish(item.id)
                      try {
                        localStorage.setItem(finishKey, item.id)
                      } catch {
                        // A storage restriction should not block the rest of the hand.
                      }
                    }}
                  >
                    <i aria-hidden="true" />
                    {item.name}
                    {locked && <LockKeyhole size={13} aria-label="Premium" />}
                  </button>
                )
              })}
            </div>
          )}
          {panel === 'help' && 'mode' in g && g.wild != null && (
            <div className="mg-joker-guide">
              <div>
                <Tile id={g.wild} wild={g.wild} />
                <div>
                  <strong>Gerçek okey · {tileLabel(g.wild, -1)}</strong>Her taşın yerine geçer.
                </div>
              </div>
              <div>
                <Tile id={104} wild={g.wild} />
                <div>
                  <strong>Sahte okey</strong>Sadece {tileLabel(g.wild, -1)} sayılır.
                </div>
              </div>
            </div>
          )}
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
                : 'Ortadan veya soldan taş çek. Atmak için sağa, bitirmek için ortaya sürükle. El bitmiyorsa ortaya bıraktığın taş ıstakada kalır. Göstergenin aynı renkte bir üstü okeydir. Gösterge 13 ise okey aynı renkteki 1’dir.'}
          </DialogDescription>
          {panel === 'help' && mode !== 'frekans' && (
            <p>
              Grubu taşımak için basılı tut. Seri diz ve Çift diz yalnızca ıstakayı düzenler. Radyonun
              solundaki okla paneli gizleyip ıstakayı genişletebilirsin. Yayın devam eder.{' '}
              {immersive && 'Sohbet için boş alanda aşağı kaydır. Süren devam eder.'}
            </p>
          )}
          {panel === 'leave' ? null : mode === '101' ? (
            <>
              <p>
                Açtığın taşları herkes görür. “Perler”e dokunarak tümünü büyütebilirsin. “Seri aç” birlikte
                açılabilen perlerin toplamı en az 101 puansa, “Çift aç” en az 5 çiftle otomatik açar. Elle
                açmak için taşları seçip “Per ekle” ve “Aç”ı kullan. 101’de seriler 13’te biter.
              </p>
              <p>
                Taş atmadan önce “Geri topla” ile bu turda açtığın ve işlediğin taşları geri alabilirsin.
                Açtıktan sonra kalan taşların toplamını görürsün. Yandan aldığın taşı aynı turda kullan veya
                geri bırak. Açtıktan sonra uygun taşı seçip “İşle”ye dokun. Bir seride veya dörtlü grupta yeri
                belli olan okeyi kendi taşıyla değiştirmek için “Okeyi al”ı seç. Son taşı atmak için sakla.
              </p>
              <p>
                21 taşı kendi perlerinle tek seferde açıp bitirebiliyorsan 101 puan gerekmez. Son taşı ortaya
                sürükleyebilirsin. Senden önce kimse açmadıysa bu bitiş iki kat sayılır.
              </p>
              <p>
                Ortada taş kalmazsa son atılan taşı hemen kullanabiliyorsan alabilir veya pas geçebilirsin.
                Pas geçersen ya da süre biterse el kapanır. Kimse açmadıysa el tekrarlanır.
              </p>
            </>
          ) : (
            mode !== 'frekans' && (
              <>
                <label className="mg-row mg-quick-throw">
                  <strong>
                    Tek dokunuşla at
                    <small>
                      Eli bitiren dokunuşta onay istenir. Gerçek ve sahte okeyi sürükleyerek atabilirsin.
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
                  grupları veya yedi çiftle bitir. 12-13-1 geçerli, 13-1-2 geçersiz.
                  {mode === 'canak' &&
                    ' Normal bitiş de kazandırır. Yedi çiftle bitirir veya son taş olarak gerçek okeyi atarsan çanağı da alırsın.'}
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
