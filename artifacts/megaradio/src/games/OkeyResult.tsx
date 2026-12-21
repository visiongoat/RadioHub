import { PremiumBadge } from './PremiumBadge'
import { useState } from 'react'
import { MegaCup, BowlHalf } from './TableArt'
import { RotateCw, ChevronLeft, Trophy } from 'lucide-react'
import { Portrait, Tile, tileLabel } from './visuals'
import { Bubble, Responses, type Reactions } from './Reactions'
import { modes, type Game } from '../../../api-server/src/games/okey'
import type { Room, Table } from './connection'

function WinningTiles({ game: g }: { game: Game }) {
  const win = g.victory!
  const pairs = win.groups.every((group) => group.kind === 'pair')
  const hasExtensions =
    win.own && win.groups.some((group) => group.tiles.some((tile) => !win.own!.includes(tile)))
  return (
    <div className="mg-winning-rack">
      <div className="mg-winning-groups">
        {win.groups.map((group, i) => (
          <div key={i}>
            {group.tiles.map((tile, k) => (
              <span key={tile} className={win.own && !win.own.includes(tile) ? 'mg-extension' : ''}>
                <Tile id={tile} wild={g.wild} />
                {tile % 52 === g.wild && tile < 104 && <small>{tileLabel(group.faces[k], -1)}</small>}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div className="mg-last-tile">
        {win.groups.length} {pairs ? 'çift' : 'per'} · Son taş
        <Tile id={win.last} wild={g.wild} />
      </div>
      {hasExtensions && <small>Soluk taşları diğer oyuncular işledi.</small>}
    </div>
  )
}

export function OkeyResult({
  table,
  game: g,
  room,
  reactions,
}: {
  table: Table
  game: Game
  room: Room
  reactions: Reactions
}) {
  const [inspect, show] = useState(false)
  const winner = g.winner ?? -1
  const mine = winner === 0
  const draw = winner < 0
  const cracked = !!g.finish?.pot
  const joker = g.finish?.joker
  const title = draw
    ? g.mode === '101'
      ? 'El tamamlandı'
      : 'Berabere'
    : mine
      ? cracked
        ? 'Çanağı kırdın!'
        : joker
          ? 'Okey vurdun!'
          : 'Kazandın!'
      : table.people[winner].name + ' kazandı'
  const standings = table.people
    .map((p, i) => ({ p, i, score: g.scores[i] }))
    .sort((a, b) => (g.mode === '101' ? 1 : -1) * (a.score - b.score))
  const finalHand = g.seriesHand === 3
  const best = standings[0]
  const hint = !finalHand
    ? (g.mode === '101' ? 'En düşük' : 'En yüksek') + ' toplam puan kazanır'
    : best.score === standings[1].score
      ? 'Seri berabere'
      : best.i === 0
        ? 'Seriyi kazandın!'
        : best.p.name + ' seriyi kazandı'
  const [reason, ...details] = g.reason.split(' · ')
  const replay = table.voted ? 'Vazgeç' : finalHand ? 'Yeni seri' : table.seated === 1 ? 'Yeni el' : 'Rövanş'
  return (
    <div className="mg-result mg-finish" role="region" aria-label="El sonucu">
      <div className={'mg-table-panel mg-summary' + (mine ? ' mg-won' : '') + (cracked ? ' mg-cracked' : '')}>
        {inspect && g.victory ? (
          <section className="mg-inspect">
            <header>
              <button className="mg-review-back" onClick={() => show(false)}>
                <ChevronLeft size={17} />
                Puana dön
              </button>
              <h2>{mine ? 'Kazanan elin' : table.people[winner].name + ' · Kazanan el'}</h2>
            </header>
            <WinningTiles game={g} />
          </section>
        ) : (
          <>
            <section className="mg-outcome">
              <div className="mg-emblem" aria-hidden="true">
                {!draw && (
                  <img
                    className="mg-result-stars"
                    src="/games/result-stars.svg"
                    alt=""
                    width={72}
                    height={72}
                  />
                )}
                {draw ? (
                  <Tile id={g.indicator} />
                ) : cracked ? (
                  <div className="mg-break">
                    {g.victory && <Tile id={g.victory.last} wild={g.wild} />}
                    <BowlHalf right={false} />
                    <BowlHalf right />
                  </div>
                ) : joker ? (
                  <Tile id={g.victory?.last ?? g.wild} wild={g.wild} />
                ) : mine ? (
                  <MegaCup />
                ) : (
                  <Portrait person={table.people[winner]} />
                )}
              </div>
              <h2 aria-live="polite" title={title}>
                {title}
              </h2>
              <p>{reason}</p>
              {table.award != null && (
                <small>
                  {table.award > 0 ? '+' : ''}
                  {table.award} lig puanı
                </small>
              )}
              {cracked ? (
                <small>+{g.finish?.pot} çanak puanı</small>
              ) : (
                details.length > 0 && <small>{details.join(' · ')}</small>
              )}
              <Responses reactions={reactions} indices={mine ? [7, 3, 2, 0] : [0, 1, 5, 6]} />
            </section>
            <section className="mg-tally" aria-label="Masa puanları">
              <header>
                <strong>{modes[g.mode]}</strong>
                <span>Seri · {g.seriesHand}/3</span>
              </header>
              {standings.map(({ p, i, score }) => (
                <div className={i === winner ? 'mg-leader' : ''} key={i}>
                  <div className="mg-face">
                    <Portrait person={p} />
                    <PremiumBadge active={p.premium} />
                  </div>
                  <strong>
                    {i === 0 ? 'Sen' : p.name}
                    {p.bot && <small>Bot</small>}
                  </strong>
                  {i === winner && <Trophy aria-label="Elin kazananı" size={15} color="#ffd78e" />}
                  {p.id && <Bubble message={reactions.messages[p.id]} />}
                  <b>{score}</b>
                </div>
              ))}
              <p className={finalHand ? 'mg-series-end' : ''}>{hint}</p>
              {g.victory && (
                <button className="mg-review" onClick={() => show(true)}>
                  <span className="mg-see-hand" aria-hidden="true" />
                  Kazanan eli incele
                </button>
              )}
            </section>
          </>
        )}
        <footer className="mg-panel-actions">
          <button onClick={() => room.send('leave')}>Masadan kalk</button>
          {table.ranked && <small>Rövanş lig dışı</small>}
          <button
            className={table.voted ? '' : 'mg-pill'}
            disabled={!room.online}
            onClick={() => room.send('again', { ready: !table.voted })}
          >
            <RotateCw size={17} aria-hidden="true" />
            {replay}
            {table.seated > 1 ? ' · ' + table.votes + '/' + table.seated : ''}
          </button>
        </footer>
      </div>
    </div>
  )
}
