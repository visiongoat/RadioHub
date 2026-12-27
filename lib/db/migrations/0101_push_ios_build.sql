-- Older clients already send the native bundle build in their CFNetwork user agent.
-- No guess based on registration date. Unknown builds stay out of versioned sends.
ALTER TABLE push_tokens ADD COLUMN IF NOT EXISTS ios_build integer
  CHECK (ios_build IS NULL OR (ios_build > 0 AND platform = 'ios'));
ALTER TABLE admin_push_campaigns
  ADD COLUMN IF NOT EXISTS before_ios_build integer
    CHECK (before_ios_build IS NULL OR (before_ios_build > 0 AND audience_platform IS NOT DISTINCT FROM 'ios')),
  ADD COLUMN IF NOT EXISTS continuation_of uuid REFERENCES admin_push_campaigns(id);
ALTER TABLE admin_push_campaign_recipients
  ADD COLUMN IF NOT EXISTS ios_build integer CHECK (ios_build > 0);
CREATE INDEX IF NOT EXISTS push_campaign_continuations ON admin_push_campaigns(continuation_of)
  WHERE continuation_of IS NOT NULL;
