import { useEffect, useState } from 'react'
export function Clock({ end, offset }: { end: number; offset: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  return <b>{Math.max(0, Math.ceil((end - offset - now) / 1000))} sn</b>
}
