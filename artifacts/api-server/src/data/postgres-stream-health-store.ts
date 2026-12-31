import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { stationVisibilityFields } from '../utils/station-visibility';

export interface HealthCandidate {
  id: string; url: string; urls: string[]; fingerprint: string;
  lastCheckTime: Date | null; lastCheckOk: boolean; token: string;
  availabilityCheckedAt: Date | null; availabilityOutcome: string | null;
  isListVisible: boolean; visibilityExpiresAt: Date | null;
}
export interface HealthObservation {
  outcome: 'healthy' | 'failed' | 'inconclusive'; reason: string;
  checkedAt: string; bytesRead: number;
}
const minutes = (n: number) => n * 60_000;
function streamInputs(row: Record<string, any>) {
  const urls = [...new Set([row.url, row.url_resolved].filter(value => typeof value === 'string' && value.trim()).map(value => value.trim()))];
  const fingerprint = createHash('sha256').update(JSON.stringify([urls, row.manual_edit_fields?.url === true])).digest('hex');
  return { urls, fingerprint };
}

function healthCandidate(row: Record<string, any>, token: string): HealthCandidate {
  return {
    id: row.id, url: row.url || '', ...streamInputs(row), token,
    lastCheckTime: row.last_check_time, lastCheckOk: row.last_check_ok,
    availabilityCheckedAt: row.availability_checked_at, availabilityOutcome: row.availability_outcome,
    isListVisible: row.is_list_visible, visibilityExpiresAt: row.visibility_expires_at,
  };
}

/** Small transactions only: no stream socket or long-lived DB lock in this store. */
export class PostgresStreamHealthStore {
  constructor(private pool: pg.Pool) {}

  async claim(now = new Date()): Promise<HealthCandidate[]> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout='2s'; SET LOCAL lock_timeout='500ms'");
      // Durable quota shared by replicas and restarts, not an in-process flag.
      const gate = await client.query(`UPDATE station_stream_health_control
        SET next_run_at=$1::timestamptz+interval '2 minutes',last_run_at=$1
        WHERE id=1 AND next_run_at<=$1 RETURNING id`, [now]);
      if (!gate.rowCount) { await client.query('COMMIT'); return []; }
      // Gradual seeding includes broken records, so they can recover. No DDL,
      // archive scan or full source JSON hydration occurs during application boot.
      await client.query(`INSERT INTO station_stream_health(station_id,next_check_at)
        SELECT s.id,$1 FROM stations s WHERE NOT EXISTS
          (SELECT 1 FROM station_stream_health h WHERE h.station_id=s.id)
        ORDER BY s.last_check_ok,s.id LIMIT 500 ON CONFLICT DO NOTHING`, [now]);
      const token = randomUUID();
      const result = await client.query(`WITH due AS (
        SELECT station_id FROM station_stream_health WHERE next_check_at<=$1
          AND (lease_until IS NULL OR lease_until<$1)
        ORDER BY next_check_at,station_id LIMIT 12 FOR UPDATE SKIP LOCKED
      ), claimed AS (
        UPDATE station_stream_health h SET lease_token=$2,lease_until=$1::timestamptz+interval '10 minutes'
        FROM due WHERE h.station_id=due.station_id RETURNING h.station_id
      ) SELECT s.id,s.url,s.url_resolved,s.manual_edit_fields,s.last_check_time,s.last_check_ok,
        s.availability_checked_at,s.availability_outcome,s.is_list_visible,s.visibility_expires_at
        FROM claimed JOIN stations s ON s.id=claimed.station_id`, [now, token]);
      await client.query('COMMIT');
      return result.rows.map(row => healthCandidate(row, token));
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  // Manual checks share the worker's per-station lease and evidence policy.
  // Never hold a transaction open while contacting a broadcaster.
  async claimOne(id: string, now = new Date()): Promise<HealthCandidate | 'missing' | 'blocked' | 'busy'> {
    const token = randomUUID();
    const result = await this.pool.query(`
      WITH target AS (
        SELECT id,url,url_resolved,manual_edit_fields,last_check_time,last_check_ok,
          availability_checked_at,availability_outcome,is_list_visible,visibility_expires_at
        FROM stations WHERE id=$1 FOR UPDATE
      ), claim AS (
        INSERT INTO station_stream_health(station_id,next_check_at,lease_token,lease_until)
        SELECT id,$2,$3,$2::timestamptz+interval '30 seconds' FROM target
        WHERE NOT (manual_edit_fields->>'isListVisible' IS NOT DISTINCT FROM 'true' AND is_list_visible IS FALSE)
          AND NOT (manual_edit_fields->>'lastCheckOk' IS NOT DISTINCT FROM 'true' AND last_check_ok IS FALSE)
        ON CONFLICT (station_id) DO UPDATE SET lease_token=EXCLUDED.lease_token,lease_until=EXCLUDED.lease_until
        WHERE (station_stream_health.lease_until IS NULL OR station_stream_health.lease_until<$2)
          AND (station_stream_health.checked_at IS NULL OR station_stream_health.checked_at<$2::timestamptz-interval '10 seconds')
        RETURNING station_id
      )
      SELECT target.*,claim.station_id AS claimed FROM target LEFT JOIN claim ON target.id=claim.station_id`,
      [id,now,token]);
    const row = result.rows[0];
    if (!row) return 'missing';
    if (!row.claimed) return (row.manual_edit_fields?.isListVisible && row.is_list_visible === false) ||
      (row.manual_edit_fields?.lastCheckOk && row.last_check_ok === false) ? 'blocked' : 'busy';
    return healthCandidate(row, token);
  }

