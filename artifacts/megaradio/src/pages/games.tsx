import { LeagueEntry } from '@/games/LeagueEntry'
import { prepareLandscape, releaseLandscape } from '@/games/landscape'
import { GameDialog as DialogContent } from '@/games/GameDialog'
import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { withAuthReturnTo } from '@/lib/safe-auth-return'
import {
  ArrowRight,
  ChevronRight,
  Crown,
  Eye,
  LockKeyhole,
  Play,
  RotateCw,
  Trophy,
  UsersRound,
} from 'lucide-react'
import { useTranslation } from '@/hooks/useTranslation'
import { useSeoRouting } from '@/hooks/useSeoRouting'
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { kinds, titles, useGames, type Kind, type Room } from '@/games/connection'
import { leaderboard, type Scope } from '@/games/league'
import { Art, Portrait, Waves } from '@/games/visuals'
import { Clock } from '@/games/Clock'
import { PremiumOffer } from '@/games/PremiumBadge'
import { TableStage } from '@/games/TableStage'
import type { Mode } from '../../../api-server/src/games/okey'
import '@/games/games.css'
import '@/games/table-stage.css'
import '@/games/table-reactions.css'
import '@/games/okey-result.css'
import '@/games/lobby.css'

const rules = {
  classic: 'Aynı renkte sıralar veya farklı renklerde gruplar oluştur. Yedi çiftle de bitebilirsin.',
  frekans: 'Aynı renk veya komşu sayıyla iki frekanstan birine kart at. Elini ilk sen bitir.',
  '101': 'En az 101 puanlık perle veya beş çiftle aç. En az ceza puanıyla kazan.',
  canak: 'Yedi çiftle bitir ya da son taş olarak okeyi at, çanağı kır.',
}
function Leagues({ room, choose }: { room: Room; choose?: (mode: Kind) => void }) {
  const view = room.table ?? room.watch
  const state = room.watch ?? room.table?.state
  const playing = state ? ('mode' in state ? state.mode : 'frekans') : undefined
  const [selected, setMode] = useState<Mode>('classic')
  const mode = playing && playing !== 'frekans' ? playing : selected
  const [scores, showScores] = useState(false)
  const showTable = !!view && (scores || playing === 'frekans')
  const [scope, setScope] = useState<Scope>('world')
  const list = room.league ? leaderboard(room.league, mode, scope) : []
  const month = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    room.league?.month ? new Date(room.league.month + '-01T00:00:00Z') : new Date(),
  )
  return (
    <section className="mg-pane mg-league">
      <Waves />
      <header>
        <Trophy color="#ffce72" size={23} />
        <h2>{showTable ? 'Masa puanları' : playing ? titles[mode] + ' ligi' : 'Mega Ligleri'}</h2>
        <small>{showTable ? state?.round + '. el' : month}</small>
      </header>
      {!view && (
        <div className="mg-tabs">
          {(['classic', '101', 'canak'] as const).map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {titles[m]}
            </button>
          ))}
        </div>
      )}
      {playing !== 'frekans' && (
        <div className="mg-scopes">
          {view && (
            <button aria-pressed={showTable} onClick={() => showScores(true)}>
              Masa
            </button>
          )}
          {(['world', 'country', 'friends'] as const).map((s, i) => (
            <button
              key={s}
              onClick={() => {
                showScores(false)
                setScope(s)
              }}
              aria-pressed={!showTable && scope === s}
            >
              {['Dünya', 'Ülkem', 'Arkadaşlarım'][i]}
            </button>
          ))}
        </div>
      )}
      {showTable && view && state ? (
        <ol>
          {view.people.map(
            (p, i) =>
              p.name && (
                <li className="mg-row" key={p.id ?? i}>
                  <Portrait person={p} />
                  <strong>
                    {p.name}
                    {!room.watch && i === 0 ? ' (Sen)' : ''}
                  </strong>
                  <small>
                    {room.table?.waiting
                      ? p.prepared
                        ? 'Hazır'
                        : 'Bekliyor'
                      : state.turn === i && (state.winner == null || (!('mode' in state) && state.winner < 0))
                        ? !room.watch && i === 0
                          ? 'Sıra sende'
                          : 'Sıra onda'
                        : ''}
                  </small>
                  <b>{state.scores?.[i] ?? 0} puan</b>
                </li>
              ),
          )}
        </ol>
      ) : list.length ? (
        <ol>
          {list.map(({ person, score, rank }) => (
            <li className="mg-row" key={person.id}>
              <b>{rank}</b>
              <Portrait person={person} />
              <strong>{person.name}</strong>
              {score.country && (
                <span title={score.country}>
                  {[...score.country].map((c) => String.fromCodePoint(c.charCodeAt(0) + 127397)).join('')}
                </span>
              )}
              <b>{score.points} puan</b>
            </li>
          ))}
        </ol>
      ) : (
        <div className="mg-center">
          <Crown size={30} color="#f4c161" />
          <b>
            {!room.online
              ? 'Lig bağlantısı bekleniyor'
              : !room.member && scope !== 'world'
                ? 'Kişisel sıralaman için giriş yap'
                : 'Bu sezon ilk lider kim olacak?'}
          </b>
          {choose ? (
            <button className="mg-link" onClick={() => choose(mode)}>
              Lig maçına katıl <ArrowRight size={16} />
            </button>
          ) : (
            <small>
              {scope === 'world'
                ? 'İlk dereceli maç tamamlandığında sıralama burada görünecek.'
                : 'Bu listede henüz puan yok.'}
            </small>
          )}
        </div>
      )}
    </section>
  )
}

