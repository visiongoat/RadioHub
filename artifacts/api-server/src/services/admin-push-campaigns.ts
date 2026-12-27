import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { getPostgresPool } from '../postgres-runtime';
import { expoPushRequest } from './expo-push-client';
import { recordPushTicket } from './push-receipts';

type Copy = { title: string; body: string };
type Draft = {
  name: string;
  translations: Record<string, Copy>;
  fallbackLanguage: string;
  stationId: string | null;
};
type TargetConfig = { id: string; userId: string; label: string };
type Device = TargetConfig & { platform: 'ios' | 'android'; language: string; token: string };
type AudienceKind = 'all' | 'members' | 'guests';
type Recipient = { id: string; iosBuild?: number | null; userId: string | null; guestInstallation?: string | null; platform: string; language: string };
type Delivery = Omit<Device, 'label' | 'userId'> & { userId: string | null; deliveryId?: string };
type AudiencePlatform = 'all' | 'ios' | 'android';
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const languagePattern = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tokenPattern = '^(ExponentPushToken|ExpoPushToken)\\[[A-Za-z0-9_-]+\\]$';
const localeSql = "lower(replace(trim(p.language), '_', '-'))";
const languageSql = `CASE WHEN ${localeSql} ~ '^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$' THEN split_part(${localeSql}, '-', 1) END`;
const pushEligible = `p.is_active AND p.token_type = 'expo' AND p.platform IN ('ios', 'android')
  AND p.token ~ '${tokenPattern}' AND (
    (u.id IS NOT NULL AND u.source->'notificationSettings'->'pushEnabled' IS DISTINCT FROM 'false'::jsonb
      AND u.source->'notificationSettings'->'campaignPushEnabled'='true'::jsonb)
    OR (p.user_id IS NULL AND p.guest_opt_in_at IS NOT NULL AND p.installation_hash IS NOT NULL)
  )`;
const kindSql = "CASE WHEN p.user_id IS NULL THEN 'guests' ELSE 'members' END";
const audienceFilters = `($1::text IS NULL OR (${languageSql})=$1)
  AND ($2::text='all' OR p.platform=$2)
  AND ($3::text='all' OR (${kindSql})=$3)
  AND ($4::int IS NULL OR (p.platform='ios' AND p.ios_build < $4))`;

export function normalizePushLocale(value: unknown): string {
  const locale = typeof value === 'string' ? value.trim().toLowerCase().replaceAll('_', '-') : '';
  return languagePattern.test(locale) ? locale : '';
}

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const boundedText = (value: unknown, max: number) =>
  typeof value === 'string' && !value.includes('\0') && value.trim().length <= max ? value.trim() : '';

export function parseCampaignDraft(value: unknown): Draft | null {
  if (!object(value) || !object(value.translations)) return null;
  const name = boundedText(value.name, 100);
  const fallbackLanguage = boundedText(value.fallbackLanguage, 24);
  const stationId = value.stationId === null ? null : boundedText(value.stationId, 128);
  const entries = Object.entries(value.translations);
  if (!name || !languagePattern.test(fallbackLanguage) || !Object.hasOwn(value.translations, fallbackLanguage)
      || entries.length > 20 || (stationId !== null && !idPattern.test(stationId))) return null;

  const translations: Record<string, Copy> = {};
  for (const [locale, copy] of entries) {
    if (!languagePattern.test(locale) || !object(copy)) return null;
    const title = boundedText(copy.title, 80);
    const body = boundedText(copy.body, 240);
    if (!title || !body) return null;
    translations[locale] = { title, body };
  }
  return { name, translations, fallbackLanguage, stationId };
}

/** The server must know the specific device and its QA account. No default audience. */
export function configuredCampaignTargets(raw = process.env.PUSH_CAMPAIGN_TEST_DEVICES): TargetConfig[] {
  try {
    const value: unknown = JSON.parse(raw || '[]');
    if (!Array.isArray(value) || value.length > 10) return [];
    const result: TargetConfig[] = [];
    for (const row of value) {
      if (!object(row)) return [];
      const id = boundedText(row.id, 128);
      const userId = boundedText(row.userId, 128);
      const label = boundedText(row.label, 80);
      if (!idPattern.test(id) || !idPattern.test(userId) || !label || result.some(target => target.id === id)) return [];
      result.push({ id, userId, label });
    }
    return result;
  } catch { return []; }
}

