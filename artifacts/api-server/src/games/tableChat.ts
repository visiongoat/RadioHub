import type { ChatEvent, TableMessage } from './chatTypes'
import { randomUUID } from 'node:crypto'
import { getPostgresPool } from '../postgres-runtime'

type Author = { id: string; name: string; spectator: boolean; guest?: boolean; premium?: boolean }
const key = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
const columns = 'id,author,name,spectator,premium,body,reply,sent,pinned'
const visible = 'room=$1 AND $2=ANY(audience)'
const unavailable: ChatEvent = { action: 'error', error: 'Bu mesaj artık kullanılamıyor.' }

// Called in table order, independently of the turn queue. The audience is frozen
// on send, so replacing a player or joining as a viewer cannot expose old text.
export async function tableChat(
  room: string,
  who: Author,
  audience: string[],
  cmd: Record<string, unknown>,
  deliver: (event: ChatEvent, recipients?: string[]) => void,
) {
  const db = getPostgresPool()
  const actor = [room, who.id]
  if (cmd.action === 'history') {
    const { rows } = await db.query<TableMessage>(
      `SELECT ${columns} FROM game_table_chat WHERE ${visible} ORDER BY pinned DESC,sent DESC LIMIT 100`,
      actor,
    )
    return deliver({
      action: 'history',
      messages: rows.sort((a, b) => +new Date(a.sent) - +new Date(b.sent)),
    })
  }
  if (who.guest) return deliver({ action: 'error', error: 'Sohbete katılmak için giriş yap.' })
  if (cmd.action === 'post') {
    const body =
      typeof cmd.body === 'string'
        ? cmd.body.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').trim()
        : ''
    if (!body || body.length > 300)
      return deliver({ action: 'error', error: '1 ile 300 karakter arasında bir mesaj yaz.' })
    if (cmd.reply != null && !key(cmd.reply)) return deliver(unavailable)
    const { rows } = await db.query<TableMessage>(
      `INSERT INTO game_table_chat(room,author,id,name,spectator,audience,body,reply,premium)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9
       WHERE $8::uuid IS NULL OR EXISTS (SELECT 1 FROM game_table_chat WHERE ${visible} AND id=$8)
       RETURNING ${columns}`,
      [...actor, randomUUID(), who.name, who.spectator, audience, body, cmd.reply ?? null, !!who.premium],
    )
    if (!rows.length) return deliver(unavailable)
    deliver({ action: 'post', message: rows[0] }, audience)
    await db.query(
      `DELETE FROM game_table_chat WHERE id IN
      (SELECT id FROM game_table_chat WHERE room=$1 ORDER BY pinned DESC,sent DESC OFFSET 100)`,
      [room],
    )
    return
  }
  if (cmd.action === 'pin' || cmd.action === 'unpin') {
    if (who.spectator || !key(cmd.id)) return deliver(unavailable)
    const { rows } = await db.query<{ id: string; audience: string[] }>(
      `UPDATE game_table_chat SET pinned = (id=$3 AND $4)
       WHERE room=$1 AND (pinned OR id=$3) AND EXISTS
        (SELECT 1 FROM game_table_chat WHERE ${visible} AND id=$3 AND ($4 OR pinned))
       RETURNING id,audience`,
      [...actor, cmd.id, cmd.action === 'pin'],
    )
    if (!rows.length) return deliver(unavailable)
    const pinned = rows.find((row) => row.id === cmd.id)
    if (cmd.action === 'pin' && pinned) deliver({ action: 'pin', id: cmd.id }, pinned.audience)
    const others = rows
      .flatMap((row) => row.audience)
      .filter((id) => cmd.action === 'unpin' || !pinned?.audience.includes(id))
    if (others.length) deliver({ action: 'pin', id: null }, others)
    return
  }
  if (cmd.action === 'remove') {
    const ids = cmd.ids
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 100 ||
      !ids.every(key) ||
      new Set(ids).size !== ids.length
    )
      return deliver(unavailable)
    const all = cmd.everyone === true
    const write = all
      ? 'DELETE FROM game_table_chat'
      : 'UPDATE game_table_chat SET audience=array_remove(audience,$2)'
    // A mixed or expired selection must never partially delete other people's history.
    const { rows } = await db.query<{ id: string; audience: string[] }>(
      `WITH allowed AS (SELECT id FROM game_table_chat WHERE ${visible} AND id=ANY($3::uuid[])
        AND (NOT $4 OR (author=$2 AND sent>now()-interval '48 hours')))
       ${write} WHERE id IN (SELECT id FROM allowed)
        AND (SELECT count(*) FROM allowed)=cardinality($3::uuid[]) RETURNING id,audience`,
      [...actor, ids, all],
    )
    if (rows.length !== ids.length) return deliver(unavailable)
    if (!all) return deliver({ action: 'remove', ids })
    for (const id of audience) {
      const removed = rows.filter((row) => row.audience.includes(id)).map((row) => row.id)
      if (removed.length) deliver({ action: 'remove', ids: removed }, [id])
    }
    return
  }
  deliver(unavailable)
}

export async function clearChat(room?: string) {
  const db = getPostgresPool()
  if (room) await db.query('DELETE FROM game_table_chat WHERE room=$1', [room])
  else
    await db.query(
      "DELETE FROM game_table_chat WHERE sent < now()-interval '48 hours' AND room NOT IN (SELECT room FROM game_checkpoints)",
    )
}
