import { getPostgresPool } from '../postgres-runtime';
import { SocialError } from './social-usage';

type DB = { query: Function };
export type RequestState = 'none' | 'incoming' | 'outgoing' | 'accepted' | 'declined';

// Generate only for trusted SQL expressions. The legacy fallback uses the two
// indexed directions independently. Deleting a message never renews a request.
export const requestStateSQL = (actor: string, partner: string) => `COALESCE(
  (SELECT CASE WHEN q.state <> 'pending' THEN q.state
       WHEN q.sender_id=${actor} THEN 'outgoing' ELSE 'incoming' END
     FROM direct_chat_requests q WHERE q.user_a=LEAST(${actor},${partner})
       AND q.user_b=GREATEST(${actor},${partner})),
  (SELECT CASE WHEN sent AND received THEN 'accepted' WHEN sent THEN 'outgoing'
          WHEN received THEN 'incoming' ELSE 'none' END
   FROM (SELECT
     EXISTS(SELECT 1 FROM direct_messages WHERE from_user_id=${actor} AND to_user_id=${partner}) sent,
     EXISTS(SELECT 1 FROM direct_messages WHERE from_user_id=${partner} AND to_user_id=${actor}) received
   ) history)
)`;

export async function getRequestState(actor: string, partner: string, db: DB = getPostgresPool()): Promise<RequestState> {
  const { rows } = await db.query(`SELECT ${requestStateSQL('$1::text','$2::text')} AS state`, [actor, partner]);
  return rows[0]?.state ?? 'none';
}

async function saveRequest(db: DB, sender: string, recipient: string, state: 'pending' | 'accepted' | 'declined') {
  await db.query(`INSERT INTO direct_chat_requests(user_a,user_b,sender_id,state)
    VALUES(LEAST($1::text,$2::text),GREATEST($1::text,$2::text),$1,$3)
    ON CONFLICT(user_a,user_b) DO UPDATE SET state=EXCLUDED.state,updated_at=now()`,
  [sender, recipient, state]);
}

/** Caller holds lockDirectPair and has checked blocks in the same transaction. */
export async function respondToRequest(db: DB, actor: string, partner: string, action: 'accept' | 'decline') {
  const current = await getRequestState(actor, partner, db);
  if (current !== 'incoming') throw new SocialError('REQUEST_UNAVAILABLE');
  const state = action === 'accept' ? 'accepted' : 'declined';
  await saveRequest(db, partner, actor, state);
  return state;
}

/** Must run in the same transaction as the DM, after lockDirectPair and block checks. */
export async function prepareDirectSend(db: DB, actor: string, partner: string) {
  const state = await getRequestState(actor, partner, db);
  if (state === 'outgoing') throw new SocialError('REQUEST_PENDING');
  if (state === 'declined') throw new SocialError('REQUEST_DECLINED');
  if (state === 'none') {
    // Re-check the relationship under the pair lock; an unfollow may have won the race.
    const { rows } = await db.query(`
      SELECT 1 FROM user_follows f JOIN users u ON u.id=f.following_id
      WHERE f.follower_id=$1 AND f.following_id=$2
        AND (u.status IS NULL OR u.status='active')`, [actor, partner]);
    if (!rows.length) throw new SocialError('CONTACT_UNAVAILABLE');
  }
  if (state === 'none') await saveRequest(db, actor, partner, 'pending');
  if (state === 'incoming') await saveRequest(db, partner, actor, 'accepted');
  return { requestState: state === 'none' ? 'outgoing' : 'accepted' };
}
