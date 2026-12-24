import { ServerResponse, type IncomingMessage } from 'node:http'
import type { RequestHandler, Request, Response } from 'express'

export function isGameWebOrigin(origin: string, production = process.env.NODE_ENV === 'production') {
  return (
    origin === 'https://themegaradio.com' ||
    origin === 'https://www.themegaradio.com' ||
    (!production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
  )
}

// Browser sockets opt into the existing signed web session. Native clients still
// use their bearer tokens. Never infer identity from a client-supplied user id.
const readers = new WeakMap<IncomingMessage, () => Promise<string>>()
export function registerGameSession(request: IncomingMessage, middleware: RequestHandler) {
  const origin = request.headers.origin
  if (!origin || !request.headers.cookie) return
  if (!isGameWebOrigin(origin)) return
  const req = request as Request
  readers.set(request, async () => {
    await new Promise<void>((resolve, reject) => {
      const done = (error?: unknown) => (error ? reject(error) : resolve())
      if (req.session) req.session.reload(done)
      else middleware(req, new ServerResponse(request) as Response, done)
    })
    const session = req.session as { user?: { userId?: string }; userId?: string }
    const id = session?.user?.userId || session?.userId
    if (!id) throw Error('Authentication required')
    return id
  })
}
export function gameSessionReader(request: IncomingMessage) {
  const read = readers.get(request)
  if (!read) throw Error('Web session unavailable')
  return read
}