async function eligibleDevices(config = configuredCampaignTargets(), db: Pick<PoolClient, 'query'> = getPostgresPool()): Promise<Device[]> {
  if (!config.length) return [];
  const { rows } = await db.query<Omit<Device, 'label'>>(
    `SELECT p.id, p.user_id AS "userId", p.platform, p.language, p.token
       FROM push_tokens p JOIN users u ON u.id = p.user_id
      WHERE p.id = ANY($1::text[]) AND ${pushEligible}`,
    [config.map(target => target.id)],
  );
  return config.flatMap(target => {
    const device = rows.find(row => row.id === target.id && row.userId === target.userId);
    return device ? [{ ...device, label: target.label }] : [];
  });
}

export async function listCampaignTargets() {
  return (await eligibleDevices()).map(({ id, label, platform, language }) => ({ id, label, platform, language }));
}

const fields = `id, name, translations, fallback_language AS "fallbackLanguage", station_id AS "stationId",
  state, target_device_ids AS "targetDeviceIds", scheduled_at AS "scheduledAt", created_at AS "createdAt",
  accepted_count AS "acceptedCount", failed_count AS "failedCount", skipped_count AS "skippedCount", uncertain_count AS "uncertainCount",
  before_ios_build AS "beforeIosBuild", continuation_of AS "continuationOf",
  audience_kind AS "audienceKind", audience_language AS "audienceLanguage", audience_platform AS "audiencePlatform",
  COALESCE(target_count, cardinality(target_device_ids)) AS "targetCount"`;

// An explicit follow-up to a recent, unfiltered iOS broadcast. Keep the
// original immutable. Its recipients predate installation IDs in some cases.
const canExtend = `c.state='sent' AND c.continuation_of IS NULL AND c.audience_platform='ios'
  AND c.audience_kind IN ('all','members') AND c.audience_language IS NULL
  AND c.before_ios_build IS NULL AND c.finished_at > now() - interval '24 hours'`;
const remainingIos = `FROM push_tokens p LEFT JOIN users u ON u.id=p.user_id
  WHERE p.platform='ios' AND ${pushEligible} AND NOT EXISTS (
    SELECT 1 FROM admin_push_campaign_recipients prev
    JOIN admin_push_campaigns parent ON parent.id=prev.campaign_id
    JOIN push_tokens prior ON prior.id=prev.push_token_id
    WHERE (parent.id=c.id OR parent.continuation_of=c.id)
      AND (prev.push_token_id=p.id OR prev.user_id=p.user_id
        OR prev.guest_installation_hash=p.installation_hash OR prior.installation_hash=p.installation_hash)
  )`;

export async function listPushCampaigns() {
  return (await getPostgresPool().query(`SELECT ${fields},
    CASE WHEN ${canExtend} THEN (SELECT count(*)::int ${remainingIos}) END AS "remainingIos",
    counts.*, COALESCE(segments.delivery, '[]'::jsonb) AS delivery
    FROM (SELECT * FROM admin_push_campaigns ORDER BY created_at DESC, id DESC LIMIT 100) c
    CROSS JOIN LATERAL (
      SELECT count(*) FILTER(WHERE r.opened_at IS NOT NULL)::int AS "openedCount",
        count(*) FILTER(WHERE r.provider_state='provider_accepted')::int AS "providerAcceptedCount",
        count(*) FILTER(WHERE r.provider_state='error')::int AS "providerFailedCount",
        count(*) FILTER(WHERE r.provider_state='pending')::int AS "providerPendingCount",
        count(*) FILTER(WHERE r.provider_state='expired')::int AS "providerExpiredCount"
      FROM admin_push_campaign_recipients r WHERE r.campaign_id=c.id
    ) counts
    CROSS JOIN LATERAL (
      SELECT jsonb_agg(to_jsonb(d) ORDER BY d.platform,d.kind,d.language,d."iosBuild") AS delivery FROM (
        SELECT platform, CASE WHEN user_id IS NULL THEN 'guests' ELSE 'members' END AS kind,
          nullif(split_part(language,'-',1),'') AS language, ios_build AS "iosBuild", count(*)::int AS targeted,
          count(*) FILTER(WHERE provider_state='provider_accepted')::int AS accepted,
          count(*) FILTER(WHERE provider_state='error')::int AS errors,
          count(*) FILTER(WHERE opened_at IS NOT NULL)::int AS opened
        FROM admin_push_campaign_recipients WHERE campaign_id=c.id AND platform IS NOT NULL GROUP BY 1,2,3,4
      ) d
    ) segments ORDER BY c.created_at DESC, c.id DESC`)).rows;
}

