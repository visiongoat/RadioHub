import { color, faceOf, isWild, plan, remaining, type Mode } from '../../../api-server/src/games/okey'

export const slots = 16

// Arrange physical IDs only. Neither selecting a 101 meld nor playing a move
// belongs here. Split at group boundaries, keeping each pair or run together.
export function sortedRack(hand: number[], wild: number, mode: Mode, pairs: boolean) {
  const best = plan(hand, wild, mode, pairs)
  const melds = best.melds.map((m) => m.tiles)
  const value = (tile: number) => (isWild(tile, wild) ? 52 : faceOf(tile, wild))
  const singles = remaining(hand, best).sort((a, b) => value(a) - value(b))
  const units = [...melds, ...singles.map((t) => [t])]
  const rows = Array<number>(slots * 2).fill(-1)
  if (mode !== '101') {
    const groups = [...best.melds].sort((a, b) => a.faces[0] - b.faces[0]).map((m) => m.tiles)
    if (pairs) {
      // Keep every completed pair separate. Pack the remaining tiles by colour,
      // putting the longest colours on the shorter shelf first.
      const perShelf = Math.floor((slots + 1) / 3)
      const shelves = [groups.slice(0, perShelf), groups.slice(perShelf)]
      const byColor: number[][] = []
      for (const tile of singles) {
        const suit = color(value(tile))
        if (!byColor[suit]) byColor[suit] = []
        byColor[suit].push(tile)
      }
      const used = shelves.map((shelf) => shelf.length * 3)
      const loose: number[][][] = [[], []]
      for (const block of byColor.filter(Boolean).sort((a, b) => b.length - a.length)) {
        const row = used[0] <= used[1] ? 0 : 1
        loose[row].push(block)
        used[row] += block.length + 1
      }
      shelves.forEach((shelf, row) => {
        let pos = row * slots
        loose[row].sort((a, b) => value(a[0]) - value(b[0]))
        for (const block of [...shelf, ...loose[row]]) {
          for (const tile of block) rows[pos++] = tile
          pos++
        }
      })
      return rows
    }
    // Series mode also keeps near-melds together, but separates unrelated tiles.
    const waiting: number[][] = []
    const loose = [...singles]
    function match(compatible: (a: number, b: number) => boolean, wrap = false) {
      for (let i = 0; i < loose.length; i++) {
        const a = value(loose[i])
        if (a === 52) continue
        const j = loose.findIndex((t, n) => n > i && value(t) !== 52 && compatible(a, value(t)))
        if (j === -1) continue
        const [second] = loose.splice(j, 1)
        const [first] = loose.splice(i--, 1)
        waiting.push(wrap ? [second, first] : [first, second])
      }
    }
    match((a, b) => a % 13 !== 12 && b === a + 1)
    match((a, b) => a % 13 === 0 && b === a + 12, true)
    match((a, b) => a !== b && a % 13 === b % 13)
    const blocks = [...groups, ...waiting, ...loose.map((t) => [t])]
    // Prefer a new shelf for unfinished tiles. If it would overflow, move
    // whole blocks, preserving one empty slot at every boundary.
    const preferred = groups.length || waiting.length || Math.ceil(blocks.length / 2)
    const length = hand.length + blocks.length
    let used = 0
    let boundary = -1
    for (let i = 0; i <= blocks.length; i++) {
      if (used - 1 > slots) break
      if (
        length - used - 1 <= slots &&
        (boundary < 0 || Math.abs(i - preferred) < Math.abs(boundary - preferred))
      )
        boundary = i
      if (i < blocks.length) used += blocks[i].length + 1
    }
    let pos = 0
    for (const [i, block] of blocks.entries()) {
      if (i === boundary) pos = slots
      for (const tile of block) rows[pos++] = tile
      pos++
    }
    return rows
  }
  let split = 0,
    count = 0,
    distance = Infinity
  for (let i = 0; i < units.length; i++) {
    count += units[i].length
    const diff = count * 2 - hand.length
    if (count > slots || hand.length - count > slots) continue
    if (Math.abs(diff) <= distance) {
      distance = Math.abs(diff)
      split = i + 1
    }
  }
  // With 11 pairs the longer row needs one fewer gap. Sacrifice spacing,
  // never a tile or a shelf boundary.
  for (const [row, start, end] of [
    [0, 0, split],
    [1, split, units.length],
  ]) {
    const length = units.slice(start, end).flat().length
    const gaps = Math.max(0, Math.min(slots - length, Math.min(end - 1, melds.length) - start))
    let pos = row * slots + Math.floor((slots - length - gaps) / 2)
    for (let i = start; i < end; i++) {
      for (const tile of units[i]) rows[pos++] = tile
      if (i - start < gaps) pos++
    }
  }
  return rows
}

