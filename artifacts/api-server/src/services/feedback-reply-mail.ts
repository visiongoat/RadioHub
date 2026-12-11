export async function sendFeedbackReplyEmail(apiKey: string, reply: {
  id: string;
  recipient: string;
  subject: string;
  body: string;
}): Promise<string> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `feedback-reply/${reply.id}`,
    },
    body: JSON.stringify({
      from: 'MegaRadio <noreply@themegaradio.com>',
      to: [reply.recipient],
      subject: `MegaRadio reply · ${reply.subject || 'Feedback'}`,
      text: `${reply.body}\n\nThe MegaRadio Team`,
    }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`Mail provider returned HTTP ${response.status}`);
  const result = await response.json() as { id?: unknown };
  if (typeof result.id !== 'string' || !result.id) throw new Error('Mail provider returned no message ID');
  return result.id;
}
