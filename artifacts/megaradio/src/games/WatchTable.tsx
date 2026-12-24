import { PremiumBadge } from './PremiumBadge'
import { ArrowLeft, Eye } from 'lucide-react'
import { titles, type Room, type Watch } from './connection'
import { Indicator, Portrait, SeatScore, Tile, TileStack, Vinyl } from './visuals'
import { Clock } from './Clock'

export function WatchTable({
  room,
  watch: w,
  controls,
  expanded,
}: {
  room: Room
  watch: Watch
  controls: React.ReactNode
  expanded: boolean
}) {
  const showScores = w.mode !== 'frekans' && w.scores.some((score) => score !== 0)
  const board = w.board
  return (
    <section
      className={'mg-table mg-watch game-' + w.mode + (expanded ? ' mg-full' : '')}
      aria-label="Canlı masa"
    >
      <header>
        <button onClick={() => room.send('leave')} aria-label="İzlemeyi bırak">
          <ArrowLeft />
        </button>
        <h2>{titles[w.mode]}</h2>
        <small>{w.round}. el</small>
        <span className="mg-live">
          <Eye size={16} /> İzliyorsun · {w.viewers}
        </span>
        {controls}
      </header>
      {room.error && (
        <p role="alert" className="mg-error">
          {room.error}
        </p>
      )}
      <div className="mg-seats">
        {[3, 2, 1].map((i) => {
          const p = w.people[i]
          return (
            <div key={i} className={w.turn === i && w.winner === null ? 'current' : ''}>
              <div className="mg-face">
                <Portrait person={p} />
                {showScores && <SeatScore score={w.scores[i]} />}
                <PremiumBadge active={p.premium} />
              </div>
              <div>
                <b>
                  {p.name}
                  {p.bot && ' · Bot'}
                </b>
                <small>
                  {p.count} {w.mode === 'frekans' ? 'kart' : 'taş'}
                </small>
              </div>
            </div>
          )
        })}
      </div>
      {'lanes' in board ? (
        <div className="mg-lanes">
          {board.lanes.map((card, i) => (
            <button disabled key={i}>
              <Vinyl card={card} />
              FM {i + 1}
            </button>
          ))}
        </div>
      ) : (
        <div className="mg-felt">
          {board.discards.map((tile, i) => (
            <div key={i} className={'mg-discard pile-' + i}>
              {tile != null && (
                <span key={tile} className="mg-drop">
                  <Tile id={tile} wild={board.wild} />
                </span>
              )}
            </div>
          ))}
          <div className="mg-middle">
            <div className="mg-stock">
              <TileStack count={board.stock} hundred={w.mode === '101'} />
            </div>
            <Indicator
              id={board.indicator ?? (board.wild % 13 === 0 ? board.wild + 12 : board.wild - 1)}
              wild={board.wild}
            />
          </div>
        </div>
      )}
      <div className={'mg-watch-seat' + (w.turn === 0 && w.winner === null ? ' current' : '')}>
        <div className="mg-face">
          <Portrait person={w.people[0]} />
          {showScores && <SeatScore score={w.scores[0]} />}
          <PremiumBadge active={w.people[0].premium} />
        </div>
        <b>
          {w.people[0].name}
          {w.people[0].bot && ' · Bot'}
        </b>
        <small>
          {w.people[0].count} {w.mode === 'frekans' ? 'kart' : 'taş'}
        </small>
      </div>
      <div className="mg-turn">
        <strong aria-live="polite">
          {w.winner === null
            ? 'Sıra · ' + w.people[w.turn].name
            : w.winner < 0
              ? 'El berabere'
              : w.people[w.winner].name + ' kazandı'}
        </strong>
        {w.until && (
          <Clock
            end={w.until}
            offset={room.offset}
            seconds={w.mode === '101' ? 30 : w.mode === 'frekans' ? undefined : 20}
          />
        )}
        {w.canSit && (
          <button className="mg-pill" onClick={() => room.send('sit')}>
            Masaya katıl
          </button>
        )}
      </div>
      {'pile' in board && board.pile.length > 0 && (
        <div className="mg-watch-melds">
          {board.pile.map((per, i) => (
            <div key={i}>
              {per.map((tile) => (
                <Tile key={tile} id={tile} wild={board.wild} />
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
