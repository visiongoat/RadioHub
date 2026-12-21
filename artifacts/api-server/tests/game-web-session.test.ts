import test from 'node:test'
import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import type { RequestHandler } from 'express'
import { registerGameSession, gameSessionReader } from '../src/games/webSession'

test('only trusted browser origins with a signed session can obtain game identity', async () => {
  const middleware: RequestHandler = (req, _res, next) => {
    Object.assign(req, {
      session: { user: { userId: 'member' }, reload: (done: (e: Error) => void) => done(Error('Expired')) },
    })
    next()
  }
  const request = (origin?: string, cookie?: string) => ({ headers: { cookie, origin } }) as IncomingMessage
  for (const req of [
    request(undefined, 'sid=example'),
    request('https://themegaradio.com'),
    request('https://other.invalid', 'sid=example'),
  ]) {
    registerGameSession(req, middleware)
    assert.throws(() => gameSessionReader(req))
  }
  const req = request('https://themegaradio.com', 'sid=example')
  registerGameSession(req, middleware)
  const read = gameSessionReader(req)
  assert.equal(await read(), 'member')
  await assert.rejects(read(), /Expired/)
})
