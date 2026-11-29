CREATE TABLE IF NOT EXISTS demo_guests (
 token_hash text PRIMARY KEY, user_id text NOT NULL UNIQUE REFERENCES "user"(id) ON DELETE CASCADE,
 ip_hash text NOT NULL, created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, live_verified_at timestamptz
);
CREATE INDEX IF NOT EXISTS demo_guests_expiry_idx ON demo_guests(expires_at);
CREATE TABLE IF NOT EXISTS demo_limits (key text PRIMARY KEY, count integer NOT NULL DEFAULT 0, expires_at timestamptz NOT NULL);
