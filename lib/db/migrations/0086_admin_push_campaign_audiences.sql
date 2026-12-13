ALTER TABLE admin_push_campaigns
  ADD COLUMN IF NOT EXISTS audience_language text CHECK (audience_language ~ '^[a-z]{2,3}$'),
  ADD COLUMN IF NOT EXISTS target_count integer CHECK (target_count >= 0);

CREATE TABLE IF NOT EXISTS admin_push_campaign_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES admin_push_campaigns(id) ON DELETE CASCADE,
  push_token_id text NOT NULL REFERENCES push_tokens(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  opened_at timestamptz,
  UNIQUE (campaign_id, push_token_id)
);

CREATE INDEX IF NOT EXISTS admin_push_campaign_recipient_batches
  ON admin_push_campaign_recipients (campaign_id, id);
