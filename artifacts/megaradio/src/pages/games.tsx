import { offerUrl } from '@/lib/subscription-offers';
import { LeagueEntry } from '@/games/LeagueEntry'
import { prepareLandscape, releaseLandscape } from '@/games/landscape'
import { GameDialog as DialogContent } from '@/games/GameDialog'
import { memo, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { withAuthReturnTo } from '@/lib/safe-auth-return'
import {
  ArrowLeft,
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
import { gamePaths, gameKindFromPath } from '@workspace/seo-shared/game-paths'
import { useGameSessionTitle } from '@/games/session-head'
import { gameDetailCopy, gameLobbyCopy, buildGamesSeo } from '@workspace/seo-shared/community-page-seo-templates'
import { gamesLabel } from '@workspace/seo-shared/seo-config';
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

function Leagues({ room, choose }: { room: Room; choose?: (mode: Kind) => void }) {
  const { language } = useTranslation()
  const lobby = gameLobbyCopy(language)
  const view = room.table ?? room.watch
  const state = room.watch ?? room.table?.state
  const playing = state ? ('mode' in state ? state.mode : 'frekans') : undefined
  const [selected, setMode] = useState<Mode>('classic')
  const mode = playing && playing !== 'frekans' ? playing : selected
  const [scores, showScores] = useState(false)
  const showTable = !!view && (scores || playing === 'frekans')
  const [scope, setScope] = useState<Scope>('world')
  const { league } = room
  const list = useMemo(
    () => (league && !showTable ? leaderboard(league, mode, scope) : []),
    [league, mode, scope, showTable],
  )
  const month = useMemo(
    () =>
      new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
        league?.month ? new Date(league.month + '-01T00:00:00Z') : new Date(),
      ),
    [league?.month, language],
  )
  return (
    <section className="mg-pane mg-league">
      <Waves />
      <header>
        <Trophy color="#ffce72" size={23} />
        <h2>{showTable ? 'Masa puanları' : playing ? titles[mode] + ' ligi' : lobby.leagues}</h2>
        <small>{showTable ? state?.round + '. el' : month}</small>
      </header>
      {!view && (
        <div className="mg-tabs">
          {(['classic', '101', 'canak'] as const).map((m) => (
            <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
              {lobby.names[m]}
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
              {[lobby.world, lobby.country, lobby.friends][i]}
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
        <StandingRows key={mode + scope} list={list} me={league?.me} />
      ) : (
        <div className="mg-center">
          <Crown size={30} color="#f4c161" />
          <b>
            {!room.online || !league
              ? lobby.waiting
              : !room.member && scope !== 'world'
                ? lobby.signIn
                : lobby.lead}
          </b>
          {choose ? (
            <button className="mg-link" onClick={() => choose(mode)}>
              {lobby.joinLeague} <ArrowRight size={16} />
            </button>
          ) : (
            <small>
              {scope === 'world'
                ? 'İlk puanlı el tamamlandığında sıralama burada görünecek.'
                : 'Bu listede henüz puan yok.'}
            </small>
          )}
        </div>
      )}
    </section>
  )
}

// The league stays mounted below the table. Deals, chat and mic updates
// should not rebuild a season's worth of rows or fetch off-screen avatars.
const pageSize = 10
const StandingRows = memo(function StandingRows({
  list,
  me,
}: {
  list: ReturnType<typeof leaderboard>
  me?: string
}) {
  const [limit, setLimit] = useState(pageSize)
  const personalIndex = me ? list.findIndex(({ person }) => person.id === me) : -1
  const mine = personalIndex >= pageSize ? list[personalIndex] : undefined
  return (
    <>
      <ol
        tabIndex={0}
        aria-label="Lig sıralaması"
        onScroll={({ currentTarget: node }) => {
          if (limit < list.length && node.scrollHeight - node.clientHeight - node.scrollTop < 200)
            setLimit(limit + pageSize)
        }}
      >
        {list.slice(0, limit).map(({ person, score, rank }, index) => (
          <li
            className={person.id === me ? 'mg-row mg-own-score' : 'mg-row'}
            key={person.id}
            aria-posinset={index + 1}
            aria-setsize={list.length}
          >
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
      {mine && (
        <div className="mg-row mg-own-score">
          <b>#{mine.rank}</b>
          <Portrait person={mine.person} />
          <strong>Sen</strong>
          <b>{mine.score.points} puan</b>
        </div>
      )}
    </>
  )
})

export default function GamesPage() {
  const { t, language } = useTranslation()
  const { getLocalizedUrl, englishPath } = useSeoRouting()
  const [, navigate] = useLocation()
  const room = useGames()
  const lobby = gameLobbyCopy(language)
  const intro = t('games_page_seo_description', buildGamesSeo(language).description)
  const { online, table, watch, rows, error, send, queue } = room
  const view = table ?? watch
  const mode = gameKindFromPath(englishPath)
  const detail = mode && gameDetailCopy(language, mode)
  const choose = (kind: Kind) => navigate(getLocalizedUrl(gamePaths[kind]))
  const state = watch ?? table?.state
  const playing = state ? ('mode' in state ? state.mode : 'frekans') : undefined
  useGameSessionTitle(playing && lobby.names[playing])
  const login = withAuthReturnTo(getLocalizedUrl('/login'), getLocalizedUrl(mode ? gamePaths[mode] : '/games'))
  const status = online ? lobby.online : error ? lobby.offline : lobby.connecting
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
    <div className="mg mg-page container" lang={view ? "tr" : language}>
      {view ? (
        <PremiumOffer.Provider
          value={
            ('self' in view ? view.premium : view.people[0]?.premium) ? null : offerUrl(language)
          }
        >
          <TableStage key={view.id} room={room} view={view} league={<Leagues room={room} />} />
        </PremiumOffer.Provider>
      ) : mode && detail ? (
        <>
          <Link className="mg-games-back" href={getLocalizedUrl('/games')}>
            <ArrowLeft size={18} /> {t('nav_games', gamesLabel(language))}
          </Link>
          <div className="mg-detail">
            <section className={'mg-hero game-' + mode}>
              <Waves />
              <Art kind={mode} />
              <h1>{detail.name}</h1>
              <p>{detail.rule}</p>
              <p>{detail.tip}</p>
            </section>
            <div className="mg-game-sheet mg-choices">
              <button className="mg-pill mg-play-now" disabled={!online} onClick={start(mode, 'match')}>
                <img width={32} height={32} src="/icons/playing-section/play.svg" alt="" />
                {lobby.casual}
                <span className={online ? 'live' : ''}>{status}</span>
              </button>
              <small>{lobby.bots}</small>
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
                      {lobby.league}<small>{lobby.login}</small>
                    </strong>
                    <LockKeyhole size={17} />
                  </Link>
                ))}
              {room.member ? (
                <button className="mg-row" disabled={!online} onClick={start(mode, 'create')}>
                  <UsersRound />
                  <strong>{lobby.create}</strong>
                  <ChevronRight />
                </button>
              ) : (
                <Link href={login} className="mg-row">
                  <UsersRound />
                  <strong>
                    {lobby.create}<small>{lobby.free}</small>
                  </strong>
                  <LockKeyhole size={17} />
                </Link>
              )}
              {error && (
                <p role="alert" className="mg-error">
                  {error}{' '}
                  {!online && <button onClick={room.reconnect}><RotateCw size={17} /> {lobby.retry}</button>}
                </p>
              )}
            </div>
          </div>
          <nav className="mg-related" aria-label={t('nav_games', gamesLabel(language))}>
            {kinds.filter(k => k !== mode).map(k => (
              <Link key={k} className="mg-row" href={getLocalizedUrl(gamePaths[k])}>
                <span className={'mg-thumb game-' + k}><Art kind={k} /></span>
                <strong>{lobby.names[k]}</strong>
                <ChevronRight size={18} />
              </Link>
            ))}
          </nav>
        </>
      ) : (
        <>
          <div className="mg-heading">
            <h1>{t('nav_games', gamesLabel(language))}</h1>
            <span className={'mg-status ' + (online ? 'live' : '')}>{status}</span>
          </div>
          <p style={{ marginBlock: "-8px 18px" }} dir="auto">{intro}</p>
          {error && (
            <p role="alert" className="mg-error">
              {error}{' '}
              {!online && (
                <button onClick={room.reconnect}>
                  <RotateCw size={17} /> {lobby.retry}
                </button>
              )}
            </p>
          )}
          <div className="mg-gallery">
            {kinds.map((k) => (
              <Link key={k} className={'mg-poster game-' + k} href={getLocalizedUrl(gamePaths[k])}>
                <Waves />
                <Art kind={k} />
                <span className="mg-poster-foot">
                  <strong>{lobby.names[k]}</strong>
                  <span>
                    <ArrowRight size={19} />
                  </span>
                </span>
              </Link>
            ))}
          </div>
          <div className="mg-columns" data-nosnippet="">
            <section className="mg-pane">
              <header>
                <UsersRound color="#ff5ca7" size={23} />
                <h2>{lobby.openTables}</h2>
                <small>{rows.length}{language === 'tr' ? ' masa' : ''}</small>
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
                        {lobby.names[row.mode]}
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
                          {lobby.watch}
                        </button>
                      )}
                      {row.join !== false && (
                        <button
                          disabled={!online}
                          className="mg-pill"
                          onClick={() => {
                            if (row.inProgress && row.mode !== 'frekans') prepareLandscape()
                            send('join', { id: row.id, invitationId: row.invitationId })
                          }}
                        >
                          {lobby.join}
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
                  <b>{online ? lobby.firstTable : lobby.loading}</b>
                  <p>{lobby.bots}</p>
                  <button className="mg-pill" onClick={() => choose('classic')}>
                    <Play size={14} fill="currentColor" /> {lobby.play}
                  </button>
                </div>
              )}
            </section>
            <Leagues room={room} choose={choose} />
          </div>
        </>
      )}
      <Dialog
        open={!!queue}
        onOpenChange={(v) => {
          if (!v) {
            if (queue) {
              releaseLandscape()
              send('ranked')
            }
          }
        }}
      >
        <DialogContent className={'mg mg-dialog mg-game-sheet' + (queue ? ' mg-match-search' : '')}>
          {queue ? (
            <>
              <DialogTitle>Rakip aranıyor</DialogTitle>
              <DialogDescription>
                {lobby.names[queue.mode]} · {queue.count}/4 oyuncu hazır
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
                  Süre dolunca boş yerlere botlar oturur.
                </p>
              )}
              {queue.instantStart && (
                <button
                  className="mg-pill"
                  disabled={!online}
                  onClick={() => {
                    prepareLandscape()
                    send('startNow', { mode: queue.mode })
                  }}
                >
                  <Play fill="currentColor" size={17} /> Botlarla başlat
                </button>
              )}
              <button
                className="mg-cancel-search"
                onClick={() => {
                  releaseLandscape()
                  send('ranked')
                }}
              >
                Aramayı iptal et
              </button>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
