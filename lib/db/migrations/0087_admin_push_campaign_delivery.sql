ALTER TABLE admin_push_campaigns
  ADD COLUMN IF NOT EXISTS audience_platform text CHECK (audience_platform IN ('all', 'ios', 'android'));

ALTER TABLE admin_push_campaign_recipients
  ADD COLUMN IF NOT EXISTS provider_ticket_id text,
  ADD COLUMN IF NOT EXISTS provider_state text CHECK (provider_state IN ('pending', 'provider_accepted', 'error', 'expired'));

CREATE UNIQUE INDEX IF NOT EXISTS admin_push_campaign_recipient_provider_ticket
  ON admin_push_campaign_recipients (provider_ticket_id) WHERE provider_ticket_id IS NOT NULL;
