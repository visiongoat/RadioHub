import type { IncomingMessage } from 'node:http'
import { isIP } from 'node:net'
import { ipKeyGenerator } from 'express-rate-limit'
import { isGameWebOrigin } from './webSession'

// Do not let game upgrades take the entire TCP budget. Clients in discovery,
// spectators and unauthenticated sockets also use this budget.
export const gameConnectionLimit = (maximum: number) => Math.max(1, Math.floor(maximum * 0.75))

function clientKey(request: IncomingMessage, behindProxy: boolean) {
  // Same one-hop trust boundary as the HTTP API. Never use a caller's first XFF hop.
  const header = request.headers['x-forwarded-for']
  const forwarded = behindProxy && typeof header === 'string' ? header.split(',').at(-1)?.trim() : undefined
  const ip = forwarded && isIP(forwarded) ? forwarded : request.socket.remoteAddress || 'unknown'
  return ipKeyGenerator(ip.startsWith('::ffff:') ? ip.slice(7) : ip)
}

export function createGameAdmission(maximum: number, production = process.env.NODE_ENV === 'production') {
  const limit = gameConnectionLimit(maximum)
  const attempts = new Map<string, number>()
  let reset = 0
  function check(request: IncomingMessage, connected: number, now = Date.now()) {
    // Native clients omit Origin or derive it from their API URL. Neither case
    // enables cookie authentication. registerGameSession checks web origins again.
    const origin = request.headers.origin
    if (
      origin !== undefined &&
      origin !== 'https://api.themegaradio.com' &&
      !isGameWebOrigin(origin, production)
    )
      return 403
    if (connected >= limit) return 503
    if (now >= reset) {
      attempts.clear()
      reset = now + 10_000
    }
    const key = clientKey(request, production)
    const previous = attempts.get(key) ?? 0
    if (previous >= 60) return 429
    if (!previous && attempts.size >= 16_384) return 503
    attempts.set(key, previous + 1)
    return 0
  }
  return { check, limit }
}
