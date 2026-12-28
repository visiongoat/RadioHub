import type { PoolClient } from 'pg';
import type { stationCaseInput, stationCaseReview } from '@workspace/api-zod';
import { getPostgresPool } from '../postgres-runtime';

type Submission = ReturnType<typeof stationCaseInput.parse>;
type Review = ReturnType<typeof stationCaseReview.parse>;

export function homepageDomain(homepage: string | null): string | null {
  if (!homepage) return null;
  try {
    const url = new URL(homepage);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return (
      url.hostname
        .toLowerCase()
        .replace(/^www\./, '')
        .replace(/\.$/, '') || null
    );
  } catch {
    return null;
  }
}

async function transaction<T>(work: (db: PoolClient) => Promise<T>) {
  const db = await getPostgresPool().connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

// A catalog homepage can be supplied by a third party. An exact match is only
// an admin signal, never proof of authority or a grant of station permissions.
async function insertRequest(db: PoolClient, id: string, input: Submission, language: string) {
  const station = input.stationId
    ? (await db.query('SELECT name,homepage FROM stations WHERE id=$1 FOR SHARE', [input.stationId])).rows[0]
    : { name: 'MegaRadio', homepage: null };
  if (!station) return 'missing';
  const verified = input.kind !== 'rights';
  const matches = verified && homepageDomain(station.homepage) === input.email.split('@')[1];
  const result = await db.query(
    `
    INSERT INTO station_requests (id,station_id,station_name,homepage,kind,name,email,details,email_verified_at,domain_match,language,content_url,proposed_changes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CASE WHEN $9 THEN now() END,$10,$11,$12,$13::jsonb)
    ON CONFLICT DO NOTHING`,
    [
      id,
      input.stationId,
      station.name,
      station.homepage,
      input.kind,
      input.name,
      input.email,
      input.details,
      verified,
      matches,
      language,
      input.contentUrl,
      input.changes ? JSON.stringify(input.changes) : null,
    ],
  );
  if (!result.rowCount) return 'duplicate';
  await enqueue(db, id, 'receipt');
  if (!verified) {
    // Keep distinct evidence immediately visible to admins but pace automatic
    // mail to unverified recipients. The address lock is held by beginStationRequest.
    await db.query(
      `
      UPDATE station_request_mail SET next_attempt_at=GREATEST(now(), (
        SELECT max(coalesce(m.accepted_at,m.next_attempt_at)) + interval '1 minute'
        FROM station_request_checks c
        JOIN station_request_mail m ON m.request_id=c.id AND m.event='receipt'
        WHERE c.recipient_hash=(SELECT recipient_hash FROM station_request_checks WHERE id=$1)
          AND c.id<>$1
      )) WHERE request_id=$1 AND event='receipt'`,
      [id],
    );
  }
  return 'submitted';
}

// The case and its notification commit together. Messages never include notes
// or the reporter's free-text input, even if an address has been verified.
async function enqueue(db: PoolClient, id: string, event: string, reason?: string) {
  await db.query('INSERT INTO station_request_mail(id,request_id,event,public_reason) VALUES($1,$2,$3,$4)', [
    id + '-' + event,
    id,
    event,
    reason,
  ]);
}

type Check = {
  id: string;
  input: Submission;
  language: string;
  recipientHash: string;
  inputHash: string;
  otpHash: string | null;
};
export async function beginStationRequest(check: Check) {
  return transaction(async (db) => {
    await db.query("DELETE FROM station_request_checks WHERE created_at < now() - interval '1 hour'");
    const { id, input, recipientHash, inputHash, otpHash } = check;
    // Serialize across replicas. Reports have a separate key from code delivery.
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [recipientHash]);
    if (input.kind !== 'rights') {
      const {
        rows: [recent],
      } = await db.query(
        `SELECT count(*) >= 5 OR
        max(created_at) > now() - interval '60 seconds' AS limited
        FROM station_request_checks WHERE recipient_hash=$1 AND created_at > now() - interval '1 hour'`,
        [recipientHash],
      );
      if (recent.limited) return 'limited';
      if (!(await db.query('SELECT 1 FROM stations WHERE id=$1', [input.stationId])).rowCount)
        return 'missing';
    }
    const result = await db.query(
      `INSERT INTO station_request_checks (id,recipient_hash,input_hash,otp_hash,language)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
      [id, recipientHash, inputHash, otpHash, check.language],
    );
    if (!result.rowCount) return 'used';
    if (input.kind === 'rights') {
      // Suppress only identical pending reports during the retry window. A
      // different explanation, station or piece of evidence is a new report.
      const recent = await db.query(
        `SELECT 1 FROM station_request_checks c
         JOIN station_requests r ON r.id=c.id
         WHERE c.recipient_hash=$1 AND c.input_hash=$2 AND c.created_at>now()-interval '10 minutes'
           AND r.kind='rights' AND r.status IN ('pending','review') LIMIT 1`,
        [recipientHash, inputHash],
      );
      if (recent.rowCount) return 'duplicate';
      return insertRequest(db, id, input, check.language);
    }
    return 'verify';
  });
}

export async function verifyStationRequest(
  id: string,
  input: Submission,
  inputHash: string,
  otpHash: string,
) {
  if (input.kind === 'rights') return 'invalid';
  return transaction(async (db) => {
    // Checking and consuming are atomic. Retain the spent row for send limits.
    const {
      rows: [attempt],
    } = await db.query(
      `UPDATE station_request_checks
      SET attempts=attempts+1, otp_hash=CASE WHEN otp_hash=$3 THEN NULL ELSE otp_hash END
      WHERE id=$1 AND input_hash=$2 AND otp_hash IS NOT NULL AND attempts<5
        AND created_at > now() - interval '10 minutes'
      RETURNING otp_hash IS NULL AS valid,attempts,language`,
      [id, inputHash, otpHash],
    );
    if (!attempt) return 'expired';
    if (!attempt.valid) return attempt.attempts >= 5 ? 'expired' : 'invalid';
    return insertRequest(db, id, input, attempt.language);
  });
}

export async function listStationRequests(status: string, kind: string, page: number, search: string) {
  const db = getPostgresPool();
  const filter = `WHERE ($1='' OR r.status=$1) AND ($2='' OR r.kind=$2)
    AND ($3='' OR strpos(lower(concat_ws(' ',r.station_name,r.name,r.email,r.id,r.content_url)),lower($3))>0)`;
  const args = [status, kind, search];
  const limit = 25;
  const {
    rows: [count],
  } = await db.query('SELECT count(*)::int AS total FROM station_requests r ' + filter, args);
  const { rows } = await db.query(
    `SELECT r.*,s.slug,s.id IS NOT NULL AS listed,
    (SELECT jsonb_agg(jsonb_build_object('event',m.event,'reason',m.public_reason,
       'acceptedAt',m.accepted_at,'attempts',m.attempts) ORDER BY m.created_at)
       FROM station_request_mail m WHERE m.request_id=r.id) AS mail,
    (SELECT a.email FROM station_requests a WHERE a.station_id=r.station_id
      AND a.status='approved' AND a.kind='claim') AS current_contact
    FROM station_requests r LEFT JOIN stations s ON s.id=r.station_id ${filter}
    ORDER BY r.created_at DESC,r.id LIMIT $4 OFFSET $5`,
    [...args, limit, (page - 1) * limit],
  );
  return { requests: rows, total: count.total, limit };
}

// Notify only a previously approved, verified station contact. Never disclose
// the reporter, their evidence or the existence of a rights report.
export async function reserveContactNotice(id: string) {
  const {
    rows: [contact],
  } = await getPostgresPool().query<{ email: string; station_name: string }>(
    `
    UPDATE station_requests owner SET last_notice_at=now()
    FROM station_requests incoming
    WHERE incoming.id=$1 AND incoming.station_id=owner.station_id
      AND incoming.kind IN ('claim','update','remove') AND incoming.email_verified_at IS NOT NULL
      AND owner.kind='claim' AND owner.status='approved' AND owner.email_verified_at IS NOT NULL
      AND owner.email<>incoming.email
      AND (owner.last_notice_at IS NULL OR owner.last_notice_at < now() - interval '24 hours')
    RETURNING owner.email, owner.station_name`,
    [id],
  );
  return contact;
}

export function reviewStationRequest(id: string, actor: string, review: Review) {
  return transaction(async (db) => {
    const {
      rows: [item],
    } = await db.query(
      `SELECT status,kind,station_id,jsonb_array_length(history) AS version
      FROM station_requests WHERE id=$1 FOR UPDATE`,
      [id],
    );
    if (!item) return 'missing';
    if (item.version !== review.version) return 'stale';
    const revoking = review.status === 'revoked';
    if (
      revoking
        ? item.kind !== 'claim' || item.status !== 'approved'
        : !['pending', 'review'].includes(item.status)
    )
      return 'stale';
    if (
      review.status === 'approved' &&
      item.kind === 'claim' &&
      !(await db.query('SELECT 1 FROM stations WHERE id=$1 FOR SHARE', [item.station_id])).rowCount
    )
      return 'missing';
    const event = {
      actor,
      status: review.status,
      note: review.note,
      authorityChecked: review.authorityChecked,
      at: new Date().toISOString(),
    };
    await db.query(
      `UPDATE station_requests SET status=$2, updated_at=now(),
      history=history || $3::jsonb WHERE id=$1`,
      [id, review.status, JSON.stringify([event])],
    );
    if (review.status !== 'review') await enqueue(db, id, review.status, review.publicReason);
    return 'saved';
  });
}

// Separate from approval and deletion. An unrelated merge, a missing station,
// a namesake, or an admin checkbox alone cannot prove catalog removal.
export function confirmStationRemoval(id: string, actor: string) {
  return transaction(async (db) => {
    const item = (
      await db.query(
        `SELECT station_id, created_at FROM station_requests
       WHERE id=$1 AND kind IN ('remove','rights') AND status='approved'
         AND station_id IS NOT NULL AND removal_record IS NULL FOR UPDATE`,
        [id],
      )
    ).rows[0];
    if (!item) return 'stale';
    const proof = (
      await db.query(
        `SELECT id,deleted_at FROM station_blacklist
       WHERE source->>'_id'=$1 AND deleted_at >= $2
         AND NULLIF(source#>>'{mergeAudit,survivorId}','') IS NULL
         AND NOT EXISTS (SELECT 1 FROM stations WHERE id=$1)
       ORDER BY deleted_at DESC LIMIT 1 FOR SHARE`,
        [item.station_id, item.created_at],
      )
    ).rows[0];
    if (!proof) return 'unconfirmed';
    const record = {
      actor,
      checkedAt: new Date().toISOString(),
      deletedAt: proof.deleted_at,
      blacklistId: proof.id,
    };
    await db.query('UPDATE station_requests SET removal_record=$2, updated_at=now() WHERE id=$1', [
      id,
      JSON.stringify(record),
    ]);
    await enqueue(db, id, 'removed');
    return 'saved';
  });
}