export default function GamesPage() {
  const { t, language } = useTranslation()
  const { getLocalizedUrl } = useSeoRouting()
  const room = useGames()
  const { online, table, watch, rows, error, send, queue } = room
  const view = table ?? watch
  const [mode, choose] = useState<Kind>()
  useEffect(() => {
    if (view || queue) choose(undefined)
  }, [view, queue])
  const login = withAuthReturnTo(getLocalizedUrl('/login'), getLocalizedUrl('/games'))
  const status = online ? 'Çevrimiçi' : error ? 'Bağlantı yok' : 'Bağlanıyor…'
  useEffect(() => () => releaseLandscape(), [])
  useEffect(() => {
    if (!view && (!online || error)) releaseLandscape()
  }, [view, online, error])
  const start = (kind: Kind, play: string) => () => {
    if (kind !== 'frekans' && play !== 'create') prepareLandscape()
    send(play, {
      mode: kind,
      ...(play === 'ranked'
        ? { casual: true, mixedLeague: room.league?.mixedLeague }
        : play === 'create'
          ? { play: 'invite' }
          : {}),
    })
  }
  const sorted = rows.slice().sort((a, b) => Number(a.public) - Number(b.public))
  return (
    <div className="mg mg-page container" lang="tr">
      {view ? (
        <PremiumOffer.Provider
          value={
            ('self' in view ? view.premium : view.people[0]?.premium) ? null : getLocalizedUrl('/premium')
          }
        >
          <TableStage key={view.id} room={room} view={view} league={<Leagues room={room} />} />
        </PremiumOffer.Provider>
      ) : (
        <>
          <div className="mg-heading">
            <h1>{t('nav_games', language === 'tr' ? 'Oyunlar' : 'Games')}</h1>
            <span className={'mg-status ' + (online ? 'live' : '')}>{status}</span>
          </div>
          {error && !mode && (
            <p role="alert" className="mg-error">
              {error}{' '}
              {!online && (
                <button onClick={room.reconnect}>
                  <RotateCw size={17} /> Tekrar dene
                </button>
              )}
            </p>
          )}
          <div className="mg-gallery">
            {kinds.map((k) => (
              <button key={k} className={'mg-poster game-' + k} onClick={() => choose(k)}>
                <Waves />
                <Art kind={k} />
                <span className="mg-poster-foot">
                  <strong>{titles[k]}</strong>
                  <span>
                    <ArrowRight size={19} />
                  </span>
                </span>
              </button>
            ))}
          </div>
          <div className="mg-columns">
            <section className="mg-pane">
              <header>
                <UsersRound color="#ff5ca7" size={23} />
                <h2>Açık masalar</h2>
                <small>{rows.length} masa</small>
              </header>
              {sorted.length ? (
                <div className="mg-list">
                  {sorted.map((row) => (
                    <div key={row.id} className={row.public ? 'mg-row' : 'mg-row mg-invite-row'}>
                      {!row.public && row.hostPortrait ? (
                        <Portrait person={{ ...row.hostPortrait, name: row.host }} />
                      ) : (
                        <span className={'mg-thumb game-' + row.mode}>
                          <Art kind={row.mode} />
                        </span>
                      )}
                      <strong>
                        {titles[row.mode]}
                        <small>
                          {row.host}
                          {row.public
                            ? ' · ' + row.count + '/4 oyuncu'
                            : row.inProgress
                              ? ' · Botun yerine katılabilirsin'
                              : ' seni davet ediyor'}
                          {!!row.viewers && ' · ' + row.viewers + ' izleyici'}
                        </small>
                      </strong>
                      {!row.public && (
                        <button
                          className="mg-link"
                          onClick={() => send('decline', { id: row.id, invitationId: row.invitationId })}
                        >
                          Reddet
                        </button>
                      )}
                      {row.watch && (
                        <button
                          className="mg-watch-link"
                          disabled={!online}
                          onClick={() => {
                            if (row.mode !== 'frekans') prepareLandscape()
                            send('watch', { id: row.id })
                          }}
                        >
                          <Eye size={17} />
                          İzle
                        </button>
                      )}
                      {row.join !== false && (
                        <button
                          disabled={!online}
                          className="mg-pill"
                          onClick={() => {
                            if (row.mode !== 'frekans') prepareLandscape()
                            send('join', { id: row.id, invitationId: row.invitationId })
                          }}
                        >
                          Katıl
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mg-center">
                  <span className="mg-empty-art">
                    <Art kind="classic" />
                  </span>
                  <b>{online ? 'İlk masayı sen aç' : 'Masalar yükleniyor…'}</b>
                  <p>
                    Serbest oyuna katılanlar boş koltuklara oturur.
                    <br />
                    Diğer oyuncular gelene kadar botlarla oynarsın.
                  </p>
                  <button className="mg-pill" onClick={() => choose('classic')}>
                    <Play size={14} fill="currentColor" /> Okey oyna
                  </button>
                </div>
              )}
            </section>
            <Leagues room={room} choose={choose} />
          </div>
        </>
      )}
      <Dialog
        open={!!mode || !!queue}
        onOpenChange={(v) => {
          if (!v) {
            if (queue) {
              releaseLandscape()
              send('ranked')
            }
            choose(undefined)
          }
        }}
      >
        <DialogContent className={'mg mg-dialog mg-game-sheet' + (queue ? ' mg-match-search' : '')}>
          {queue ? (
            <>
              <DialogTitle>Lig rakiplerin aranıyor</DialogTitle>
              <DialogDescription>
                {titles[queue.mode]} · {queue.count}/4 oyuncu
              </DialogDescription>
              <div className="mg-people">
                {[0, 1, 2, 3].map((i) => {
                  const p = queue.players[i]
                  return (
                    <div key={i} className={p ? 'is-seated' : 'is-pending'}>
                      <span className="mg-wait-face">
                        <Portrait person={p ?? { name: '' }} />
                      </span>
                      <b>{p?.name ?? 'Aranıyor'}</b>
                    </div>
                  )
                })}
              </div>
              {queue.until && (
                <p>
                  <Clock end={queue.until} offset={room.offset} minutes />
                  {queue.mixedLeague
                    ? 'Süre dolunca botlar masayı tamamlar. Galibiyet 2 üyeyle +4, 3 üyeyle +8, 4 üyeyle +12. Üyeye yenilirsen −4. Bot kazanırsa veya tek kalırsan puanın değişmez.'
                    : 'Dört kişi olunca lig maçı başlar. Süre dolarsa botlarla puansız oynarsın.'}
                </p>
              )}
              <button
                className="mg-pill"
                onClick={() => {
                  releaseLandscape()
                  send('ranked')
                }}
              >
                Sıradan ayrıl
              </button>
            </>
          ) : (
            mode && (
              <>
                <div className={'mg-hero game-' + mode}>
                  <Waves />
                  <Art kind={mode} />
                  <DialogTitle>{titles[mode]}</DialogTitle>
                  <DialogDescription>{rules[mode]}</DialogDescription>
                </div>
                <button className="mg-pill" disabled={!online} onClick={start(mode, 'match')}>
                  <Play size={16} fill="currentColor" /> Serbest oyun
                </button>
                <small>Boş koltukları oyuncular gelene kadar botlar doldurur.</small>
                {mode !== 'frekans' &&
                  (room.member ? (
                    <LeagueEntry
                      room={room}
                      settings={getLocalizedUrl('/profile/settings')}
                      start={start(mode, 'ranked')}
                    />
                  ) : (
                    <Link href={login} className="mg-row">
                      <Trophy color="#ffcf73" />
                      <strong>
                        Lig maçı<small>Katılmak için giriş yap</small>
                      </strong>
                      <LockKeyhole size={17} />
                    </Link>
                  ))}
                {room.member ? (
                  <button className="mg-row" disabled={!online} onClick={start(mode, 'create')}>
                    <UsersRound />
                    <strong>Arkadaş masası kur</strong>
                    <ChevronRight />
                  </button>
                ) : (
                  <Link href={login} className="mg-row">
                    <UsersRound />
                    <strong>
                      Arkadaş masası kur<small>Ücretsiz üyelikle</small>
                    </strong>
                    <LockKeyhole size={17} />
                  </Link>
                )}
                {error && (
                  <p role="alert" className="mg-error">
                    {error}
                  </p>
                )}
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
