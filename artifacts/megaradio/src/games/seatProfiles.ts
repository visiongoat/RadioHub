import type { Person } from './connection'

// Match native gamePolicy.publicBotFaces. Resolve collisions before applying
// relative seat order, including for the spectator who sees the host first.
const faces = ['Mert', 'Selin', 'Arda', 'Ece', 'Deniz', 'Lina']
export function seatProfiles<T extends Person>(people: T[]) {
  const members = people.filter((p) => !p.bot)
  const pool = faces.map((_, i) => i).filter((i) => !members.some((p) => p.photo === i))
  const profiles = new Map<Person, number>()
  for (const p of people.filter((p) => p.bot).sort((a, b) => (a.photo ?? 0) - (b.photo ?? 0))) {
    const free = pool.filter((i) => !members.some((m) => m.name === faces[i]))
    const choices = free.length ? free : pool
    const index = p.photo != null && choices.includes(p.photo) ? p.photo : choices[0]
    profiles.set(p, index)
    pool.splice(pool.indexOf(index), 1)
  }
  return people.map((p) => {
    const i = profiles.get(p)
    return i === undefined ? p : { ...p, name: faces[i], avatar: '/games/' + faces[i].toLowerCase() + '.jpg' }
  })
}
