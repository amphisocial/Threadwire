-- Password reset links for the main Threadwire sign-in.
-- Only a SHA-256 hash of each link's token is stored, so a copy of this table
-- can't be used to reset anyone's password. Each link works once and expires.
CREATE TABLE IF NOT EXISTS password_resets (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash    text NOT NULL UNIQUE,
    requested_ip  text,
    created_at    timestamptz NOT NULL DEFAULT now(),
    expires_at    timestamptz NOT NULL,
    used_at       timestamptz
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS password_resets_ip_idx ON password_resets (requested_ip, created_at DESC);
