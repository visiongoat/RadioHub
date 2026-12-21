import { memo } from 'react'
// The same original artwork as Mega mobile's TileReaction and WinnerArt.
const ink = '#301e23'
const gold = '#ffb419'
const red = '#ee3946'
const blue = '#37bfff'

function Spark({ x, y }: { x: number; y: number }) {
  return (
    <path
      transform={`translate(${x},${y})`}
      fill={gold}
      stroke="#fff4b6"
      strokeWidth={0.9}
      d="M0 -5.7Q.9 -1 4.7 0Q1 1 0 5.7Q-1 1 -4.7 0Q-1 -1 0 -5.7Z"
    />
  )
}
function Drop({ x, y, angle = 0 }: { x: number; y: number; angle?: number }) {
  return (
    <g transform={`translate(${x},${y}) rotate(${angle})`}>
      <path d="M0 -5 Q6 2 2 4.2Q0 5.5 -2 4.2Q-6 2 0 -5Z" fill={blue} stroke="#e3fbff" strokeWidth={1} />
      <circle cx={-1} cy={1} r={1.2} fill="white" />
    </g>
  )
}
export const TileReaction = memo(function TileReaction({ kind, size }: { kind: number; size: number }) {
  const laughing = kind === 1
  const won = kind === 7
  const crying = kind === 6
  const hot = kind === 3
  const raised = kind === 4
  const anxious = kind === 5
  const blush = !hot && !won && !anxious && !crying
  return (
    <svg width={size} height={size} viewBox="0 0 48 48">
      {hot && (
        <path
          d="M6 38Q-1 32 6 16L10 22Q9 11 19 6L17 14Q26 10 24 1Q36 6 35 17L41 10Q51 32 42 39Z"
          fill="#ff5118"
          stroke="#ffba31"
          strokeWidth={2}
        />
      )}
      <rect x={7} y={9} width={34} height={37} rx={7} fill="#321b12" opacity={0.6} />
      <rect x={7} y={7} width={34} height={37} rx={6} fill="#b68e59" />
      <rect x={7} y={6} width={34} height={36} rx={6} fill="#efcf98" />
      <rect
        x={7.6}
        y={5.5}
        width={32.8}
        height={34.5}
        rx={5.7}
        stroke="#fffff8"
        strokeWidth={1.1}
        fill={hot ? '#ffcd8d' : '#fff4d8'}
      />
      <path d="M10 19V12Q10 8 14 8H34Q37 8 38 11L10 22Z" fill="#fff" opacity={0.6} />
      {blush && [13, 35].map((x) => <ellipse key={x} cx={x} cy={26} rx={3.7} ry={2.25} fill="#ff9081" />)}
      <g fill={ink} strokeLinecap="round" strokeLinejoin="round">
        {won ? (
          <>
            <path d="M8 16H40L38 23Q31 30 26 22L25 19H23L22 22Q17 30 10 23Z" />
            <path d="M13 21l3 -3 M29 22l4 -4" stroke="#958799" strokeWidth={1.9} />
            <path d="M13 4L19 8L24 1L29 8L35 4L33 13H15Z" fill={gold} stroke="#b8600e" strokeWidth={1.2} />
            <path d="M16 11H32" stroke="#fff99d" strokeWidth={1.4} />
            <circle cx={24} cy={8} r={1.8} fill={red} />
          </>
        ) : kind === 2 ? (
          [16.5, 31.5].map((x) => (
            <path
              key={x}
              transform={`translate(${x},20)`}
              fill={red}
              d="M0 5.4C-14 -4 -3 -10 0 -5C4 -10 13 -4 0 5.4Z"
            />
          ))
        ) : raised || anxious ? (
          <>
            {[17, 31].map((x) => (
              <g key={x}>
                <ellipse cx={x} cy={20} rx={raised ? 4.6 : 2.4} ry={raised ? 5.4 : 3.25} />
                <circle cx={x - 1} cy={18.2} r={raised ? 1.6 : 0.87} fill="white" />
              </g>
            ))}
            <path
              d={raised ? 'M12 13Q16 10 20 12M28 12Q32 10 36 13' : 'M12 15Q16 15 19 12M29 12Q32 15 36 15'}
              fill="none"
              stroke={ink}
              strokeWidth={2}
            />
          </>
        ) : hot ? (
          <>
            <path d="M12 16L21 20M36 16L27 20" fill="none" stroke={ink} strokeWidth={3.4} />
            <circle cx={18} cy={21} r={2.4} />
            <circle cx={30} cy={21} r={2.4} />
          </>
        ) : (
          <path
            stroke={ink}
            strokeWidth={3.2}
            fill="none"
            d={
              crying
                ? 'M12 21Q16 24 20 19M28 19Q32 24 36 21'
                : laughing
                  ? 'M13 16L20 20L13 23M35 16L28 20L35 23'
                  : 'M12 22Q16 13 20 22M28 22Q32 13 36 22'
            }
          />
        )}
        {raised ? (
          <ellipse cx={24} cy={31} rx={4} ry={4.9} />
        ) : anxious ? (
          <path d="M17 31Q21 27 24 30T31 29" stroke={ink} strokeWidth={3} fill="none" />
        ) : crying ? (
          <>
            <path d="M17 34Q24 19 31 34Z" stroke={ink} strokeWidth={2.4} />
            <path d="M20 34Q24 30 28 34" stroke="#fe586c" strokeWidth={2} />
            {[14, 34].map((x) => (
              <rect key={x} x={x - 2.6} y={23} width={5.2} height={16} rx={2.4} fill={blue} />
            ))}
          </>
        ) : won || hot ? (
          <>
            <path
              d="M16 28Q24 30 33 26Q30 36 21 34Q18 33 16 28Z"
              stroke={ink}
              strokeWidth={2.4}
              fill="#fff"
            />
          </>
        ) : (
          <>
            <path d={laughing ? 'M13 26H35Q33 38 24 38T13 26Z' : 'M16 26H32Q31 36 24 36T16 26Z'} />
            <path
              d={laughing ? 'M17 35Q24 29 31 35Q24 41 17 35Z' : 'M19 34Q24 29 29 34Q24 38 19 34Z'}
              fill="#ff6475"
            />
            {laughing && <path d="M17 27H31" stroke="white" strokeWidth={2.1} />}
          </>
        )}
      </g>
      {kind === 0 && (
        <>
          <Spark x={7} y={14} />
          <Spark x={41} y={28} />
        </>
      )}
      {laughing && (
        <>
          <Drop x={8} y={26} angle={42} />
          <Drop x={40} y={26} angle={-42} />
        </>
      )}
      {anxious && <Drop x={38} y={12} angle={-12} />}
      {won && <Spark x={40} y={19} />}
    </svg>
  )
})