export async function listCampaignAudiences() {
  type Segment = { iosBuild: number | null; platform: 'ios' | 'android'; kind: 'members' | 'guests'; language: string | null;
    status: 'eligible' | 'inactive' | 'permission' | 'guest-off' | 'disabled' | 'unconfirmed' | 'member-unconfirmed' | 'member-off' | 'unsupported'; devices: number };
  const { rows: segments } = await getPostgresPool().query<Segment>(
    `SELECT p.platform, ${languageSql} AS language, ${kindSql} AS kind,
       CASE WHEN ${pushEligible} THEN 'eligible'
         WHEN NOT p.is_active AND p.inactive_reason IN ('permission','guest-off') THEN p.inactive_reason
         WHEN NOT p.is_active AND p.inactive_reason='account-off' THEN 'disabled'
         WHEN NOT p.is_active THEN 'inactive'
         WHEN p.user_id IS NULL AND p.guest_opt_in_at IS NULL THEN 'unconfirmed'
         WHEN u.source->'notificationSettings'->'pushEnabled'='false'::jsonb THEN 'disabled'
         WHEN u.source->'notificationSettings'->'campaignPushEnabled'='false'::jsonb THEN 'member-off'
         WHEN u.id IS NOT NULL AND u.source->'notificationSettings'->'campaignPushEnabled' IS DISTINCT FROM 'true'::jsonb THEN 'member-unconfirmed'
         ELSE 'unsupported' END AS status, p.ios_build AS "iosBuild", count(*)::int AS devices
     FROM push_tokens p LEFT JOIN users u ON u.id=p.user_id GROUP BY 1,2,3,4,5 ORDER BY 1,2,3,4,5`,
  );
  const platforms = new Map<string, Pick<Segment, 'platform' | 'language' | 'devices'>>();
  for (const { platform, language, devices, status } of segments) {
    if (status !== 'eligible') continue;
    const key = platform + ':' + language;
    platforms.set(key, { platform, language, devices: devices + (platforms.get(key)?.devices || 0) });
  }
  const rows = [...platforms.values()];
  const counts = new Map<string, number>();
  let unknown = 0;
  for (const row of rows) {
    if (row.language) counts.set(row.language, (counts.get(row.language) ?? 0) + row.devices);
    else unknown += row.devices;
  }
  return { segments, platforms: rows, languages: [...counts].map(([language, devices]) => ({ language, devices })), unknown };
}

export async function savePushDraft(draft: Draft, id?: string) {
  const values = [id ?? randomUUID(), draft.name, JSON.stringify(draft.translations), draft.fallbackLanguage, draft.stationId];
  const query = id
    ? `UPDATE admin_push_campaigns SET name=$2, translations=$3::jsonb,
       fallback_language=$4, station_id=$5, updated_at=now() WHERE id=$1 AND state='draft'`
    : `INSERT INTO admin_push_campaigns (id, name, translations, fallback_language, station_id)
       VALUES ($1, $2, $3::jsonb, $4, $5)`;
  return (await getPostgresPool().query(`${query} RETURNING ${fields}`, values)).rows[0];
}

type Audience = { beforeIosBuild?: number; kind?: AudienceKind; language: string | null; platform?: AudiencePlatform; expectedCount: number };
type ScheduleResult = 'scheduled' | 'conflict' | 'unavailable-target' | 'audience-changed' | 'missing-translation';