// A tile touching the edge of a shelf doesn't collide with the next row.
export function contactCue(order: readonly number[], to: number) {
  if (to < 0 || to >= order.length || order[to] < 0) return 'rack'
  const column = to % slots
  return (column > 0 && order[to - 1] >= 0) || (column < slots - 1 && order[to + 1] >= 0) ? 'clack' : 'rack'
}

export function dealtOrder(hand: number[]) {
  const order = Array<number>(slots * 2).fill(-1)
  const top = Math.ceil(hand.length / 2)
  for (let row = 0; row < 2; row++) {
    const tiles = hand.slice(row * top, (row + 1) * top)
    const offset = row * slots + Math.floor((slots - tiles.length) / 2)
    tiles.forEach((v, i) => {
      order[offset + i] = v
    })
  }
  return order
}
// A tap uses free space near the middle without moving a single tile or
// filling a one-slot separator between two groups. A manual drop always wins.
export function tapDrawSlot(order: readonly number[]) {
  let best = -1,
    cost = Infinity
  for (let i = 0; i < order.length; i++) {
    if (order[i] !== -1) continue
    const col = i % slots
    const left = col > 0 && order[i - 1] >= 0
    const right = col < slots - 1 && order[i + 1] >= 0
    const rank =
      Math.abs(col - (slots - 1) / 2) +
      (left && right ? slots : left || right ? 1.25 : 0) +
      (i >= slots ? 0.1 : 0) +
      (col < slots / 2 ? 0.01 : 0)
    if (rank < cost) {
      cost = rank
      best = i
    }
  }
  return best
}
export function reconcile(old: number[], hand: number[], target = -1) {
  const next = old.map((t) => (hand.includes(t) ? t : -1))
  for (const tile of hand) {
    if (next.includes(tile)) continue
    if (target < 0 || target >= next.length) {
      target = tapDrawSlot(next)
      if (target < 0) throw new Error('Istakada yer kalmadı')
    }
    if (!insert(next, tile, target)) {
      // A new draw must never disappear, even if the whole destination shelf is full.
      const empty = next.indexOf(-1)
      if (empty === -1) throw new Error('Istakada yer kalmadı')
      next[empty] = tile
    }
    target = -1
  }
  return next
}
// The outer thirds point to the seam before/after a tile. A centre drop
// targets its exact slot. Work in shelf coordinates, including in landscape.
export function insertionSlot(order: number[], from: number, to: number, offset: number) {
  if (to < 0 || to === from || order[to] < 0 || Math.abs(offset) < 0.16) return to
  const first = to - (to % slots),
    end = first + slots
  const seam = offset < 0 ? to : to + 1
  if (seam === first || seam === end) return to
  let left = seam - 1,
    right = seam
  while (left >= first && left !== from && order[left] >= 0) left--
  while (right < end && right !== from && order[right] >= 0) right++
  if (left < first && right === end) return to
  return right === end || (left >= first && seam - 1 - left < right - seam) ? seam - 1 : seam
}

export function slotAt(x: number, y: number, step: number, row: number, order?: number[]) {
  if (x < -12 || y < -12 || x > slots * step + 12 || y > row * 2 + 12) return -1
  const col = Math.max(0, Math.min(slots - 1, Math.floor(x / step)))
  const to = col + (y >= row ? slots : 0)
  return order ? insertionSlot(order, -1, to, x / step - col - 0.5) : to
}

// Make a gap beside the touched tile, without exchanging it for a distant tile.
// Use the closest gap within a run. At the two edges always push inwards.
function insert(row: number[], tile: number, to: number) {
  const first = to - (to % slots),
    last = first + slots - 1
  let right = to,
    left = to
  while (right <= last && row[right] !== -1) right++
  while (left >= first && row[left] !== -1) left--
  if (right > last && left < first) return false
  const gap = right <= last && (left < first || right - to <= to - left) ? right : left
  const dir = gap > to ? 1 : -1
  for (let i = gap; i !== to; i -= dir) row[i] = row[i - dir]
  row[to] = tile
  return true
}
export function previewDraw(order: number[], to: number) {
  const next = order.slice()
  return to >= 0 && to < order.length && insert(next, 106, to) ? next : order
}
export function moveTile(order: number[], from: number, to: number) {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= order.length ||
    to >= order.length ||
    order[from] < 0
  )
    return order
  const next = order.slice()
  next[from] = -1
  return insert(next, order[from], to) ? next : order
}

