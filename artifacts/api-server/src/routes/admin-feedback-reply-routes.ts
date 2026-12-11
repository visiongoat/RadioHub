import type { Express, RequestHandler } from 'express';
import { feedbackReplyAddress, pgRecordFeedbackReplySent, pgReserveFeedbackReply } from '../data/postgres-feedback-replies';
import { sendFeedbackReplyEmail } from '../services/feedback-reply-mail';
import { logger } from '../utils/logger';

export function registerAdminFeedbackReplyRoutes(app: Express, requireAdmin: RequestHandler) {
  app.post('/api/admin/feedback/:id/reply', requireAdmin, async (req, res) => {
    if (!req.is('application/json')) {
      return void res.status(415).json({ error: 'JSON content is required.' });
    }
    const body = typeof req.body?.response === 'string' ? req.body.response.trim() : '';
    const expectedRecipient = feedbackReplyAddress(req.body?.recipient);
    const id = req.params.id;
    if (typeof id !== 'string' || !id.trim() || id.length > 256 || id.includes('\0') ||
        !body || body.length > 10_000 || body.includes('\0')) {
      return void res.status(400).json({ error: 'Enter a reply of 1 to 10,000 characters.' });
    }
    if (!expectedRecipient) return void res.status(400).json({ error: 'Refresh to confirm the recipient.' });

    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) return void res.status(503).json({ error: 'Email sending is unavailable.' });

    try {
      const { error, reply } = await pgReserveFeedbackReply(id, body, expectedRecipient);
      if (error === 'not-found') return void res.status(404).json({ error: 'Feedback not found.' });
      if (error === 'no-recipient') return void res.status(422).json({ error: 'This feedback has no valid email address.' });
      if (error === 'recipient-changed') {
        return void res.status(409).json({ error: 'The recipient changed after this reply was submitted. Review the feedback before replying.' });
      }
      if (reply.sent_at) return void res.json({ sentAt: reply.sent_at, alreadySent: true });
      if (!reply.retryable) {
        return void res.status(409).json({ error: 'The previous send was not confirmed. Check the email activity before sending another reply.' });
      }

      let providerMessageId: string;
      try {
        providerMessageId = await sendFeedbackReplyEmail(apiKey, reply);
      } catch {
        logger.error('[feedback] The mail provider did not confirm the reply');
        return void res.status(502).json({ error: 'The email service did not confirm sending. Retry the same reply.' });
      }

      const sentAt = await pgRecordFeedbackReplySent(reply.id, providerMessageId);
      if (!sentAt) {
        return void res.status(409).json({ error: 'The email service accepted the reply, but the feedback record was removed.' });
      }
      res.json({ sentAt, alreadySent: false });
    } catch {
      logger.error('[feedback] Could not confirm the reply in the feedback database');
      res.status(503).json({ error: 'Could not confirm the reply. Retry the same reply.' });
    }
  });
}
