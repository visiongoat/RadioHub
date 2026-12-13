import { randomUUID } from 'node:crypto';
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
const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const languagePattern = /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}$/;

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

async function eligibleDevices(config = configuredCampaignTargets()): Promise<Device[]> {
  if (!config.length) return [];
  const { rows } = await getPostgresPool().query<Omit<Device, 'label'>>(
    `SELECT p.id, p.user_id AS "userId", p.platform, p.language, p.token
       FROM push_tokens p JOIN users u ON u.id = p.user_id
      WHERE p.id = ANY($1::text[]) AND p.is_active AND p.token_type = 'expo'
        AND p.platform IN ('ios', 'android')
        AND u.source->'notificationSettings'->'pushEnabled' IS DISTINCT FROM 'false'::jsonb`,
    [config.map(target => target.id)],
  );
  return config.flatMap(target => {
    const device = rows.find(row => row.id === target.id && row.userId === target.userId &&
      /^(?:ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(row.token));
    return device ? [{ ...device, label: target.label }] : [];
  });
}

export async function listCampaignTargets() {
  return (await eligibleDevices()).map(({ id, label, platform, language }) => ({ id, label, platform, language }));
}

const fields = `id, name, translations, fallback_language AS "fallbackLanguage", station_id AS "stationId",
  state, target_device_ids AS "targetDeviceIds", scheduled_at AS "scheduledAt", created_at AS "createdAt",
  accepted_count AS "acceptedCount", failed_count AS "failedCount", uncertain_count AS "uncertainCount"`;

export async function listPushCampaigns() {
  return (await getPostgresPool().query(`SELECT ${fields}
    FROM admin_push_campaigns ORDER BY created_at DESC, id DESC LIMIT 100`)).rows;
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

export async function schedulePushCampaign(id: string, ids: string[], at: Date) {
  const eligible = await eligibleDevices();
  if (!ids.every(id => eligible.some(device => device.id === id))) return 'unavailable-target';
  const result = await getPostgresPool().query(`UPDATE admin_push_campaigns
    SET state='scheduled', scheduled_at=$2, target_device_ids=$3::text[], updated_at=now()
    WHERE id=$1 AND state='draft'`, [id, at, ids]);
  return result.rowCount ? 'scheduled' : 'conflict';
}

export async function cancelPushCampaign(id: string) {
  const result = await getPostgresPool().query(`UPDATE admin_push_campaigns
    SET state='cancelled', finished_at=now(), updated_at=now() WHERE id=$1 AND state='scheduled'`, [id]);
  return Boolean(result.rowCount);
}

export function campaignCopy(draft: Pick<Draft, 'translations' | 'fallbackLanguage'>, language: string): Copy {
  const locale = language.trim().toLowerCase().replaceAll('_', '-');
  const primary = locale.split('-')[0];
  const match = [locale, primary].find(code => Object.hasOwn(draft.translations, code));
  return draft.translations[match ?? draft.fallbackLanguage];
}

type ClaimedCampaign = Draft & { id: string; targetDeviceIds: string[] };

export async function sendNextCampaign(send = expoPushRequest) {
  const db = getPostgresPool();
  // A stale claim might already have reached Expo. Never send it a second time.
  await db.query(`UPDATE admin_push_campaigns SET state='uncertain', finished_at=now(),
    uncertain_count=cardinality(target_device_ids), updated_at=now()
    WHERE state='sending' AND started_at < now() - interval '10 minutes'`);
  const { rows: [job] } = await db.query<ClaimedCampaign>(`WITH due AS (
    SELECT id FROM admin_push_campaigns WHERE state='scheduled' AND scheduled_at <= now()
    ORDER BY scheduled_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
  ) UPDATE admin_push_campaigns p SET state='sending', started_at=now(), updated_at=now()
    FROM due WHERE p.id=due.id
    RETURNING p.id, p.translations, p.fallback_language AS "fallbackLanguage",
      p.station_id AS "stationId", p.target_device_ids AS "targetDeviceIds"`);
  if (!job) return;

  const devices = await eligibleDevices(configuredCampaignTargets().filter(target => job.targetDeviceIds.includes(target.id)));
  let accepted = 0;
  let failed = job.targetDeviceIds.length - devices.length;
  let uncertain = 0;
  if (devices.length) {
    const result = await send('send', devices.map(device => ({
      ...campaignCopy(job, device.language),
      to: device.token,
      sound: 'default',
      priority: 'high',
      channelId: 'default',
      ttl: 900,
      data: {
        type: 'admin_push_test', campaignId: job.id, recipientUserId: device.userId,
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
