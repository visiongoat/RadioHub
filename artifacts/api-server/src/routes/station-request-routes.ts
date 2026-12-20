import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Express, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  stationCaseReview,
  stationCaseStart,
  stationCaseStatus,
  stationCaseVerify,
  stationRequestKind,
} from '@workspace/api-zod';
import {
  beginStationRequest,
  confirmStationRemoval,
  listStationRequests,
  reserveContactNotice,
  reviewStationRequest,
  verifyStationRequest,
} from '../data/postgres-station-requests';
import { privateApiCachePolicy } from '../middleware/cache-policy';
import { sendFeedbackReplyEmail } from '../services/feedback-reply-mail';
import { feedbackRateLimitKey } from './public-feedback-routes';
import { logger } from '../utils/logger';

const mailText = {
  tr: [
    'Radyo başvurusu',
    'Doğrulama kodunuz',
    'Kod 10 dakika geçerlidir. Başvuru size ait değilse bu e-postayı yok sayın.',
  ],
  de: [
    'Senderanfrage',
    'Ihr Bestätigungscode',
    'Der Code ist 10 Minuten gültig. Falls Sie keine Anfrage gestellt haben, ignorieren Sie diese E-Mail.',
  ],
  en: [
    'Station request',
    'Your verification code',
    'Valid for 10 minutes. Ignore this email if you did not make this request.',
  ],
};
type SendCode = (email: string, code: string, id: string, language: keyof typeof mailText) => Promise<void>;
const sendCode: SendCode = async (recipient, code, id, language) => {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw Error('Mail unavailable');
  const [subject, label, expiry] = mailText[language];
  await sendFeedbackReplyEmail(key, {
    recipient,
    id: 'station-' + id,
    subject,
    body: `${label} · ${code}\n\n${expiry}`,
  });
};

async function notifyStationContact(id: string) {
  const contact = await reserveContactNotice(id);
  if (!contact) return;
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw Error('Mail unavailable');
  await sendFeedbackReplyEmail(key, {
    recipient: contact.email,
    id: 'notice-' + id,
    subject: 'Station review',
    body: `A new request for “${contact.station_name}” is awaiting manual review. No station changes have been made by this request. If you have concerns, please contact us via the MegaRadio website. Reference ${id}.`,
  });
}

function digest(purpose: string, value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw Error('No session secret');
  return createHmac('sha256', secret)
    .update('station-request:' + purpose + ':' + value)
    .digest('hex');
}

function checkAnswer(token: string, answer: string) {
  const [id, time, signature, extra] = token.split('.');
  if (extra !== undefined) return null;
  if (!/^[\da-f-]{36}$/.test(id) || !/^\d{13}$/.test(time) || !/^[a-f0-9]{64}$/.test(signature)) return null;
  const age = Date.now() - Number(time);
  if (age < 0 || age > 10 * 60_000) return null;
  const expected = digest('challenge', [id, time, answer].join('.'));
  return timingSafeEqual(Buffer.from(signature), Buffer.from(expected)) ? id : null;
}

function guarded(fn: RequestHandler): RequestHandler {
  return async (req, res, next) => {
    if (req.method !== 'GET' && !req.is('application/json'))
      return void res.status(415).json({ error: 'json' });
    try {
      await fn(req, res, next);
    } catch (err) {
      if ((err as { code?: string }).code === '23505')
        return void res.status(409).json({ error: 'existing' });
      logger.error('Station request operation failed');
      res.status(503).json({ error: 'unavailable' });
    }
  };
}

const limit = (max: number) =>
  rateLimit({
    windowMs: 15 * 60_000,
    max,
    keyGenerator: feedbackRateLimitKey,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'limited' },
  });

