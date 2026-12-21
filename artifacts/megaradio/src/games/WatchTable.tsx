import { ArrowLeft, Eye } from 'lucide-react'
import { titles, type Room, type Watch } from './connection'
import { Portrait, Tile, Vinyl } from './visuals'
import { Clock } from './Clock'

export function WatchTable({ room, watch: w }: { room: Room; watch: Watch }) {
  const board = w.board
  return (
    <section className={'mg-table mg-watch game-' + w.mode} aria-label="Canlı masa">
      <header>
        <button onClick={() => room.send('leave')} aria-label="İzlemeyi bırak">
          <ArrowLeft />
        </button>
        <h2>{titles[w.mode]}</h2>
        <small>{w.round}. el</small>
        <span className="mg-live">
          <Eye size={16} /> İzliyorsun · {w.viewers}
        </span>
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
              <Portrait person={p} />
              <div>
                <b>{p.name}</b>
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
              <span className="mg-stone">{board.stock}</span>
            </div>
            <div>
              <Tile id={board.wild} wild={board.wild} />
              <small>Okey</small>
            </div>
          </div>
        </div>
      )}
      <div className={'mg-watch-seat' + (w.turn === 0 && w.winner === null ? ' current' : '')}>
        <Portrait person={w.people[0]} />
        <b>{w.people[0].name}</b>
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
        {w.until && <Clock end={w.until} offset={room.offset} />}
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
