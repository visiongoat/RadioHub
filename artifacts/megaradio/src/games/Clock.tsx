import { useEffect, useState } from 'react'
import { Timer } from 'lucide-react'

export function Clock({
  end,
  offset,
  seconds,
  minutes,
}: {
  end: number
  offset: number
  seconds?: number
  minutes?: boolean
}) {
  const deadline = end - offset
  const [, refresh] = useState(0)
  useEffect(() => {
    let timer: number
    function tick() {
      clearTimeout(timer)
      refresh((n) => n + 1)
      const ms = deadline - Date.now()
      if (ms > 0) timer = window.setTimeout(tick, ((ms - 1) % 1000) + 1)
    }
    tick()
    document.addEventListener('visibilitychange', tick)
    return () => {
      document.removeEventListener('visibilitychange', tick)
      clearTimeout(timer)
    }
  }, [deadline])
  const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  if (minutes)
    return (
      <b role="timer">
        {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
      </b>
    )
  if (!seconds) return <b>{remaining} sn</b>
  return (
    <b role="timer" className={'mg-clock' + (remaining <= 5 ? ' urgent' : '')}>
      <Timer size={15} aria-hidden="true" />
      {remaining} sn
      <i aria-hidden="true" style={{ transform: 'scaleX(' + Math.min(1, remaining / seconds) + ')' }} />
    </b>
  )
}
