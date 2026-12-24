import type { Mode } from '../../../api-server/src/games/okey'
export type Total = {
  points: number
  games: number
  wins: number
  country: string | null
  jokerWins?: number
  bowls?: number
}
export type Member = {
  id: string
  name: string
  private?: boolean
  avatar?: string
  guest?: boolean
  photo: number
  country: string | null
  followers: number
  sample?: boolean
  stats: Partial<Record<Mode, Total>>
}
export type League = {
  openLeague?: boolean
  mixedLeague?: boolean
  waiting?: Partial<Record<Mode, number>>
  month: string
  me: string
  people: Member[]
  follows: string[]
  fans: string[]
}
export type Scope = 'world' | 'country' | 'friends'
export function memberCountry(p: Member | undefined, mode: Mode) {
  const stats = p?.stats[mode]
  return stats ? stats.country : p?.country
}
export function leaderboard(league: League, mode: Mode, scope: Scope) {
  const me = league.people.find((p) => p.id === league.me)
  const country = memberCountry(me, mode)
  const friends = new Set([league.me, ...league.fans, ...league.follows])
  const players = league.people
    .flatMap((person) => {
      const score = person.stats[mode]
      if (
        !score ||
        score.games <= 0 ||
        person.guest ||
        person.private ||
        person.sample ||
        (scope === 'country' && (!country || score.country !== country)) ||
        (scope === 'friends' && !friends.has(person.id))
      )
        return []
      return [{ person, score }]
    })
    .sort(
      (a, b) =>
        b.score.points - a.score.points ||
        b.score.wins - a.score.wins ||
        a.score.games - b.score.games ||
        a.person.id.localeCompare(b.person.id),
    )
  let rank = 0
  return players.map(({ person, score }, i) => {
    const prev = players[i - 1]?.score
    if (!prev || score.points !== prev.points || score.wins !== prev.wins || score.games !== prev.games)
      rank = i + 1
    return { person, score, rank }
  })
}