async function saveSchedule(
  client: PoolClient, id: string, devices: Recipient[], at: Date, audience: Audience | null,
) {
  await client.query(`INSERT INTO admin_push_campaign_recipients
      (campaign_id, push_token_id, user_id, guest_installation_hash, platform, language, ios_build)
    SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::integer[])`,
  [id, devices.map(d => d.id), devices.map(d => d.userId), devices.map(d => d.guestInstallation ?? null),
    devices.map(d => d.platform), devices.map(d => normalizePushLocale(d.language)), devices.map(d => d.iosBuild ?? null)]);
  await client.query(`UPDATE admin_push_campaigns SET state='scheduled', scheduled_at=$2, target_device_ids=$3::text[],
    audience_language=$4, audience_platform=$5, target_count=$6, audience_kind=$7, before_ios_build=$8, updated_at=now() WHERE id=$1`,
  [id, at, audience ? [] : devices.map(device => device.id), audience?.language ?? null,
    audience ? audience.platform ?? 'all' : null, devices.length, audience?.kind ?? 'members', audience?.beforeIosBuild ?? null]);
}

export async function extendIosCampaign(id: string, expectedCount: number) {
  const client = await getPostgresPool().connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    // Serialize previews that are confirmed in two tabs at the same time.
    const parent = await client.query(`SELECT 1 FROM admin_push_campaigns c WHERE c.id=$1 AND ${canExtend} FOR UPDATE`, [id]);
    if (!parent.rowCount) return false;
    const { rows } = await client.query<Recipient>(`SELECT targets.* FROM admin_push_campaigns c
      CROSS JOIN LATERAL (
        SELECT p.id, p.user_id AS "userId", p.platform, p.language, p.ios_build AS "iosBuild",
          CASE WHEN p.user_id IS NULL THEN p.installation_hash END AS "guestInstallation" ${remainingIos}
      ) targets WHERE c.id=$1`, [id]);
    if (!rows.length || rows.length !== expectedCount) return false;
    const next = randomUUID();
    await client.query(`INSERT INTO admin_push_campaigns (id, name, translations, fallback_language, station_id, continuation_of)
      SELECT $2, left(name, 86) || ' · More iOS', translations, fallback_language, station_id, id
      FROM admin_push_campaigns WHERE id=$1`, [id, next]);
    await saveSchedule(client, next, rows, new Date(), { kind: 'all', language: null, platform: 'ios', expectedCount });
    await client.query('COMMIT');
    committed = true;
    return true;
  } finally {
    if (!committed) await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

export async function schedulePushCampaign(id: string, selection: string[] | Audience, at: Date, keepDraft = false): Promise<ScheduleResult> {
  const client = await getPostgresPool().connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    const { rows: [draft] } = await client.query<{ translations: Draft['translations'] }>(
      "SELECT translations FROM admin_push_campaigns WHERE id=$1 AND state='draft' FOR UPDATE", [id]);
    if (!draft) return 'conflict';

    if (Array.isArray(selection)) {
      const eligible = await eligibleDevices(configuredCampaignTargets(), client);
      const devices = eligible.filter(device => selection.includes(device.id));
      if (!selection.length || devices.length !== selection.length) return 'unavailable-target';
      let testCampaignId = id;
      if (keepDraft) {
        testCampaignId = randomUUID();
        await client.query(`INSERT INTO admin_push_campaigns (id, name, translations, fallback_language, station_id)
          SELECT $2, 'Test · ' || left(name, 93), translations, fallback_language, station_id
          FROM admin_push_campaigns WHERE id=$1`, [id, testCampaignId]);
      }
      await saveSchedule(client, testCampaignId, devices, at, null);
    } else {
      if (selection.language !== null && !Object.hasOwn(draft.translations, selection.language)) return 'missing-translation';
      const { rows: devices } = await client.query<Recipient>(
        `SELECT p.id, p.user_id AS "userId", p.platform, p.language, p.ios_build AS "iosBuild",
            CASE WHEN p.user_id IS NULL THEN p.installation_hash END AS "guestInstallation"
          FROM push_tokens p LEFT JOIN users u ON u.id=p.user_id
         WHERE ${pushEligible} AND ${audienceFilters}`, [selection.language, selection.platform ?? 'all', selection.kind ?? 'members', selection.beforeIosBuild ?? null]);
      if (!devices.length || devices.length !== selection.expectedCount) return 'audience-changed';
      await saveSchedule(client, id, devices, at, selection);
    }

    await client.query('COMMIT');
    committed = true;
    return 'scheduled';
  } finally {
    if (!committed) await client.query('ROLLBACK').catch(() => undefined);
    client.release();
  }
}

