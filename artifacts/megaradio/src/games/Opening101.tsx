import { Expand, Undo2 } from 'lucide-react'
import { color, isWild, rank, type Game, type rack101 } from '../../../api-server/src/games/okey'

type Rack = NonNullable<ReturnType<typeof rack101>>

// The miniature board mirrors the public pile. Never use a suggested
// opening here: the player might still decide to keep those tiles private.
function MeldBoard({ game, inspect }: { game: Game; inspect: () => void }) {
  const { pile, wild } = game
  return (
    <button className="mg-board-101" type="button" onClick={inspect} aria-label={'Perler · ' + pile.length}>
      <span className="mg-board-title">
        Perler · {pile.length}
        {!!pile.length && <Expand size={13} />}
      </span>
      {pile.length ? (
        <span className="mg-board-groups" aria-hidden="true">
          {pile.slice(-6).map((m) => (
            <span className="mg-mini-per" key={m.tiles[0]}>
              {m.tiles.map((id, i) => {
                if (m.tiles.length > 4 && i > 0 && i < m.tiles.length - 1)
                  return i === 1 ? <span key={id}>…</span> : null
                const face = m.faces[i]
                return (
                  <b
                    key={id}
                    className={
                      'stone-' +
                      color(face) +
                      (isWild(id, wild) ? ' is-wild' : id >= 104 ? ' is-printed' : '')
                    }
                  >
                    {rank(face)}
                  </b>
                )
              })}
            </span>
          ))}
        </span>
      ) : (
        <span className="mg-felt-stamp" aria-hidden="true">
          <i>1</i>
          <i>0</i>
          <i>1</i>
        </span>
      )}
    </button>
  )
}

export function Opening101({
  game,
  rack,
  enabled,
  undo,
  open,
  collect,
  inspect,
}: {
  game: Game
  rack: Rack
  enabled: boolean
  undo: boolean
  open: (pair: boolean) => void
  collect: () => void
  inspect: () => void
}) {
  const { opening, opened, value, pairs } = rack
  function key(pair: boolean) {
    const plan = pair ? opening?.doubles : opening?.runs
    if (opened && !plan) return null
    const name = pair ? 'Çift aç' : 'Seri aç'
    const amount = pair ? pairs : value
    const target = pair ? 5 : 101
    return (
      <button
        type="button"
        aria-label={name}
        aria-description={opened ? undefined : pair ? pairs + ' / 5 çift' : value + ' / 101 per puanı'}
        disabled={!enabled || !plan}
        onClick={() => open(pair)}
      >
        <span className="mg-meld-label">
          {name}
          {!opened && (
            <strong className={amount >= target ? 'ready' : ''}>
              {amount}
              <span>/{target}</span>
            </strong>
          )}
        </span>
        {!opened && (
          <span className="mg-meld-progress" aria-hidden="true">
            {pair ? (
              [1, 2, 3, 4, 5].map((i) => <i key={i} className={pairs >= i ? 'lit' : ''} />)
            ) : (
              <i>
                <span style={{ width: Math.min(100, (100 * value) / 101) + '%' }} />
              </i>
            )}
          </span>
        )}
      </button>
    )
  }
  return (
    <>
      <MeldBoard game={game} inspect={inspect} />
      <div className="mg-open-101 mg-rack-score" role="group" aria-label="101 per işlemleri">
        {opened && (
          <div className="mg-remaining-101" aria-live="polite">
            Kalan<strong>{value}</strong>
          </div>
        )}
        {key(false)}
        {key(true)}
        {undo && (
          <button className="mg-undo-101" type="button" onClick={collect}>
            <Undo2 size={16} />
            Geri topla
          </button>
        )}
      </div>
    </>
  )
}
