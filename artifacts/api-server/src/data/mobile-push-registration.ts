import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getPostgresPool } from '../postgres-runtime';

export function installationHash(key: unknown): string | null {
  return typeof key === 'string' && /^[a-f0-9]{64}$/.test(key)
    ? createHash('sha256').update(key).digest('hex') : null;
}

// The native iOS HTTP client uses CFBundleVersion. Do not treat arbitrary
// browsers, other apps or unrecognised versions as old MegaRadio devices.
export function iosPushBuild(platform: unknown, userAgent?: string): number | null {
  if (platform !== 'ios') return null;
  const build = /^MegaRadio\/([1-9]\d{0,8}) CFNetwork\/[\d.]+(?: Darwin\/[\d.]+)?$/.exec(userAgent ?? '');
  return build ? Number(build[1]) : null;
}

type Registration = {
  token: string; userId: string | null; platform: 'android' | 'ios'; tokenType: string;
  iosBuild?: number | null; deviceName?: string; country?: string; language?: string;
  installation?: string | null; guestOptIn?: boolean;
};

async function withInstallationLock(installation: string | null, operation: (client: PoolClient) => Promise<boolean>) {
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    // Acquire the lock before taking the snapshot used for the write.
    if (installation) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [installation]);
    const success = await operation(client);
    await client.query(success ? 'COMMIT' : 'ROLLBACK');
    return success;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function registerMobilePush(input: Registration): Promise<boolean> {
  const installation = input.installation || null;
  const guest = input.guestOptIn === true;
  if (guest && (input.userId || !installation || input.tokenType !== 'expo')) return false;
  return withInstallationLock(installation, async client => {
    if (installation) {
      // Serialize token rotation with consent changes. A delayed guest request
      // cannot retire a member's token, even if it supplies a different token.
      if (!input.userId && (await client.query(
        'SELECT 1 FROM push_tokens WHERE installation_hash=$1 AND is_active AND user_id IS NOT NULL', [installation],
      )).rowCount) {
        return false;
      }
      await client.query(`UPDATE push_tokens SET is_active=false, guest_opt_in_at=NULL, inactive_reason='rotation', updated_at=now()
        WHERE installation_hash=$1 AND token<>$2 AND is_active`, [installation, input.token]);
    }
    const result = await client.query(`INSERT INTO push_tokens
      (id,token,user_id,platform,token_type,device_name,country,language,installation_hash,guest_opt_in_at,ios_build)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $10 THEN now() END,$11)
      ON CONFLICT(token) DO UPDATE SET user_id=EXCLUDED.user_id,platform=EXCLUDED.platform,
        token_type=EXCLUDED.token_type,device_name=EXCLUDED.device_name,country=EXCLUDED.country,
        language=EXCLUDED.language,ios_build=EXCLUDED.ios_build,is_active=true,updated_at=now(),
        installation_hash=EXCLUDED.installation_hash, inactive_reason=NULL,
        guest_opt_in_at=CASE WHEN $10 THEN COALESCE(push_tokens.guest_opt_in_at,now()) END
      WHERE EXCLUDED.user_id IS NOT NULL
        OR ($10 AND NOT push_tokens.is_active AND push_tokens.installation_hash=EXCLUDED.installation_hash)
        OR (push_tokens.user_id IS NULL AND
        (push_tokens.installation_hash IS NULL OR push_tokens.installation_hash=EXCLUDED.installation_hash))`,
      [randomUUID(),input.token,input.userId || null,input.platform,input.tokenType,input.deviceName || '',
        input.country || '',input.language || '',installation,guest,input.iosBuild ?? null]);
    return Boolean(result.rowCount);
  });
}

// A device can relinquish its own binding even after logout or token rotation.
// Neither a user ID nor an Expo address alone authorizes this operation.
export async function releaseMobilePush(installation: string, owner: string | null, reason: 'permission' | 'guest-off' | 'account-off' | 'logout') {
  await withInstallationLock(installation, async client => {
    await client.query(`UPDATE push_tokens SET is_active=false,guest_opt_in_at=NULL,
      user_id=CASE WHEN $3='logout' THEN NULL ELSE user_id END,inactive_reason=$3,updated_at=now()
      WHERE installation_hash=$1 AND user_id IS NOT DISTINCT FROM $2::text AND (is_active OR $3='logout')`,
      [installation,owner,reason]);
    return true;
  });
}
