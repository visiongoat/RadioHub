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
type Recipient = { id: string; userId: string };
type Delivery = Omit<Device, 'label'> & { deliveryId?: string };
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const languagePattern = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tokenPattern = '^(ExponentPushToken|ExpoPushToken)\\[[A-Za-z0-9_-]+\\]$';
const localeSql = "lower(replace(trim(p.language), '_', '-'))";
const languageSql = `CASE WHEN ${localeSql} ~ '^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$' THEN split_part(${localeSql}, '-', 1) END`;
const pushEligible = `p.is_active AND p.token_type = 'expo' AND p.platform IN ('ios', 'android')
  AND p.token ~ '${tokenPattern}' AND u.source->'notificationSettings'->'pushEnabled' IS DISTINCT FROM 'false'::jsonb`;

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
  accepted_count AS "acceptedCount", failed_count AS "failedCount", uncertain_count AS "uncertainCount",
  audience_language AS "audienceLanguage", COALESCE(target_count, cardinality(target_device_ids)) AS "targetCount"`;

export async function listPushCampaigns() {
  return (await getPostgresPool().query(`SELECT ${fields},
    (SELECT count(*)::int FROM admin_push_campaign_recipients r WHERE r.campaign_id=c.id AND r.opened_at IS NOT NULL) AS "openedCount"
    FROM admin_push_campaigns c ORDER BY created_at DESC, id DESC LIMIT 100`)).rows;
}

export async function listCampaignAudiences() {
  const { rows } = await getPostgresPool().query<{ language: string | null; devices: number }>(
    `SELECT ${languageSql} AS language, count(*)::int AS devices
     FROM push_tokens p JOIN users u ON u.id=p.user_id WHERE ${pushEligible}
     GROUP BY 1 ORDER BY 1`,
  );
  return { languages: rows.filter(row => row.language !== null), unknown: rows.find(row => row.language === null)?.devices ?? 0 };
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

type Audience = { language: string; expectedCount: number };
type ScheduleResult = 'scheduled' | 'conflict' | 'unavailable-target' | 'audience-changed' | 'missing-translation';

async function saveSchedule(
  client: PoolClient, id: string, devices: Recipient[], at: Date, language: string | null,
) {
  await client.query(`INSERT INTO admin_push_campaign_recipients(campaign_id, push_token_id, user_id)
    SELECT $1, device, owner FROM unnest($2::text[], $3::text[]) AS targets(device, owner)`,
  [id, devices.map(device => device.id), devices.map(device => device.userId)]);
  await client.query(`UPDATE admin_push_campaigns SET state='scheduled', scheduled_at=$2, target_device_ids=$3::text[],
    audience_language=$4, target_count=$5, updated_at=now() WHERE id=$1`,
  [id, at, language ? [] : devices.map(device => device.id), language, devices.length]);
}

export async function schedulePushCampaign(id: string, selection: string[] | Audience, at: Date): Promise<ScheduleResult> {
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
      await saveSchedule(client, id, devices, at, null);
    } else {
      if (!Object.hasOwn(draft.translations, selection.language)) return 'missing-translation';
      const { rows: devices } = await client.query<Recipient>(
        `SELECT p.id, p.user_id AS "userId" FROM push_tokens p JOIN users u ON u.id=p.user_id
         WHERE ${pushEligible} AND (${languageSql})=$1`, [selection.language]);
      if (!devices.length || devices.length !== selection.expectedCount) return 'audience-changed';
      await saveSchedule(client, id, devices, at, selection.language);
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
     JOIN push_tokens p ON p.id=r.push_token_id AND p.user_id=r.user_id JOIN users u ON u.id=p.user_id
     WHERE r.campaign_id=$1 AND ($2::uuid IS NULL OR r.id>$2::uuid) AND ${pushEligible}
       AND (${languageSql})=$3
     ORDER BY r.id LIMIT 100`, [job.id, after, job.audienceLanguage])).rows;
}

export async function recordCampaignOpen(campaignId: unknown, deliveryId: unknown, userId: string) {
  if (typeof campaignId !== 'string' || typeof deliveryId !== 'string' ||
      !uuidPattern.test(campaignId) || !uuidPattern.test(deliveryId)) return false;
  await getPostgresPool().query(
    `UPDATE admin_push_campaign_recipients r SET opened_at=now()
     FROM admin_push_campaigns c WHERE c.id=r.campaign_id AND c.started_at IS NOT NULL
       AND r.campaign_id=$1 AND r.id=$2 AND r.user_id=$3 AND r.opened_at IS NULL`,
    [campaignId, deliveryId, userId]);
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
      COALESCE(p.target_count, cardinality(p.target_device_ids)) AS "targetCount", p.target_count IS NOT NULL AS tracked`);
  if (!job) return;

  let accepted = 0;
  let failed = job.targetCount;
  let uncertain = 0;
  async function sendBatch(devices: Delivery[]) {
    if (!job || !devices.length) return;
    failed -= devices.length;
    const result = await send('send', devices.map(device => ({
      ...campaignCopy(job, job.audienceLanguage ?? device.language),
      to: device.token,
      sound: 'default',
      priority: 'high',
      channelId: 'default',
      ttl: 900,
      data: {
        type: job.audienceLanguage ? 'admin_push_campaign' : 'admin_push_test',
        campaignId: job.id, deliveryId: device.deliveryId, recipientUserId: device.userId,
        ...(job.stationId ? { screen: 'player', stationId: job.stationId } : { screen: 'notifications' }),
      },
    })));
    for (const [index, device] of devices.entries()) {
      const ticket = result?.data?.[index];
      if (ticket?.status === 'ok' && typeof ticket.id === 'string' && ticket.id) accepted++;
      else if (ticket?.status === 'error') failed++;
      else uncertain++;
      await recordPushTicket(device, ticket).catch(() => console.warn('[push campaigns] Could not record provider ticket'));
    }
  }
  if (job.audienceLanguage) {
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
    SET state=$2, accepted_count=$3, failed_count=$4, uncertain_count=$5, finished_at=now(), updated_at=now()
    WHERE id=$1 AND state='sending'`,
    [job.id, uncertain ? 'uncertain' : accepted ? 'sent' : 'failed', accepted, failed, uncertain]);
}

let ticking = false;
let timer: ReturnType<typeof setInterval> | undefined;
export function startPushCampaignWorker() {
  if (timer) return;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try { await sendNextCampaign(); }
    catch { console.warn('[push campaigns] Could not process scheduled test campaign'); }
    finally { ticking = false; }
  };
  void tick();
  timer = setInterval(tick, 15_000);
  timer.unref();
}
