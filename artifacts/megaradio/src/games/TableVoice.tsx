import { useTableRadioMix } from './useTableRadioMix'
import { watchVoice, voiceIndicators, type VoiceIndicators } from './voiceMeter'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { LockKeyhole, Headphones, Mic, MicOff, VolumeX } from 'lucide-react'
import type { Person, Room, Send, SideEvent, Table, Watch } from './connection'

const AuthModal = lazy(() => import('@/components/auth/auth-modal'))

type Link = {
  unwatch?: () => void
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  sender?: RTCRtpSender
  offer: boolean
  pending: RTCIceCandidateInit[]
}
type VoiceSignal = Extract<SideEvent, { type: 'rtc' }>
function audioLinks(
  send: Send,
  fail: (message: string) => void,
  blocked: (ids: ReadonlySet<string>) => void,
  indicators?: VoiceIndicators,
) {
  const links = new Map<string, Link>()
  // A fast peer can answer the socket update before React commits the new
  // roster. Keep only the short burst for that render, within this table.
  let early: { event: VoiceSignal; time: number }[] = []
  let stream: MediaStream | undefined
  let localId = ''
  let measured: Link | undefined
  let stopMeter: (() => void) | undefined
  function meter() {
    const next = stream && [...links.values()].find((link) => link.sender)
    if (next === measured) return
    stopMeter?.()
    measured = next
    if (indicators && next?.sender)
      stopMeter = watchVoice(next.sender, (active) => indicators.set(localId, active), next.pc, true)
  }
  let muted: ReadonlySet<string> = new Set()
  // Safari can require a second user gesture after the remote track arrives.
  // Keep the connection and let the listener resume without rejoining the table.
  const paused = new Set<string>()
  function play(id: string, el: HTMLAudioElement) {
    const source = el.srcObject
    if (!source || el.muted) return
    void el
      .play()
      .then(() => {
        if (source === el.srcObject && paused.delete(id)) blocked(new Set(paused))
      })
      .catch(() => {
        if (source !== el.srcObject || !el.paused || el.muted) return
        paused.add(id)
        blocked(new Set(paused))
      })
  }
  function close(id: string) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    link.unwatch?.()
    link.pc.close()
    meter()
    if (paused.delete(id)) blocked(new Set(paused))
    link.audio.srcObject = null
    link.audio.remove()
  }
  function connect(id: string, ice: RTCIceServer[], offer: boolean, guest: boolean) {
    // Use the same relay-only signaling contract as the native table.
    const pc = new RTCPeerConnection({ iceServers: ice, iceTransportPolicy: 'relay' })
    const audio = document.createElement('audio')
    audio.setAttribute('playsinline', '')
    audio.muted = muted.has(id)
    document.body.appendChild(audio)
    const link: Link = { pc, audio, offer, pending: [] }
    links.set(id, link)
    const emit = (signal: unknown) => {
      if (links.get(id) === link) send('rtc', { to: id, signal })
    }
    const failed = () => {
      if (links.get(id) !== link) return
      close(id)
      fail('Bir oyuncunun ses bağlantısı kesildi.')
    }
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) emit({ candidate: candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') failed()
    }
    pc.ontrack = ({ track, receiver }) => {
      if (guest || track.kind !== 'audio' || links.get(id) !== link) return
      link.unwatch?.()
      if (indicators) link.unwatch = watchVoice(receiver, (active) => indicators.set(id, active), pc)
      track.onunmute = () => {
        if (links.get(id) === link && audio.paused) play(id, audio)
      }
      audio.srcObject = new MediaStream([track])
      play(id, audio)
    }
    if (offer) {
      link.sender = pc.addTransceiver('audio', { direction: guest ? 'sendonly' : 'sendrecv' }).sender
      if (stream) void link.sender.replaceTrack(stream.getAudioTracks()[0]).catch(failed)
      void pc
        .createOffer()
        .then((o) => pc.setLocalDescription(o))
        .then(() => emit(pc.localDescription))
        .catch(failed)
    }
  }
  async function signal(event: VoiceSignal, listenOnly: boolean) {
    const { from, signal } = event
    const link = links.get(from)
    if (!link) {
      if (early.length >= 24) early.shift()
      early.push({ event, time: performance.now() })
      return
    }
    const { pc, pending } = link
    try {
      if ('candidate' in signal) {
        if (!pc.remoteDescription) pending.push(signal.candidate)
        else await pc.addIceCandidate(signal.candidate)
        return
      }
      if (signal.type !== (link.offer ? 'answer' : 'offer')) return
      await pc.setRemoteDescription(signal)
      while (pending.length) await pc.addIceCandidate(pending.shift())
      if (signal.type === 'offer') {
        const t = pc.getTransceivers()[0]
        t.direction = listenOnly ? 'recvonly' : 'sendrecv'
        if (!listenOnly) {
          link.sender = t.sender
          meter()
          if (stream) await t.sender.replaceTrack(stream.getAudioTracks()[0])
        }
        await pc.setLocalDescription(await pc.createAnswer())
        if (links.get(from) === link) send('rtc', { to: from, signal: pc.localDescription })
      }
    } catch {
      if (links.get(from) === link) {
        close(from)
        fail('Bir oyuncunun ses bağlantısı kesildi.')
      }
    }
  }
  function sync(
    self: string,
    others: Person[],
    ice: RTCIceServer[],
    listenOnly: boolean,
    quiet: ReadonlySet<string>,
    next?: MediaStream,
  ) {
    localId = self
    muted = quiet
    for (const [id, { audio }] of links) {
      const wasMuted = audio.muted
      audio.muted = muted.has(id)
      if (wasMuted && !audio.muted) play(id, audio)
    }
    const wanted = others.filter((p) => p.id && p.id !== self && p.ready && (next || p.mic))
    for (const id of links.keys()) if (!wanted.some((p) => p.id === id)) close(id)
    if (stream !== next) {
      stream = next
      for (const link of links.values())
        void link.sender?.replaceTrack(next?.getAudioTracks()[0] ?? null).catch(() => {})
    }
    for (const p of wanted)
      if (p.id && !links.has(p.id)) connect(p.id, ice, !listenOnly && (!!p.guest || self < p.id), !!p.guest)
    meter()
    if (early.length) {
      const now = performance.now()
      early = early.filter(({ event, time }) => {
        if (now - time > 2000) return false
        if (!links.has(event.from)) return true
        void signal(event, listenOnly)
        return false
      })
    }
  }
  return {
    sync,
    resume: () =>
      paused.forEach((id) => {
        const link = links.get(id)
        if (link) play(id, link.audio)
      }),
    signal,
    close: () => {
      early = []
      for (const id of links.keys()) close(id)
    },
  }
}

