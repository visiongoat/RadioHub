import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { TableVoice } from '../src/games/TableVoice'
import { deal } from '../../api-server/src/games/okey'
import type { Room, SideEvent, Table } from '../src/games/connection'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('listens without requesting a mic and handles a speaker offer before the seat update commits', async () => {
  const receive = vi.fn()
  const answer = { type: 'answer', sdp: 'audio' }
  const transceiver = { direction: '' }
  class Peer {
    close() {}
    setRemoteDescription = receive
    getTransceivers = () => [transceiver]
    createAnswer = () => answer
    localDescription = answer
    setLocalDescription() {}
  }
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('RTCPeerConnection', Peer)
  let signal!: (event: SideEvent) => void
  const send = vi.fn()
  const room = {
    online: true,
    member: false,
    send,
    subscribe(fn: typeof signal) {
      signal = fn
      return () => {}
    },
  } as unknown as Room
  const table = {
    id: 't',
    ice: [{ urls: 'turn:example.invalid' }],
    state: deal('classic'),
    people: [
      { name: 'Ada', id: 'a', guest: true },
      { name: 'Ege', id: 'e', ready: true, mic: true },
    ],
  } as Table
  const voice = (view: Table) => <TableVoice room={room} view={view} mutedSeats={new Set()} />
  const { rerender } = render(voice(table))
  expect(send).toHaveBeenCalledWith('audio', { ready: true, mic: false })
  const offer = { type: 'offer' as const, sdp: 'audio' }
  act(() => {
    signal({ type: 'rtc', from: 'e', table: 'other', signal: offer })
    signal({ type: 'rtc', from: 'e', table: 't', signal: offer })
  })
  expect(receive).not.toHaveBeenCalled()
  const listening = { ...table, people: [{ ...table.people[0], ready: true }, table.people[1]] }
  rerender(voice(listening))
  await waitFor(() => expect(send).toHaveBeenCalledWith('rtc', { to: 'e', signal: answer }))
  expect(receive).toHaveBeenCalledTimes(1)
  expect(transceiver.direction).toBe('recvonly')
  fireEvent.click(screen.getByRole('button', { name: 'Masa sesini kapat' }))
  expect(send).toHaveBeenLastCalledWith('audio', { ready: false, mic: false })
  send.mockClear()
  rerender(voice(table))
  expect(send).not.toHaveBeenCalled()
})

it('isolates a failed speaker and restores the local radio without changing microphone state', async () => {
  const { tableRadioMix } = await import('../src/games/tableRadioMix')
  const { voiceIndicators } = await import('../src/games/voiceMeter')
  const indicators = voiceIndicators()
  const peers: Peer[] = []
  class Peer {
    constructor() {
      peers.push(this)
    }
    close = vi.fn()
    connectionState = 'connected'
    onconnectionstatechange?: () => void
  }
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('RTCPeerConnection', Peer)
  const send = vi.fn()
  const room = { online: true, member: true, send, subscribe: () => () => {} } as unknown as Room
  const view = {
    id: 't',
    ice: [{ urls: 'turn:example.invalid' }],
    state: deal('classic'),
    people: ['z', 'b', 'c', 'd'].map((id) => ({ name: id, id, ready: true, mic: id !== 'z' })),
  } as Table
  const renderVoice = (muted: string[]) => (
    <TableVoice room={room} view={view} indicators={indicators} mutedSeats={new Set(muted)} />
  )
  vi.useFakeTimers()
  try {
    const { rerender, unmount } = render(renderVoice(['b']))
    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms)
      })
    advance(100)
    expect(tableRadioMix.gain()).toBe(0.32)
    act(() => indicators.set('b', true))
    advance(100)
    expect(tableRadioMix.gain()).toBe(0.32)
    act(() => indicators.set('d', true))
    advance(100)
    expect(tableRadioMix.gain()).toBe(0.075)
    expect(peers).toHaveLength(3)
    send.mockClear()
    peers[0].connectionState = 'failed'
    act(() => peers[0].onconnectionstatechange?.())
    expect(peers[0].close).toHaveBeenCalledOnce()
    expect(peers[1].close).not.toHaveBeenCalled()
    expect(peers[2].close).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
    rerender(renderVoice(['b', 'c', 'd']))
    advance(1000)
    expect(tableRadioMix.gain()).toBe(1)
    rerender(renderVoice([]))
    advance(100)
    expect(tableRadioMix.gain()).toBe(0.075)
    unmount()
    advance(1000)
    expect(tableRadioMix.gain()).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})
