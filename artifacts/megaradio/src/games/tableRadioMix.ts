// Keep user volume separate from the temporary mix. Only the local radio subscribes.
export function createTableRadioMix() {
  let gain = 1,
    target = 1
  let timer: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<(gain: number) => void>()
  function ramp(to: number) {
    if (to === target) return
    target = to
    clearTimeout(timer)
    const from = gain
    if (from === to) return
    const down = to < from
    const steps = down ? 4 : 20
    let step = 0
    function tick() {
      const t = ++step / steps
      gain = step === steps ? to : from + (to - from) * t * (2 - t)
      listeners.forEach((fn) => fn(gain))
      if (step < steps && target === to) timer = setTimeout(tick, down ? 22 : 32)
    }
    // Hold through the gaps between words. Restore promptly when the table closes.
    if (down) tick()
    else timer = setTimeout(tick, to === 1 ? 80 : 520)
  }
  return {
    gain: () => gain,
    subscribe(fn: (gain: number) => void) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    update(localMic: boolean, remoteMic: boolean, speech: boolean) {
      ramp(speech && (remoteMic || localMic) ? 0.075 : localMic ? 0.16 : remoteMic ? 0.32 : 1)
    },
    reset() {
      ramp(1)
    },
  }
}
export const tableRadioMix = createTableRadioMix()