const noMutedSeats: ReadonlySet<string> = new Set()

export function TableVoice({
  room,
  view,
  mutedSeats = noMutedSeats,
  indicators,
}: {
  indicators?: VoiceIndicators
  room: Room
  view: Table | Watch
  mutedSeats?: ReadonlySet<string>
}) {
  const { online, send, subscribe } = room
  const viewer = 'self' in view
  const self = viewer ? view.self : view.people[0].id!
  const ready = viewer ? view.ready : view.people[0].ready
  const listenOnly = viewer || !room.member
  const [auth, showAuth] = useState(false)
  const [paused, blocked] = useState<ReadonlySet<string>>(() => new Set())
  const quiet = useMemo(() => new Set([...mutedSeats, ...paused]), [mutedSeats, paused])
  const needsPlay = [...paused].some((id) => !mutedSeats.has(id))
  const [message, warn] = useState('')
  const problem = !online
    ? 'Bağlantı bekleniyor.'
    : window.isSecureContext === false
      ? 'Masa sesi için HTTPS veya localhost üzerinden bağlan.'
      : typeof RTCPeerConnection === 'undefined'
        ? 'Tarayıcın masa sesini desteklemiyor.'
        : !view.ice?.length
          ? 'Masa ses sunucusu şu anda kullanılamıyor.'
          : ''
  const available = !problem
  // Only seated Okey players listen by default. Spectators opt in separately.
  // Never publish the microphone until the user explicitly enables it.
  const playing = !viewer && !view.waiting && !!view.state && 'mode' in view.state
  const hasPartner = view.people.some((p) => p.id && p.id !== self && !p.bot && !p.awayUntil)
  const optedOut = useRef(false)
  useEffect(() => {
    if (available && playing && !optedOut.current) send('audio', { ready: true, mic: false })
  }, [available, playing, send, view.id])
  const [asking, request] = useState(false)
  const [track, setTrack] = useState<MediaStream>()
  const [fallbackIndicators] = useState(voiceIndicators)
  const meters = indicators ?? fallbackIndicators
  useTableRadioMix(meters, self, view.people, available && !!track, !!(available && ready), quiet)
  const links = useRef<ReturnType<typeof audioLinks> | null>(null)
  const mic = useRef<MediaStream | undefined>(undefined)
  const epoch = useRef(0)
  function stop() {
    ++epoch.current
    request(false)
    mic.current?.getTracks().forEach((t) => t.stop())
    mic.current = undefined
    setTrack(undefined)
  }
  useLayoutEffect(() => {
    if (!available) {
      stop()
      return
    }
    const channel = audioLinks(send, warn, blocked, meters)
    links.current = channel
    const unsubscribe = subscribe((e) => {
      if (e.type === 'rtc' && e.table === view.id) void channel.signal(e, listenOnly)
    })
    function hidden() {
      if (document.hidden) {
        const wasLive = !!mic.current
        stop()
        if (wasLive) send('audio', { ready: true, mic: false })
      }
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      unsubscribe()
      document.removeEventListener('visibilitychange', hidden)
      channel.close()
      links.current = null
      stop()
    }
  }, [available, send, subscribe, view.id, listenOnly, meters])
  useLayoutEffect(() => {
    const others = viewer ? view.people : [...view.people, ...(view.listeners ?? [])]
    links.current?.sync(self, ready ? others : [], view.ice ?? [], listenOnly, mutedSeats, track)
  }, [view, ready, self, listenOnly, track, viewer, available, mutedSeats])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => warn(''), 6000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    if (playing && !hasPartner && (asking || mic.current)) {
      stop()
      send('audio', { ready: true, mic: false })
    }
  }, [playing, hasPartner, asking, track, send])
  async function toggleMic() {
    if (track || asking) {
      stop()
      send('audio', { ready: true, mic: false })
      return
    }
    if (listenOnly) return showAuth(true)
    if (problem) return warn(problem)
    if (playing && !hasPartner) return warn('Mikrofon için masada en az iki oyuncu olmalı.')
    if (!navigator.mediaDevices?.getUserMedia) return warn('Tarayıcında mikrofon erişimi yok.')
    warn('')
    const token = ++epoch.current
    request(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      })
      if (token !== epoch.current || document.hidden) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      optedOut.current = false
      mic.current = stream
      stream.getAudioTracks()[0].onended = () => {
        if (mic.current === stream) {
          stop()
          send('audio', { ready: true, mic: false })
        }
      }
      setTrack(stream)
      send('audio', { ready: true, mic: true })
    } catch (error) {
      if (token === epoch.current)
        warn(
          error instanceof DOMException && error.name === 'NotFoundError'
            ? 'Mikrofon bulunamadı.'
            : 'Mikrofon açılamadı. Tarayıcı izinlerini kontrol et.',
        )
    } finally {
      if (token === epoch.current) request(false)
    }
  }
  if (!viewer && view.waiting) return null
  if (viewer && !view.allowListeners) return <small>Ses kapalı</small>
  const micLabel = listenOnly
    ? 'Mikrofon için giriş yap'
    : asking
      ? 'Mikrofon isteğini iptal et'
      : track
        ? 'Mikrofonu kapat'
        : 'Mikrofonu aç'
  const speakerLabel = ready ? 'Masa sesini kapat' : 'Masayı dinle'
  return (
    <div className="mg-voice">
      {!viewer && !view.host && view.allowListeners && (
        <Headphones className="mg-audience-control" size={16} aria-label="İzleyici sesi açık" />
      )}
      {!viewer && view.host && view.public && !view.ranked && available && (
        <button
          className="mg-audience-control"
          aria-pressed={!!view.allowListeners}
          aria-label="İzleyiciler masayı duysun"
          title="İzleyiciler masayı duysun"
          onClick={() => send('audience', { enabled: !view.allowListeners })}
        >
          <Headphones size={18} />
        </button>
      )}
      {!viewer && (
        <button
          aria-pressed={!!track}
          className={listenOnly ? 'mg-mic-guest' : problem ? 'mg-unavailable' : ''}
          title={listenOnly ? micLabel : problem || micLabel}
          aria-label={micLabel}
          onClick={toggleMic}
        >
          {asking ? '…' : track ? <Mic size={19} /> : <MicOff size={19} />}
          {listenOnly && <LockKeyhole size={12} />}
        </button>
      )}
      <button
        aria-pressed={!!ready}
        title={problem || speakerLabel}
        aria-label={speakerLabel}
        className={problem ? 'mg-unavailable' : ''}
        onClick={() => {
          if (problem) return warn(problem)
          warn('')
          stop()
          optedOut.current = !!ready
          send('audio', { ready: !ready, mic: false })
        }}
      >
        {ready ? (
          <img width="21" height="21" src="/icons/mini-player/volume.svg" alt="" />
        ) : (
          <VolumeX size={19} />
        )}
      </button>
      {needsPlay && ready && (
        <div className="mg-error mg-audio-alert">
          <button onClick={() => links.current?.resume()}>Masa sesini başlat</button>
        </div>
      )}
      {message && !needsPlay && (
        <div className="mg-error mg-audio-alert" role="alert">
          {message}
        </div>
      )}
      {auth && (
        <Suspense fallback={null}>
          <AuthModal isOpen onClose={() => showAuth(false)} />
        </Suspense>
      )}
    </div>
  )
}
