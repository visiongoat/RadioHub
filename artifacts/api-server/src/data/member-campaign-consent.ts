import { getPostgresPool } from '../postgres-runtime';

// Keep this choice separate from OS permission, the account-wide push switch and
// the guest's installation. An absent value means we have not asked this member.
const master = "source->'notificationSettings'->'pushEnabled' IS DISTINCT FROM 'false'::jsonb";
const choice = "source->'notificationSettings'->'campaignPushEnabled'";
const state = `CASE WHEN jsonb_typeof(${choice})='boolean' THEN (${choice})::boolean END`;
const fields = `${state} AS enabled, (${master}) AS "pushEnabled"`;
type Consent = { enabled: boolean | null; pushEnabled: boolean };

export async function readMemberCampaignConsent(owner: string): Promise<Consent | undefined> {
  const { rows } = await getPostgresPool().query<Consent>(`SELECT ${fields} FROM users WHERE id=$1`, [owner]);
  return rows[0];
}

export async function setMemberCampaignConsent(owner: string, enabled: boolean, previous: boolean | null) {
  // A stale prompt on another phone must not undo an intervening refusal.
  // Merge against the locked row so concurrent account settings survive.
  const { rows } = await getPostgresPool().query<Consent>(`
    UPDATE users SET source=jsonb_set(COALESCE(source,'{}'::jsonb),'{notificationSettings}',
      (CASE WHEN jsonb_typeof(source->'notificationSettings')='object' THEN source->'notificationSettings'
            ELSE '{}'::jsonb END)
        || jsonb_build_object('campaignPushEnabled',$2::boolean,'campaignPushChangedAt',now(),
                              'campaignPushConsentVersion',1)), updated_at=now()
    WHERE id=$1 AND (${state}) IS NOT DISTINCT FROM $3::boolean
      AND (NOT $2::boolean OR (${master}))
    RETURNING ${fields}`, [owner, enabled, previous]);
  return rows[0];
}
