import { useEffect } from 'react'
import { tableRadioMix } from './tableRadioMix'
import type { VoiceIndicators } from './voiceMeter'

type Seat = { id?: string; mic?: boolean; ready?: boolean; bot?: boolean; awayUntil?: number | null }
export function useTableRadioMix(
  indicators: VoiceIndicators,
  self: string | undefined,
  people: readonly Seat[],
  localMic: boolean,
  listening: boolean,
  muted: ReadonlySet<string>,
) {
  useEffect(() => {
    const audible = listening
      ? people.filter(
          (p) => p.id && p.id !== self && !p.bot && !p.awayUntil && p.ready && p.mic && !muted.has(p.id),
        )
      : []
    const update = () => {
      const speech =
        !!(self && localMic && indicators.active(self)) || audible.some((p) => indicators.active(p.id!))
      tableRadioMix.update(localMic, audible.length > 0, speech)
    }
    update()
    return indicators.subscribe(update)
  }, [indicators, self, people, localMic, listening, muted])
  useEffect(() => () => tableRadioMix.reset(), [])
}