export function MegaCup() {
  return (
    <svg width={110} height={96} viewBox="0 0 110 96">
      <defs>
        <linearGradient id="okGold" x1="0%" y1="0%" x2="100%" y2="12%">
          <stop offset="0" stopColor="#b2671f" />
          <stop offset="0.14" stopColor="#ffcf60" />
          <stop offset="0.27" stopColor="#fff5c3" />
          <stop offset="0.53" stopColor="#ffd571" />
          <stop offset="0.77" stopColor="#da8e25" />
          <stop offset="0.94" stopColor="#ffce55" />
          <stop offset="1" stopColor="#fff5ba" />
        </linearGradient>
        <linearGradient id="okBronze" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0" stopColor="#ffdf91" />
          <stop offset="0.5" stopColor="#e9a43e" />
          <stop offset="1" stopColor="#875022" />
        </linearGradient>
      </defs>
      <ellipse cx="55" cy="90" rx="33" ry="3" fill="#fdaf31" opacity="0.12" />
      <path
        d="M30 14H11Q10 41 38 44 M80 14H99Q100 41 72 44"
        fill="none"
        stroke="url(#okBronze)"
        strokeWidth="5.6"
        strokeLinejoin="round"
      />
      <path
        d="M30 12H10Q10 39 38 42 M80 12H100Q100 39 72 42"
        fill="none"
        stroke="#fff1b3"
        strokeWidth="1.25"
      />
      <path d="M47 54H63Q57 69 75 74H35Q53 69 47 54Z" fill="url(#okGold)" />
      <path
        d="M25 7H85Q84 54 55 60Q26 54 25 7Z"
        fill="url(#okGold)"
        stroke="url(#okBronze)"
        strokeWidth="1"
      />
      <path d="M25 7H85L84 13Q55 17 26 13Z" fill="#af6414" opacity="0.4" />
      <rect x="22" y="4" width="66" height="7" rx="3" fill="url(#okGold)" stroke="#ffedb5" strokeWidth="1" />
      <circle cx="55" cy="32" r="15" fill="#bb7227" stroke="#fff0a5" strokeWidth="1.3" />
      <circle cx="55" cy="32" r="13.2" fill="#4a2616" />
      <rect x="45" y="57" width="20" height="4" rx="2" fill="url(#okGold)" />
      <rect x="34" y="72" width="42" height="5" rx="2.5" fill="url(#okGold)" />
      <path d="M34 77H76L81 88H29Z" fill="#261b19" stroke="#91572d" />
      <rect x="42" y="79" width="26" height="6" rx="1" fill="url(#okGold)" />
      <rect x="27" y="87" width="56" height="3" rx="1.5" fill="url(#okGold)" />
      <g color="#ffe09a">
        <MegaNote x={40} y={17} size={30} />
      </g>
    </svg>
  )
}

