// Standalone so the restricted native voice page and both React clients can
// share this detector. Only changes of state ever cross the WebView bridge.
export function watchVoice(
  receiver: RTCRtpReceiver | RTCRtpSender,
  notify: (active: boolean) => void,
  pc?: RTCPeerConnection,
  local = false,
) {
  let timer: ReturnType<typeof setTimeout>
  let stopped = false,
    active = false,
    last = -Infinity
  let energy = 0,
    duration = 0
  async function sample() {
    if (stopped) return
    let level = 0
    const track = receiver.track
    if (!document.hidden && track && !track.muted && track.readyState === 'live') {
      try {
        const source =
          'getSynchronizationSources' in receiver && !local
            ? receiver.getSynchronizationSources?.()[0]
            : undefined
        if (typeof source?.audioLevel === 'number' && Math.abs(performance.now() - source.timestamp) < 300) {
          level = source.audioLevel
        } else {
          const stats = pc && (local || !receiver.getStats) ? await pc.getStats() : await receiver.getStats()
          stats.forEach((s) => {
            if (s.type !== (local ? 'media-source' : 'inbound-rtp')) return
            if (typeof s.audioLevel === 'number') level = s.audioLevel
            else if (s.totalSamplesDuration > duration && duration > 0) {
              level = Math.sqrt(
                Math.max(0, s.totalAudioEnergy - energy) / (s.totalSamplesDuration - duration),
              )
            }
            duration = s.totalSamplesDuration
            energy = s.totalAudioEnergy
          })
        }
      } catch {
        // A missing meter must not interrupt listening.
      }
    }
    if (stopped) return
    const now = performance.now()
    if (level > (active ? 0.012 : 0.024)) last = now
    const next =
      now - last < 360 &&
      !document.hidden &&
      !!receiver.track &&
      receiver.track.readyState === 'live' &&
      !receiver.track.muted
    if (active !== next) notify((active = next))
    timer = setTimeout(sample, document.hidden ? 900 : 145)
  }
  void sample()
  return () => {
    stopped = true
    clearTimeout(timer)
    if (active) notify(false)
    active = false
  }
}

// Scoped to a single table. Only a speaker's badge subscribes, not the rack.
export function voiceIndicators() {
  const active = new Set<string>()
  const listeners = new Set<() => void>()
  return {
    active: (id: string) => active.has(id),
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    set(id: string, speaking: boolean) {
      if (active.has(id) === speaking) return
      if (speaking) active.add(id)
      else active.delete(id)
      listeners.forEach((fn) => fn())
    },
    reset() {
      active.clear()
      listeners.forEach((fn) => fn())
    },
  }
}
export type VoiceIndicators = ReturnType<typeof voiceIndicators>