  async complete(candidate: HealthCandidate, observation: HealthObservation, now = new Date()): Promise<boolean> {
    const checkedAt = new Date(observation.checkedAt);
    if (!Number.isFinite(checkedAt.getTime()) || Math.abs(+now - +checkedAt) > minutes(5) ||
        !['healthy','failed','inconclusive'].includes(observation.outcome) ||
        !Number.isInteger(observation.bytesRead) || observation.bytesRead < 0 || observation.bytesRead > 65_536) {
      throw new Error('Invalid bounded stream-health evidence');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL statement_timeout='2s'; SET LOCAL lock_timeout='500ms'");
      // Same station -> queue lock order as catalog URL/provider updates.
      // Inverting this order would deadlock a sync against probe completion.
      const s = (await client.query(`SELECT id,url,url_resolved,last_check_ok,last_check_time,manual_edit_fields,
        is_list_visible,visibility_expires_at,availability_outcome,availability_checked_at
        FROM stations WHERE id=$1 FOR UPDATE`, [candidate.id])).rows[0];
      if (!s) { await client.query('COMMIT'); return false; }
      const h = (await client.query(`SELECT * FROM station_stream_health
        WHERE station_id=$1 AND lease_token=$2 AND lease_until>$3 FOR UPDATE`,
      [candidate.id, candidate.token, now])).rows[0];
      if (!h) { await client.query('COMMIT'); return false; }
      const sameUrl = streamInputs(s).fingerprint === candidate.fingerprint;
      const sameHealth = s.last_check_ok === candidate.lastCheckOk &&
        (s.last_check_time?.getTime() ?? null) === (candidate.lastCheckTime?.getTime() ?? null);
      const sameLocalEvidence = s.availability_outcome === candidate.availabilityOutcome &&
        (s.availability_checked_at?.getTime() ?? null) === (candidate.availabilityCheckedAt?.getTime() ?? null) &&
        s.is_list_visible === candidate.isListVisible &&
        (s.visibility_expires_at?.getTime() ?? null) === (candidate.visibilityExpiresAt?.getTime() ?? null);
      const manuallyHidden = (s.manual_edit_fields?.isListVisible && s.is_list_visible === false) ||
        (s.manual_edit_fields?.lastCheckOk && s.last_check_ok === false);
      const eligible = sameUrl && sameHealth && sameLocalEvidence && !manuallyHidden &&
        (!s.last_check_time || +checkedAt >= +s.last_check_time) &&
        (!s.availability_checked_at || +checkedAt >= +s.availability_checked_at);
      const priorSameUrl = h.stream_fingerprint === candidate.fingerprint && h.first_failure_at &&
        +now - +h.first_failure_at <= minutes(24 * 60) && !(s.last_check_ok === true &&
        s.last_check_time && +s.last_check_time > +h.first_failure_at) && !(s.availability_outcome === 'healthy' &&
        s.availability_checked_at && +s.availability_checked_at >= +h.first_failure_at);
      let failures = priorSameUrl ? h.failure_count : 0;
      let firstFailure: Date | null = priorSameUrl ? h.first_failure_at : null;
      let health: boolean | null = null;
      let visible = stationVisibilityFields(s,+now).isListVisible;
      let expires = s.visibility_expires_at;
      let next = new Date(+now + minutes(6 * 60));
      if (!eligible) {
        failures = 0; firstFailure = null; next = new Date(+now + minutes(15));
        if (!sameUrl && !manuallyHidden) { visible = true; expires = null; }
      } else if (observation.outcome === 'healthy') {
        health = true; failures = 0; firstFailure = null;
        visible = true; expires = null;
        next = new Date(+now + minutes(7 * 24 * 60));
      } else if (observation.outcome === 'failed') {
        if (!firstFailure) { firstFailure = now; failures = 1; }
        else if (+now - +firstFailure >= minutes(10)) failures = 2;
        if (failures >= 2) { health = false; visible = false; expires = new Date(+now + minutes(24 * 60)); next = new Date(+now + minutes(12 * 60)); }
        else next = new Date(+now + minutes(15));
      } else {
        // A timeout/geo-block/429 is not proof of a dead station. Break the
        // consecutive-failure chain and release an old exclusion: uncertainty
        // cannot keep a station hidden when the reported endpoint may work.
        failures = 0; firstFailure = null;
        visible = true; expires = null;
      }
      const changed = stationVisibilityFields(s,+now).isListVisible !== visible;
      if (health !== null) {
        // Preserve articles, logos, votes, favorites, manual noIndex and archive.
        // Health sampling alone must not bump sitemap content lastmod.
        await client.query(`UPDATE stations SET source=COALESCE(source,'{}'::jsonb) || $2::jsonb WHERE id=$1`,
        [candidate.id, JSON.stringify({
          streamHealth: { actor: 'bounded-local-probe', outcome: observation.outcome,
            checkedAt: checkedAt.toISOString(), reason: observation.reason.slice(0,80) },
        })]);
      }
      if (!manuallyHidden && (eligible || !sameUrl || s.is_list_visible !== visible)) {
        await client.query(`UPDATE stations SET is_list_visible=$2,visibility_expires_at=$3,
          availability_outcome=$4,availability_checked_at=$5 WHERE id=$1`,
        [candidate.id,visible,expires,eligible ? observation.outcome : 'inconclusive',checkedAt]);
      }
      await client.query(`UPDATE station_stream_health SET lease_token=NULL,lease_until=NULL,
        next_check_at=$3,stream_url=$4,checked_at=$5,outcome=$6,failure_count=$7,
        first_failure_at=$8,reason=$9,bytes_read=$10,stream_fingerprint=$11 WHERE station_id=$1 AND lease_token=$2`,
      [candidate.id,candidate.token,next,candidate.url,checkedAt,eligible ? observation.outcome : 'inconclusive',
        failures,firstFailure,eligible ? observation.reason.slice(0,80) : 'concurrent-station-change',observation.bytesRead,candidate.fingerprint]);
      await client.query('COMMIT');
      return changed;
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  }

  async finishBatch(summary: Record<string, number | boolean>, pause: boolean, now = new Date()): Promise<void> {
    await this.pool.query(`UPDATE station_stream_health_control SET summary=$1::jsonb,
      next_run_at=CASE WHEN $2 THEN greatest(next_run_at,$3::timestamptz+interval '15 minutes') ELSE next_run_at END WHERE id=1`,
    [JSON.stringify(summary),pause,now]);
  }
}
