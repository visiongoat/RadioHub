import { getPostgresPool } from '../postgres-runtime'
import { pgCreateNotification } from '../data/postgres-notification-store'
import { newPublicUserId } from '../data/postgres-user-store'
import type { NotificationPayload } from '../services/pushNotificationService'
import type { Mode } from './okey'

export type Offer = { seat?: number; id: string; member: string; name: string; avatar?: string; expiresAt: number }
export const inviteDuration = 300_000
type Contact = { id: string; name: string; avatar?: string }

// Use the social graph, including members without a game socket. Re-run the
// relationship and two-way block checks at both invite and acceptance.
export async function contacts(host: string, seated: string[], query = '', account?: string) {
  return (
    await getPostgresPool().query<Contact>(
      `
    WITH friends AS (
      SELECT following_id AS id FROM user_follows WHERE follower_id=$1
      UNION SELECT follower_id FROM user_follows WHERE following_id=$1
    )
    SELECT u.id, CASE WHEN u.is_public_profile THEN u.username ELSE 'Oyuncu' END AS name,
      CASE WHEN u.is_public_profile THEN u.avatar END AS avatar
    FROM friends f JOIN users u ON u.id=f.id
    WHERE u.status='active' AND coalesce(u.source->>'isActive','true')<>'false'
      AND NOT (u.id=ANY($2::text[])) AND ($4::text IS NULL OR u.id=$4)
      AND ($3='' OR (u.is_public_profile AND strpos(lower(u.username),lower($3))>0))
      AND NOT EXISTS (SELECT 1 FROM direct_chat_blocks b
        WHERE (b.user_id=u.id AND b.blocked_user_id=ANY($2::text[]))
        OR (b.blocked_user_id=u.id AND b.user_id=ANY($2::text[])))
    ORDER BY name,u.id LIMIT 50`,
      [host, seated, query, account ?? null],
    )
  ).rows
}

export function newOffer(contact: Contact): Offer {
  return {
    id: newPublicUserId(),
    member: contact.id,
    name: contact.name || 'Oyuncu',
    avatar: contact.avatar || undefined,
    expiresAt: Date.now() + inviteDuration,
  }
}
export async function storeOffer(
  offer: Offer,
  host: { id: string; name: string; private?: boolean },
  tableId: string,
  mode: Mode | 'frekans',
) {
  const title = { classic: 'Klasik Okey', canak: 'Çanak Okey', '101': '101 Okey', frekans: 'Mega Frekans' }[
    mode
  ]
  const body = host.name + ' seni ' + title + ' oynamaya davet ediyor.'
  const data = {
    type: 'game_invitation',
    screen: 'games',
    tableId,
    mode,
    userName: host.name,
    recipientUserId: offer.member,
    invitationId: offer.id,
    expiresAt: offer.expiresAt,
  }
  await pgCreateNotification({
    id: offer.id,
    userId: offer.member,
    fromUserId: host.private ? null : host.id,
    type: data.type,
    title,
    message: body,
    data,
    expiresAt: new Date(offer.expiresAt),
  })
  return { title, body, data, tag: 'game-' + tableId }
}

export async function pushOffer(recipient: string, payload: NotificationPayload) {
  const { PushNotificationService } = await import('../services/pushNotificationService')
  if (payload.data.expiresAt > Date.now())
    await PushNotificationService.sendToUserAllChannels(recipient, payload, { skipWeb: true })
}
export function expireOffer(offer: Offer) {
  void getPostgresPool()
    .query(
      "UPDATE user_notifications SET expires_at=now() WHERE id=$1 AND user_id=$2 AND type='game_invitation'",
      [offer.id, offer.member],
    )
    .catch(() => console.warn('Game invite expiration unavailable'))
}