export async function cancelPushCampaign(id: string) {
  const result = await getPostgresPool().query(`UPDATE admin_push_campaigns
    SET state='cancelled', finished_at=now(), updated_at=now() WHERE id=$1 AND state='scheduled'`, [id]);
  return Boolean(result.rowCount);
}

export function campaignCopy(draft: Pick<Draft, 'translations' | 'fallbackLanguage'>, language: string): Copy {
  const locale = normalizePushLocale(language);
  const primary = locale.split('-')[0];
  const match = [locale, primary].find(code => Object.hasOwn(draft.translations, code));
  return draft.translations[match ?? draft.fallbackLanguage];
}

type ClaimedCampaign = Draft & {
  id: string;
  targetDeviceIds: string[];
  targetCount: number;
  audienceLanguage: string | null;
  audiencePlatform: AudiencePlatform | null;
  audienceKind: AudienceKind;
  beforeIosBuild: number | null;
  tracked: boolean;
};

async function listTestDeliveries(job: ClaimedCampaign): Promise<Delivery[]> {
  const [devices, { rows: receipts }] = await Promise.all([
    eligibleDevices(configuredCampaignTargets().filter(target => job.targetDeviceIds.includes(target.id))),
    getPostgresPool().query<{ id: string; pushTokenId: string; userId: string }>(
      'SELECT id, push_token_id AS "pushTokenId", user_id AS "userId" FROM admin_push_campaign_recipients WHERE campaign_id=$1', [job.id]),
  ]);
  return devices.flatMap(device => {
    const receipt = receipts.find(row => row.pushTokenId === device.id && row.userId === device.userId);
    return receipt || !job.tracked ? [{ ...device, deliveryId: receipt?.id }] : [];
  });
}

async function listAudienceDeliveries(job: ClaimedCampaign, after: string | null) {
  return (await getPostgresPool().query<Delivery & { deliveryId: string }>(
    `SELECT p.id, p.user_id AS "userId", p.platform, p.language, p.token, r.id AS "deliveryId"
     FROM admin_push_campaign_recipients r
     JOIN push_tokens p ON p.id=r.push_token_id AND p.user_id IS NOT DISTINCT FROM r.user_id
       AND (r.user_id IS NOT NULL OR p.installation_hash=r.guest_installation_hash)
     LEFT JOIN users u ON u.id=p.user_id
     WHERE r.campaign_id=$5 AND ($6::uuid IS NULL OR r.id>$6::uuid) AND ${pushEligible}
       AND ${audienceFilters}
     ORDER BY r.id LIMIT 100`, [job.audienceLanguage, job.audiencePlatform ?? 'all', job.audienceKind, job.beforeIosBuild, job.id, after])).rows;
}

export async function recordCampaignOpen(campaignId: unknown, deliveryId: unknown, userId: string | null, installation: string | null = null) {
  if (!userId && !installation) return false;
  if (typeof campaignId !== 'string' || typeof deliveryId !== 'string' ||
      !uuidPattern.test(campaignId) || !uuidPattern.test(deliveryId)) return false;
  await getPostgresPool().query(
    `UPDATE admin_push_campaign_recipients r SET opened_at=now()
     FROM admin_push_campaigns c WHERE c.id=r.campaign_id AND c.started_at IS NOT NULL
       AND r.campaign_id=$1 AND r.id=$2 AND r.opened_at IS NULL AND
       (r.user_id=$3 OR (r.user_id IS NULL AND r.guest_installation_hash=$4 AND EXISTS (
         SELECT 1 FROM push_tokens p WHERE p.id=r.push_token_id AND p.user_id IS NULL
           AND p.is_active AND p.guest_opt_in_at IS NOT NULL AND p.installation_hash=$4
       )))`,
    [campaignId, deliveryId, userId, installation]);
  return true;
}

