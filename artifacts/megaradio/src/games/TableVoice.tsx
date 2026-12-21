import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LockKeyhole, Headphones, Mic, MicOff, VolumeX } from 'lucide-react'
import type { Person, Room, Send, SideEvent, Table, Watch } from './connection'

const AuthModal = lazy(() => import('@/components/auth/auth-modal'))

type Link = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  sender?: RTCRtpSender
  offer: boolean
  pending: RTCIceCandidateInit[]
}
function audioLinks(send: Send, fail: (message: string) => void, blocked: (value: boolean) => void) {
  const links = new Map<string, Link>()
  let stream: MediaStream | undefined
  // Safari can require a second user gesture after the remote track arrives.
  // Keep the connection and let the listener resume without rejoining the table.
  const paused = new Set<HTMLAudioElement>()
  function play(el: HTMLAudioElement) {
    void el
      .play()
      .then(() => {
        if (paused.delete(el)) blocked(paused.size > 0)
      })
      .catch((error) => {
        if (!el.srcObject) return
        if (error?.name === 'NotAllowedError') {
          paused.add(el)
          blocked(true)
        } else fail('Ses çalınamadı. Masa sesini yeniden açmayı dene.')
      })
  }
  function close(id: string) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    link.pc.close()
    if (paused.delete(link.audio)) blocked(paused.size > 0)
    link.audio.srcObject = null
    link.audio.remove()
  }
  function connect(id: string, ice: RTCIceServer[], offer: boolean, guest: boolean) {
    // Use the same relay-only signaling contract as the native table.
    const pc = new RTCPeerConnection({ iceServers: ice, iceTransportPolicy: 'relay' })
    const audio = document.createElement('audio')
    audio.setAttribute('playsinline', '')
    document.body.appendChild(audio)
    const link: Link = { pc, audio, offer, pending: [] }
    links.set(id, link)
    const emit = (signal: unknown) => {
      if (links.get(id) === link) send('rtc', { to: id, signal })
    }
    const failed = () => {
      if (links.get(id) === link) fail('Ses bağlantısı kurulamadı. Tekrar açmayı dene.')
    }
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) emit({ candidate: candidate.toJSON() })
    }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') failed()
    }
    pc.ontrack = ({ track }) => {
      if (guest || track.kind !== 'audio' || links.get(id) !== link) return
      audio.srcObject = new MediaStream([track])
      play(audio)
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
  async function signal({ from, signal }: Extract<SideEvent, { type: 'rtc' }>, listenOnly: boolean) {
    const link = links.get(from)
    if (!link) return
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
          if (stream) await t.sender.replaceTrack(stream.getAudioTracks()[0])
        }
        await pc.setLocalDescription(await pc.createAnswer())
        if (links.get(from) === link) send('rtc', { to: from, signal: pc.localDescription })
      }
    } catch {
      if (links.get(from) === link) fail('Masa sesi kesildi. Tekrar açmayı dene.')
    }
  }
  function sync(
    self: string,
    others: Person[],
    ice: RTCIceServer[],
    listenOnly: boolean,
    next?: MediaStream,
  ) {
    const wanted = others.filter((p) => p.id && p.id !== self && p.ready && (next || p.mic))
    for (const id of links.keys()) if (!wanted.some((p) => p.id === id)) close(id)
    if (stream !== next) {
      stream = next
      for (const link of links.values())
        void link.sender?.replaceTrack(next?.getAudioTracks()[0] ?? null).catch(() => {})
    }
    for (const p of wanted)
      if (p.id && !links.has(p.id)) connect(p.id, ice, !listenOnly && (!!p.guest || self < p.id), !!p.guest)
  }
  return {
    sync,
    resume: () => paused.forEach(play),
    signal,
    close: () => {
      for (const id of links.keys()) close(id)
    },
  }
}

export function TableVoice({ room, view }: { room: Room; view: Table | Watch }) {
  const { online, send, subscribe } = room
  const viewer = 'self' in view
  const self = viewer ? view.self : view.people[0].id!
  const ready = viewer ? view.ready : view.people[0].ready
  const listenOnly = viewer || !room.member
  const [auth, showAuth] = useState(false)
  const [needsPlay, blocked] = useState(false)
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
  const [asking, request] = useState(false)
  const [track, setTrack] = useState<MediaStream>()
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
    const channel = audioLinks(
      send,
      (error) => {
        warn(error)
        stop()
        send('audio', { ready: false })
        channel.close()
      },
      blocked,
    )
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
  }, [available, send, subscribe, view.id, listenOnly])
  useLayoutEffect(() => {
    const others = viewer ? view.people : [...view.people, ...(view.listeners ?? [])]
    links.current?.sync(self, ready ? others : [], view.ice ?? [], listenOnly, track)
  }, [view, ready, self, listenOnly, track, viewer, available])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => warn(''), 6000)
    return () => clearTimeout(timer)
  }, [message])
  async function toggleMic() {
    if (track || asking) {
      stop()
      send('audio', { ready: true, mic: false })
      return
    }
    if (listenOnly) return showAuth(true)
    if (problem) return warn(problem)
    if (!navigator.mediaDevices?.getUserMedia) return warn('Tarayıcında mikrofon erişimi yok.')
    warn('')
    const token = ++epoch.current
    request(true)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      })
      if (token !== epoch.current || document.hidden) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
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
        <Headphones size={16} aria-label="İzleyici sesi açık" />
      )}
      {!viewer && view.host && view.public && !view.ranked && available && (
        <button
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
