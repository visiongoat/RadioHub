CREATE TABLE feedback_email_replies (
  id text PRIMARY KEY,
  feedback_id text NOT NULL REFERENCES feedback(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  provider_message_id text
);
CREATE INDEX feedback_email_replies_feedback_idx ON feedback_email_replies(feedback_id, sent_at DESC) WHERE sent_at IS NOT NULL;
