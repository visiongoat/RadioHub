import { createHmac } from 'node:crypto'

// TURN REST leases, scoped to a random seat id. Never ship the shared secret.
export function relayLease(seat: string, now = Date.now()) {
  const secret = process.env.MEGA_TURN_SECRET
  const urls = process.env.MEGA_TURN_URLS?.split(',')
    .map((s) => s.trim())
    .filter((url) => /^turns?:[a-z0-9.-]+(:\d+)?(\?transport=(tcp|udp))?$/i.test(url))
  if (!secret || !urls?.length) return
  const username = Math.floor(now / 600000) * 600 + 1800 + ':' + seat
  return [{ urls, username, credential: createHmac('sha1', secret).update(username).digest('base64') }]
}

export function relaySignal(data: unknown, guest: boolean, toGuest: boolean) {
  if (!data || typeof data !== 'object' || (guest && toGuest)) return
  const { type, candidate, sdp } = data as {
    type?: string
    candidate?: { candidate?: string; sdpMid?: string; sdpMLineIndex?: number }
    sdp?: string
  }
  if (
    typeof candidate?.candidate === 'string' &&
    candidate.candidate.length < 1800 &&
    / typ relay /.test(candidate.candidate + ' ')
  ) {
    return {
      candidate: {
        candidate: candidate.candidate,
        sdpMid: typeof candidate.sdpMid === 'string' ? candidate.sdpMid.slice(0, 40) : null,
        sdpMLineIndex: 0,
      },
    }
  }
  if ((type !== 'offer' && type !== 'answer') || typeof sdp !== 'string') return
  const media = sdp.split(/^m=/m)
  if (
    media.length !== 2 ||
    !media[1].startsWith('audio ') ||
    sdp.split(/\r?\n/).some((line) => line.startsWith('a=candidate:') && !line.includes(' typ relay'))
  )
    return
  if (guest || toGuest) {
    const direction = guest ? 'recvonly' : 'sendonly'
    if (
      type !== (guest ? 'answer' : 'offer') ||
      media[1].match(/^a=(sendrecv|sendonly|recvonly|inactive)$/gm)?.join() !== 'a=' + direction
    )
      return
  }
  return { type, sdp }
}

type Ice = NonNullable<ReturnType<typeof relayLease>>
type Seat = { id: string }
type Lease = { ice?: Ice; expires: number; retry: number; pending?: boolean }
const leases = new WeakMap<Seat, Lease>()
const ttl = 900
let requests = 0

// A credential belongs to one connected seat. Never tie playing a turn to a
// provider request, and never fall back to exposing direct ICE candidates.
export function seatIce(seat: Seat, onReady?: () => void, now = Date.now()): Ice | undefined {
  const local = relayLease(seat.id, now)
  if (local) return local
  const key = process.env.MEGA_CF_TURN_ID
  const secret = process.env.MEGA_CF_TURN_TOKEN
  if (!key || !secret || !/^[a-zA-Z0-9_-]+$/.test(key)) return
  const lease = leases.get(seat) ?? { expires: 0, retry: 0 }
  if (onReady && !lease.pending && now >= lease.retry && requests < 32) {
    leases.set(seat, lease)
    lease.pending = true
    requests++
    void fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + key + '/credentials/generate-ice-servers', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl }),
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    })
      .then(async (res) => {
        if (!res.ok) throw Error()
        const { iceServers } = (await res.json()) as { iceServers: Ice }
        const ice = iceServers.flatMap(({ urls, username, credential }) => {
          if (
            !Array.isArray(urls) ||
            typeof username !== 'string' ||
            typeof credential !== 'string' ||
            !username ||
            !credential
          )
            return []
          const relays = urls.filter(
            (url) =>
              typeof url === 'string' &&
              /^turns?:turn\.cloudflare\.com:(3478|443|5349)(\?transport=(tcp|udp))?$/.test(url),
          )
          return relays.length ? [{ urls: relays, username, credential }] : []
        })
        if (!ice.length) throw Error()
        lease.ice = ice
        lease.expires = now + ttl * 1000
        lease.retry = lease.expires - 180000
        onReady()
      })
      .catch(() => {
        lease.retry = now + 15000
        console.warn('Game voice relay lease unavailable')
      })
      .finally(() => {
        lease.pending = false
        requests--
      })
  }
  return lease.expires > now ? lease.ice : undefined
}
