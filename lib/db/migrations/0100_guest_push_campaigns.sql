-- A missing owner is not consent. No implicit opt-in of legacy installations.
ALTER TABLE push_tokens
  ADD COLUMN IF NOT EXISTS installation_hash text,
  ADD COLUMN IF NOT EXISTS guest_opt_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS inactive_reason text
    CHECK (inactive_reason IN ('permission', 'guest-off', 'account-off', 'logout', 'rotation'));
CREATE UNIQUE INDEX IF NOT EXISTS push_active_installation
  ON push_tokens (installation_hash) WHERE is_active AND installation_hash IS NOT NULL;

-- Subset of failed_count kept separately for compatibility with older dashboards.
ALTER TABLE admin_push_campaigns ADD COLUMN IF NOT EXISTS skipped_count integer NOT NULL DEFAULT 0
  CHECK (skipped_count >= 0),
  ADD COLUMN IF NOT EXISTS audience_kind text NOT NULL DEFAULT 'members'
  CHECK (audience_kind IN ('all', 'members', 'guests'));
ALTER TABLE admin_push_campaign_recipients
  ALTER COLUMN user_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS guest_installation_hash text,
  ADD COLUMN IF NOT EXISTS platform text,
  ADD COLUMN IF NOT EXISTS language text;
