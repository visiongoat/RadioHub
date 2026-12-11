import { createHash } from 'node:crypto';
import { publicFeedbackInput } from '@workspace/api-zod';
import { getPostgresPool } from '../postgres-runtime';

export const feedbackRecipientSql = "COALESCE(NULLIF(BTRIM(f.email), ''), u.email)";

export function feedbackReplyAddress(email: unknown): string | null {
  const parsed = publicFeedbackInput.shape.email.safeParse(email);
  return parsed.success ? parsed.data : null;
}

interface FeedbackReply {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  sent_at: Date | null;
  retryable: boolean;
}

export async function pgReserveFeedbackReply(feedbackId: string, body: string, expectedRecipient: string) {
  const pool = getPostgresPool();
  const { rows: [feedback] } = await pool.query<{ recipient: string | null; subject: string }>(`
    SELECT ${feedbackRecipientSql} AS recipient, f.subject
    FROM feedback f LEFT JOIN users u ON u.id = f.user_id
    WHERE f.id = $1
  `, [feedbackId]);
  if (!feedback) return { error: 'not-found' } as const;
  const recipient = feedbackReplyAddress(feedback.recipient);
  if (!recipient) return { error: 'no-recipient' } as const;
  if (recipient !== expectedRecipient) return { error: 'recipient-changed' } as const;

  const id = createHash('sha256').update(JSON.stringify([feedbackId, body])).digest('hex');
  const subject = feedback.subject.replace(/[\r\n\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 200);
  await pool.query(`
    INSERT INTO feedback_email_replies (id, feedback_id, recipient, subject, body)
    SELECT $1, id, $3, $4, $5 FROM feedback WHERE id = $2
    ON CONFLICT (id) DO NOTHING
  `, [id, feedbackId, recipient, subject, body]);

  // Resend's idempotency keys expire after 24 hours. Leave a margin for retries in flight.
  const { rows: [reply] } = await pool.query<FeedbackReply>(`
    SELECT id, recipient, subject, body, sent_at, created_at > now() - interval '23 hours' AS retryable
    FROM feedback_email_replies WHERE id = $1
  `, [id]);
  if (!reply) return { error: 'not-found' } as const;
  if (reply.recipient !== recipient) return { error: 'recipient-changed' } as const;
  return { reply };
}

export async function pgRecordFeedbackReplySent(id: string, providerMessageId: string): Promise<Date | null> {
  const pool = getPostgresPool();
  await pool.query(`
    WITH sent AS (
      UPDATE feedback_email_replies SET sent_at = now(), provider_message_id = $2
      WHERE id = $1 AND sent_at IS NULL
      RETURNING feedback_id, body, sent_at
    )
    UPDATE feedback f SET response = sent.body, updated_at = sent.sent_at
    FROM sent WHERE f.id = sent.feedback_id
  `, [id, providerMessageId]);
  const { rows: [reply] } = await pool.query<{ sent_at: Date | null }>(
    'SELECT sent_at FROM feedback_email_replies WHERE id = $1', [id],
  );
  return reply?.sent_at ?? null;
}
