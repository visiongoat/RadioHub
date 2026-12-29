-- One bounded bucket per account. UTC rollover is lazy, under the account lock.
CREATE TABLE social_daily_usage (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  day date NOT NULL,
  follows integer NOT NULL DEFAULT 0 CHECK (follows >= 0)
);

-- Consent outlives deletion/hiding of messages. Pre-existing conversations are
-- classified lazily by the two indexed message directions on their first use.
CREATE TABLE direct_chat_requests (
  user_a text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b AND sender_id IN (user_a, user_b))
);
