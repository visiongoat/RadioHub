import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { test } from 'node:test'
import { createGameAdmission } from '../src/games/admission'
import { isGameWebOrigin } from '../src/games/webSession'

function request(origin?: string, forwarded?: string) {
  return {
    headers: { origin, 'x-forwarded-for': forwarded },
    socket: { remoteAddress: '127.0.0.1' },
  } as IncomingMessage
}

test('game sockets allow native and official web clients without expanding signed-cookie access', () => {
  const gate = createGameAdmission(4096, true)
  for (const origin of [
    undefined,
    'https://api.themegaradio.com',
    'https://themegaradio.com',
    'https://www.themegaradio.com',
  ])
    assert.equal(gate.check(request(origin), 0), 0)
  assert.equal(isGameWebOrigin('https://api.themegaradio.com', true), false)
  for (const origin of [
    'null',
    '',
    'https://themegaradio.com.example.org',
    'http://localhost:8082',
    'http://themegaradio.com',
  ])
    assert.equal(gate.check(request(origin), 0), 403)
  assert.equal(createGameAdmission(300, false).check(request('http://127.0.0.1:8082'), 0), 0)
})

test('the game ceiling leaves TCP capacity for login, radio and health', () => {
  const gate = createGameAdmission(4096, true)
  assert.equal(gate.limit, 3072)
  assert.equal(gate.check(request(), 3071), 0)
  assert.equal(gate.check(request(), 3072), 503)
})

test('upgrade bursts count by the closest hop and expire without limiting existing games', () => {
  const gate = createGameAdmission(300, true)
  for (let i = 0; i < 60; i++)
    assert.equal(gate.check(request(undefined, '192.0.2.' + i + ', 203.0.113.1'), 5, 0), 0)
  assert.equal(gate.check(request(undefined, '203.0.113.1'), 5, 9999), 429)
  assert.equal(gate.check(request(undefined, '203.0.113.2'), 5, 9999), 0)
  assert.equal(gate.check(request(undefined, '203.0.113.1'), 5, 10000), 0)
  for (let i = 0; i < 60; i++) assert.equal(gate.check(request(undefined, '2001:db8:0:1::' + i), 5, 11000), 0)
  assert.equal(gate.check(request(undefined, '2001:db8:0:2::1'), 5, 11000), 429)
})
