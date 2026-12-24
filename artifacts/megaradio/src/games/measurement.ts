import type { Kind, Table } from './connection'
import type { AnalyticsSink } from '@/lib/analytics-session'

// Count confirmed seats, never clicks or queue entries. The table key is
// used only in this tab, never as an Analytics dimension.
export function gameMeasurement(emit: AnalyticsSink) {
  let hand = ''
  let watching = ''
  let started = 0
  let multiplayer = false
  let finished = false
  return {
    watch(id: string, mode: Kind) {
      if (watching === id) return
      watching = id
      emit('game_spectate', { screen_name: 'games', game_name: mode })
    },
    leave() {
      watching = hand = ''
    },
    update(table: Table, restored: boolean) {
      watching = ''
      if (table.waiting) return
      const { state, people } = table
      const mode = 'mode' in state ? state.mode : 'frekans'
      const ended = mode === 'frekans' ? state.winner !== -1 : state.winner !== null
      const key = table.id + '/' + state.round
      const humans = people.filter(p => !p.bot && !p.awayUntil).length
      const params = {
        screen_name: 'games',
        game_name: mode,
        game_mode: table.ranked ? 'league' : table.public ? 'public' : 'friends',
        player_type: people[0].guest ? 'guest' : 'member',
        human_players: humans,
      }
      if (hand !== key) {
        hand = key
        started = restored ? 0 : Date.now()
        finished = ended
        multiplayer = restored && humans >= 2
        if (!ended && !restored) emit('game_start', params)
      }
      if (finished) return
      if (ended) {
        finished = true
        emit('game_end', {
          ...params,
          game_result: 'redeal' in state && state.redeal ? 'redeal' : state.winner === 0 ? 'win' : state.winner === -1 ? 'draw' : 'loss',
          ...(started ? { duration_seconds: Math.max(0, Math.floor((Date.now() - started) / 1000)) } : {}),
        })
      } else if (!multiplayer && humans >= 2) {
        multiplayer = true
        emit('game_multiplayer', params)
      }
    },
  }
}
