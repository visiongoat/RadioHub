import { getPostgresPool } from '../postgres-runtime';
import { logger } from '../utils/logger';
import { sendFeedbackReplyEmail } from './feedback-reply-mail';

const templates = {
  tr: {
    receipt: 'Başvurunuzu aldık',
    detail: 'Ekibimiz başvurunuzu inceleyecek. Sonucu bu adrese göndereceğiz.',
    approved: 'Başvurunuz kabul edildi',
    rejected: 'Başvurunuz reddedildi',
    revoked: 'Radyo temsilcisi kaydınız iptal edildi',
    removed: 'Radyonun MegaRadio kataloğundan kaldırıldığını doğruladık',
    pending: 'Katalog değişiklikleri ayrıca uygulanır. Bu karar, değişikliğin tamamlandığını göstermez.',
    reason: 'Kararın gerekçesi',
    appeal:
      'Karara itiraz etmek için iletişim formuna başvuru numaranızı, gerekçenizi ve varsa ek bilgileri yazın.',
    reference: 'Başvuru numarası',
    ignore: 'Başvuru size ait değilse bu e-postayı dikkate almayın.',
  },
  en: {
    receipt: 'We received your request',
    detail: 'Our team will review your request and send the outcome to this address.',
    approved: 'Your request was approved',
    rejected: 'Your request was declined',
    revoked: 'Your station representative registration was revoked',
    removed: 'We verified removal of the station from the MegaRadio directory',
    pending: 'Catalog changes are made separately. This decision does not confirm completion.',
    reason: 'Reason for the decision',
    appeal:
      'To appeal, use the contact form and include your reference number, reasons and any additional evidence.',
    reference: 'Request reference',
    ignore: 'If you did not make this request, please ignore this email.',
  },
  de: {
    receipt: 'Ihre Anfrage ist eingegangen',
    detail: 'Unser Team prüft Ihre Anfrage. Das Ergebnis senden wir an diese Adresse.',
    approved: 'Ihre Anfrage wurde genehmigt',
    rejected: 'Ihre Anfrage wurde abgelehnt',
    revoked: 'Ihre Registrierung als Sendervertretung wurde widerrufen',
    removed: 'Wir haben die Entfernung des Senders aus dem MegaRadio-Verzeichnis bestätigt',
    pending: 'Änderungen am Verzeichnis erfolgen separat. Diese Entscheidung bestätigt noch keine Umsetzung.',
    reason: 'Begründung',
    appeal:
      'Für einen Einspruch geben Sie bitte im Kontaktformular Ihre Vorgangsnummer, die Gründe und ggf. weitere Nachweise an.',
    reference: 'Vorgangsnummer',
    ignore: 'Falls die Anfrage nicht von Ihnen stammt, ignorieren Sie bitte diese E-Mail.',
  },
};

type Job = {
  id: string;
  request_id: string;
  event: 'receipt' | 'approved' | 'rejected' | 'revoked' | 'removed';
  public_reason: string | null;
  email: string;
  language: keyof typeof templates;
  kind: string;
};

export function stationMail(job: Job) {
  const t = templates[job.language];
  const subject = t[job.event];
  const body = [
    subject,
    t.reference + ' · ' + job.request_id,
    job.event === 'receipt' && t.detail,
    job.public_reason && t.reason + '\n' + job.public_reason,
    job.event === 'approved' && job.kind !== 'claim' && t.pending,
    job.event !== 'receipt' && t.appeal + '\nhttps://themegaradio.com/' + job.language + '/contact',
    t.ignore,
  ]
    .filter(Boolean)
    .join('\n\n');
  return { id: 'station-' + job.id, recipient: job.email, subject, body };
}

type Deliver = (mail: ReturnType<typeof stationMail>) => Promise<string>;

// Claim one job atomically across API replicas. No transaction or DB connection
// is held during the provider call. The same mail ID is used after a crash.
export async function processStationMail(deliver: Deliver) {
  const pool = getPostgresPool();
  const {
    rows: [job],
  } = await pool.query<Job>(`
    WITH next AS (
      SELECT m.id FROM station_request_mail m
      WHERE m.accepted_at IS NULL AND m.attempts<5 AND m.next_attempt_at<=now()
        AND NOT EXISTS (
          SELECT 1 FROM station_request_mail prev WHERE prev.request_id=m.request_id
          AND prev.created_at<m.created_at AND prev.accepted_at IS NULL AND prev.attempts<5
        )
      ORDER BY m.next_attempt_at,m.id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE station_request_mail m SET attempts=m.attempts+1,
      next_attempt_at=now()+interval '1 minute' * (1 << m.attempts)
    FROM next,station_requests r WHERE m.id=next.id AND r.id=m.request_id
    RETURNING m.id,m.event,m.public_reason,m.request_id,r.email,r.language,r.kind
  `);
  if (!job) return false;
  try {
    const providerId = await deliver(stationMail(job));
    await pool.query('UPDATE station_request_mail SET accepted_at=now(),provider_id=$2 WHERE id=$1', [
      job.id,
      providerId,
    ]);
  } catch {
    logger.error('Station request mail attempt failed');
  }
  return true;
}

export function startStationMailWorker(transport?: Deliver, intervalMs = 10_000) {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!transport && !key) {
    logger.warn('Station request mail paused. Mail provider is not configured.');
    return;
  }
  const deliver = transport ?? ((mail) => sendFeedbackReplyEmail(key!, mail));
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 15; i++) {
        if (!(await processStationMail(deliver))) break;
      }
    } catch {
      logger.error('Station request mail queue unavailable');
    } finally {
      running = false;
    }
  };
  void tick();
  return setInterval(tick, intervalMs).unref();
}