export function registerStationRequestRoutes(
  app: Express,
  requireAdmin: RequestHandler,
  deliver: SendCode = sendCode,
  notify = notifyStationContact,
) {
  const path = '/api/station-rights',
    admin = '/api/admin/station-requests';
  app.use(path, privateApiCachePolicy);
  app.use(admin, privateApiCachePolicy, requireAdmin);

  app.get(
    path + '/challenge',
    limit(50),
    guarded((_req, res) => {
      const a = randomInt(2, 10),
        b = randomInt(1, 10);
      const prefix = randomUUID() + '.' + Date.now();
      res.json({
        question: `${a} + ${b}`,
        challenge: prefix + '.' + digest('challenge', prefix + '.' + (a + b)),
      });
    }),
  );

  app.post(
    path,
    limit(12),
    guarded(async (req, res) => {
      const parsed = stationCaseStart.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'fields' });
      const { input, challenge, answer, language } = parsed.data;
      const id = checkAnswer(challenge, answer);
      if (!id) return void res.status(400).json({ error: 'challenge' });
      const code = input.kind === 'rights' ? null : String(randomInt(100000, 1000000));
      const result = await beginStationRequest({
        id,
        input,
        language,
        // A rights report does not verify the email or cause a code to be sent.
        // Never let a reporter spend someone else's email verification quota.
        recipientHash: digest(input.kind === 'rights' ? 'report-address' : 'address', input.email),
        inputHash: digest('input', JSON.stringify(input)),
        otpHash: code && digest('code', id + code),
      });
      if (result === 'limited') return void res.status(429).json({ error: 'limited' });
      if (result === 'missing') return void res.status(404).json({ error: 'missing' });
      if (result === 'used') return void res.status(409).json({ error: 'challenge' });
      if (result === 'submitted') return void res.status(201).json({ id });
      if (result !== 'verify' || !code) return void res.status(409).json({ error: 'duplicate' });
      try {
        await deliver(input.email, code, id, language);
      } catch {
        return void res.status(503).json({ error: 'mail' });
      }
      res.status(202).json({ id, verify: true });
    }),
  );

  app.post(
    path + '/verify',
    limit(25),
    guarded(async (req, res) => {
      const parsed = stationCaseVerify.safeParse(req.body);
      if (!parsed.success) return void res.status(400).json({ error: 'fields' });
      const { id, input, code } = parsed.data;
      const result = await verifyStationRequest(
        id,
        input,
        digest('input', JSON.stringify(input)),
        digest('code', id + code),
      );
      if (result !== 'submitted')
        return void res.status(result === 'duplicate' ? 409 : 400).json({ error: result });
      void notify(id).catch(() => logger.error('Station contact notice could not be sent'));
      res.status(201).json({ id });
    }),
  );

  app.get(
    admin,
    guarded(async (req, res) => {
      const { status = '', kind = '', page = '1', search = '' } = req.query;
      if (
        typeof status !== 'string' ||
        (status && !stationCaseStatus.safeParse(status).success) ||
        typeof kind !== 'string' ||
        (kind && !stationRequestKind.safeParse(kind).success) ||
        typeof page !== 'string' ||
        !/^[1-9]\d{0,5}$/.test(page) ||
        typeof search !== 'string' ||
        search.length > 120 ||
        search.includes('\0')
      )
        return void res.status(400).json({ error: 'fields' });
      res.json(await listStationRequests(status, kind, Number(page), search.trim()));
    }),
  );

  app.post(
    admin + '/:id/confirm-removal',
    guarded(async (req, res) => {
      const actor = (req.session as { adminAuth?: { username?: string } })?.adminAuth?.username;
      if (!actor) return void res.status(403).json({ error: 'admin' });
      if (typeof req.params.id !== 'string' || !/^[a-f0-9-]{36}$/.test(req.params.id))
        return void res.status(400).json({ error: 'fields' });
      const result = await confirmStationRemoval(req.params.id, actor);
      if (result !== 'saved') return void res.status(409).json({ error: result });
      res.json({ ok: true });
    }),
  );

  app.patch(
    admin + '/:id',
    guarded(async (req, res) => {
      const actor = (req.session as { adminAuth?: { username?: string } })?.adminAuth?.username;
      if (!actor) return void res.status(403).json({ error: 'admin' });
      const parsed = stationCaseReview.safeParse(req.body);
      if (!parsed.success || typeof req.params.id !== 'string' || !/^[a-f0-9-]{36}$/.test(req.params.id))
        return void res.status(400).json({ error: 'fields' });
      if (['approved', 'revoked'].includes(parsed.data.status) && !parsed.data.authorityChecked)
        return void res.status(400).json({ error: 'authority' });
      const result = await reviewStationRequest(req.params.id, actor, parsed.data);
      if (result !== 'saved')
        return void res.status(result === 'missing' ? 404 : 409).json({ error: result });
      res.json({ ok: true });
    }),
  );
}