// Both halves of the mobile FinishImpact bowl, separated on impact.
export function BowlHalf({ right }: { right: boolean }) {
  const glaze = right ? 'jadeRight' : 'jadeLeft'
  const gold = right ? 'trimRight' : 'trimLeft'
  const edge = right ? 'L95 39 85 51 98 62 87 76 90 84' : 'L85 39 95 51 82 62 93 76 90 84'
  return (
    <svg width={180} height={90} viewBox="0 0 180 90" className="mg-shard" aria-hidden="true">
      <defs>
        <linearGradient id={glaze} x1="0%" y1="0%" x2="95%" y2="55%">
          <stop offset="0" stopColor="#0c4546" />
          <stop offset="0.22" stopColor="#176e6e" />
          <stop offset="0.47" stopColor="#56d4b8" />
          <stop offset="0.56" stopColor="#2da698" />
          <stop offset="0.83" stopColor="#08706c" />
          <stop offset="1" stopColor="#063438" />
        </linearGradient>
        <linearGradient id={gold} x1="0%" y1="0%" x2="100%" y2="15%">
          <stop offset="0" stopColor="#bd7327" />
          <stop offset="0.17" stopColor="#ffdc74" />
          <stop offset="0.4" stopColor="#fff8d5" />
          <stop offset="0.62" stopColor="#ffcf62" />
          <stop offset="1" stopColor="#b05c14" />
        </linearGradient>
      </defs>
      <g transform={right ? 'translate(180,0) scale(-1,1)' : undefined}>
        <path d="M90 5Q6 5 5 19Q5 33 90 33Z" fill="#072428" stroke={`url(#${gold})`} strokeWidth={4} />
        <path d="M10 19 Q42 4 90 14V30Q17 30 10 19" fill="#164b49" />
        <path
          d={`M5 19Q6 32 90 32${edge}H54L51 75Q10 60 5 19Z`}
          fill={`url(#${glaze})`}
          stroke="#ffcc72"
          strokeWidth={1.6}
        />
        <path d="M5 19Q9 32 90 32M51 75Q67 79 90 78" stroke={`url(#${gold})`} strokeWidth={5} fill="none" />
        <path d="M12 32 Q36 42 86 41 M26 55 Q55 65 84 65" stroke="#ffe8a6" strokeWidth={1.4} fill="none" />
        <path
          d="M22 39L30 48 27 50 21 43Z M41 42L50 51 45 56 36 48Z M66 45L75 53 68 60 58 51Z"
          fill={`url(#${gold})`}
        />
        <path d="M53 82Q70 86 90 85" stroke={`url(#${gold})`} strokeWidth={4} fill="none" />
      </g>
    </svg>
  )
}

export function MegaNote({ x, y, size = 24 }: { x?: number; y?: number; size?: number }) {
  return (
    <svg x={x} y={y} width={size} height={size} aria-hidden="true" viewBox="9 9 32 32">
      <path
        d="M36.3879 22.0842C36.1173 20.9412 36.2516 19.6863 36.1812 18.4648C36.1482 17.8686 36.0998 17.2116 35.8071 16.6271C35.6288 16.2404 35.3058 15.9384 34.9071 15.7855C34.5084 15.6326 34.0655 15.6409 33.6729 15.8087C33.1149 16.0317 32.626 16.6306 32.3501 17.0275C32.0168 17.5161 31.7092 18.0216 31.4284 18.5419C30.8856 19.5247 30.3943 20.4895 29.8794 21.3896C29.7134 21.6629 29.5502 21.9479 29.3772 22.2151C29.126 18.6457 30.3337 12.0469 26.1485 11.0411C25.1799 10.8254 24.4318 11.4916 24.0281 12.2587C23.6093 13.0685 23.2617 13.9129 22.9891 14.7825C22.2943 16.9091 21.746 19.0804 21.3478 21.2813C20.9408 23.5266 20.6634 25.5459 19.9823 29.8892C17.7436 28.9149 14.9482 28.1137 12.7666 30.1746C9.01483 33.7189 11.6448 38.5514 16.8455 37.9487C21.194 37.4449 22.703 31.6132 22.703 31.6132H22.7018C23.2808 28.8111 23.7096 24.6205 24.2357 21.5125C24.5881 19.4312 25.1563 17.7109 25.8204 15.7201C25.9077 15.4634 25.9999 15.193 26.0978 14.9264C26.6908 17.0824 26.2942 21.8095 26.6843 23.44C26.9816 25.5344 28.8836 26.6228 30.5917 25.0446C31.3211 24.335 31.7721 23.4935 32.2227 22.6775C32.8576 21.5086 33.3623 20.3164 33.9682 19.1969C34.2313 21.093 34.5584 23.7747 36.6305 23.4666C37.8719 23.0925 38.5154 21.8042 39 20.7423C38.5842 21.0283 36.7363 22.4744 36.3873 22.0842"
        fill="currentColor"
      />
    </svg>
  )
}