export async function sendNextCampaign(send = expoPushRequest) {
  const db = getPostgresPool();
  // A stale claim might already have reached Expo. Never send it a second time.
  await db.query(`UPDATE admin_push_campaigns SET state='uncertain', finished_at=now(),
    uncertain_count=COALESCE(target_count, cardinality(target_device_ids)), updated_at=now()
    WHERE state='sending' AND started_at < now() - interval '10 minutes'`);
  const { rows: [job] } = await db.query<ClaimedCampaign>(`WITH due AS (
    SELECT id FROM admin_push_campaigns WHERE state='scheduled' AND scheduled_at <= now()
    ORDER BY scheduled_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE admin_push_campaigns p SET state='sending', started_at=now(), updated_at=now()
    FROM due WHERE p.id=due.id
    RETURNING p.id, p.translations, p.fallback_language AS "fallbackLanguage",
      p.station_id AS "stationId", p.target_device_ids AS "targetDeviceIds", p.audience_language AS "audienceLanguage",
      p.audience_platform AS "audiencePlatform", p.audience_kind AS "audienceKind", p.before_ios_build AS "beforeIosBuild",
      COALESCE(p.target_count, cardinality(p.target_device_ids)) AS "targetCount", p.target_count IS NOT NULL AS tracked`);
  if (!job) return;
  const isAudience = Boolean(job.audiencePlatform || job.audienceLanguage);

  let accepted = 0;
  let failed = job.targetCount;
  let skipped = job.targetCount;
  let uncertain = 0;
  async function sendBatch(devices: Delivery[]) {
    if (!job || !devices.length) return;
    failed -= devices.length;
    skipped -= devices.length;
    const result = await send('send', devices.map(device => ({
      ...campaignCopy(job, device.language),
      to: device.token,
      sound: 'default',
      priority: 'high',
      channelId: 'default',
      ttl: 900,
      data: {
        type: !device.userId ? 'admin_push_guest' : isAudience ? 'admin_push_campaign' : 'admin_push_test',
        campaignId: job.id, deliveryId: device.deliveryId,
        ...(device.userId ? { recipientUserId: device.userId } : {}),
        ...(job.stationId ? { screen: 'player', stationId: job.stationId } : { screen: device.userId ? 'notifications' : 'home' }),
      },
    })));
    for (const [index, device] of devices.entries()) {
      const ticket = result?.data?.[index];
      if (ticket?.status === 'ok' && typeof ticket.id === 'string' && ticket.id) accepted++;
      else if (ticket?.status === 'error') failed++;
      else uncertain++;
      await recordPushTicket(device, ticket, device.deliveryId).catch(() => console.warn('[push campaigns] Could not record provider ticket'));
    }
  }
  if (isAudience) {
    let after: string | null = null;
    for (;;) {
      const devices = await listAudienceDeliveries(job, after);
      if (!devices.length) break;
      await sendBatch(devices);
      after = devices[devices.length - 1].deliveryId;
    }
  } else {
    await sendBatch(await listTestDeliveries(job));
  }
  await db.query(`UPDATE admin_push_campaigns
    SET state=$2, accepted_count=$3, failed_count=$4, uncertain_count=$5, skipped_count=$6, finished_at=now(), updated_at=now()
    WHERE id=$1 AND state='sending'`,
    [job.id, uncertain ? 'uncertain' : accepted ? 'sent' : 'failed', accepted, failed, uncertain, skipped]);
}

let ticking = false;
let timer: ReturnType<typeof setInterval> | undefined;
export function startPushCampaignWorker() {
  if (timer) return;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try { await sendNextCampaign(); }
    catch { console.warn('[push campaigns] Could not process scheduled campaign'); }
    finally { ticking = false; }
  };
  void tick();
  timer = setInterval(tick, 15_000);
  timer.unref();
}
