import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Headphones, Mic, MicOff, Volume2, VolumeX } from 'lucide-react'
import type { Person, Room, Send, SideEvent, Table, Watch } from './connection'

type Link = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  sender?: RTCRtpSender
  offer: boolean
  pending: RTCIceCandidateInit[]
}
function audioLinks(send: Send, fail: (message: string) => void) {
  const links = new Map<string, Link>()
  let stream: MediaStream | undefined
  function close(id: string) {
    const link = links.get(id)
    if (!link) return
    links.delete(id)
    link.pc.close()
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
      void audio.play().catch(failed)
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
  const available = !!view.ice?.length && typeof RTCPeerConnection !== 'undefined' && online
  const [message, warn] = useState('')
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
    const channel = audioLinks(send, (error) => {
      warn(error)
      stop()
      send('audio', { ready: false })
      channel.close()
    })
    links.current = channel
    const unsubscribe = subscribe((e) => {
      if (e.type === 'rtc' && e.table === view.id) void channel.signal(e, listenOnly)
    })
    function hidden() {
      if (document.hidden && mic.current) {
        stop()
        send('audio', { ready: true, mic: false })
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
    } catch {
      if (token === epoch.current) warn('Mikrofon açılamadı. Tarayıcı izinlerini kontrol et.')
    } finally {
      if (token === epoch.current) request(false)
    }
  }
  if (!viewer && view.waiting) return null
  if (viewer && !view.allowListeners) return <small>Ses kapalı</small>
  if (!available) return <small>Masa sesi kullanılamıyor</small>
  return (
    <div className="mg-voice">
      {!viewer && !view.host && view.allowListeners && <small role="status">İzleyici sesi açık</small>}
      {!viewer && view.host && view.public && !view.ranked && (
        <button
          aria-pressed={!!view.allowListeners}
          aria-label="İzleyiciler masayı duysun"
          title="İzleyiciler masayı duysun"
          onClick={() => send('audience', { enabled: !view.allowListeners })}
        >
          <Headphones size={17} />
          İzleyiciler duysun <span aria-hidden="true" className="mg-toggle" />
        </button>
      )}
      {!listenOnly && (
        <button
          aria-pressed={!!track}
          title={track ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
          aria-label={track ? 'Mikrofonu kapat' : 'Mikrofonu aç'}
          onClick={toggleMic}
        >
          {asking ? '…' : track ? <Mic size={18} /> : <MicOff size={18} />}
        </button>
      )}
      <button
        aria-pressed={!!ready}
        title={ready ? 'Masa sesini kapat' : 'Masayı dinle'}
        aria-label={ready ? 'Masa sesini kapat' : 'Masayı dinle'}
        onClick={() => {
          if (ready) stop()
          send('audio', { ready: !ready, mic: false })
        }}
      >
        {ready ? <Volume2 size={18} /> : <VolumeX size={18} />}
        {viewer && (ready ? 'Dinliyorsun' : 'Dinle')}
      </button>
      {message && (
        <div className="mg-chat-notice" role="alert">
          {message}
        </div>
      )}
    </div>
  )
}