// Gaps and shelf ends delimit a physical group, regardless of meld rules.
export function contiguousGroup(order: readonly number[], at: number) {
  if (!Number.isInteger(at) || at < 0 || at >= order.length || order[at] < 0) return []
  const base = at - (at % slots)
  let first = at,
    last = at
  while (first > base && order[first - 1] >= 0) first--
  while (last < base + slots - 1 && order[last + 1] >= 0) last++
  return first === last ? [] : order.slice(first, last + 1)
}

export function span(order: number[], a: number, b: number) {
  const start = Math.min(a, b),
    end = Math.max(a, b)
  if (start < 0 || end >= order.length || Math.floor(start / slots) !== Math.floor(end / slots)) return []
  const tiles = order.slice(start, end + 1)
  return tiles.every((t) => t >= 0) ? tiles : []
}

export function moveSpan(order: number[], from: number, to: number, bundle: number[]) {
  if (bundle.length < 2) return moveTile(order, from, to)
  const start = order.indexOf(bundle[0])
  if (
    !Number.isInteger(to) ||
    to < 0 ||
    to >= order.length ||
    from === to ||
    start < 0 ||
    from < start ||
    from >= start + bundle.length ||
    span(order, start, start + bundle.length - 1).length !== bundle.length ||
    !bundle.every((t, i) => order[start + i] === t)
  )
    return order
  const base = to - (to % slots)
  const target = Math.max(base, Math.min(base + slots - bundle.length, to - (from - start)))
  const out = order.slice()
  out.fill(-1, start, start + bundle.length)
  // Shift only the tiles that obstruct the destination, preserving their order.
  const end = target + bundle.length
  const displaced = out.slice(target, end).filter((t) => t >= 0)
  const left = out.slice(base, target)
  const right = out.slice(end, base + slots)
  const gaps = (row: number[]) => row.filter((t) => t < 0).length
  if (gaps(left) + gaps(right) < displaced.length) return order
  const count = Math.max(
    displaced.length - gaps(right),
    Math.min(gaps(left), from < to ? displaced.length : 0),
  )
  for (let n = 0; n < count; n++) left.splice(left.lastIndexOf(-1), 1)
  for (let n = count; n < displaced.length; n++) right.splice(right.indexOf(-1), 1)
  out.splice(
    base,
    slots,
    ...left,
    ...displaced.slice(0, count),
    ...bundle,
    ...displaced.slice(count),
    ...right,
  )
  return out
}

// In shelf coordinates the same thresholds work for rotated and landscape tables.
export const holdMs = 330
export const dragThreshold = 5
export const tapMs = 255
export const discardTarget = -1
export const cancelled = -2

export function rackTarget(
  order: number[],
  from: number,
  x: number,
  y: number,
  step: number,
  row: number,
  group: boolean,
) {
  const horizontal = (from % slots) + x / step
  const vertical = Math.floor(from / slots) + y / row
  if (horizontal < -1.1 || horizontal > slots + 0.1 || vertical > 1.85) return cancelled
  if (vertical < -0.85) return discardTarget
  const col = Math.max(0, Math.min(slots - 1, Math.round(horizontal)))
  const to = col + (vertical >= 0.5 ? slots : 0)
  return group ? to : insertionSlot(order, from, to, horizontal - col)
}

export function quickDiscard(
  enabled: boolean,
  tile: number,
  wild: number,
  mode: string,
  drawn: boolean,
  ownTurn: boolean,
  busy: boolean,
) {
  // 101 needs taps for laying off and building melds. Never tap-throw a joker.
  return (
    enabled && tile >= 0 && tile < 104 && tile % 52 !== wild && mode !== '101' && drawn && ownTurn && !busy
  )
}

// Reject a full destination shelf before a draw is requested. The user can
// choose another spot instead of having the tile jump to the opposite shelf.
export function drawSlot(order: number[], x: number, y: number, step: number, row: number) {
  const slot = slotAt(x, y, step, row, order)
  if (slot < 0) return -1
  const base = slot - (slot % slots)
  for (let i = base; i < base + slots; i++) if (order[i] < 0) return slot
  return -1
}
