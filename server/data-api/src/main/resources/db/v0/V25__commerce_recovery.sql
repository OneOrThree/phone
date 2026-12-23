ALTER TABLE web_orders ADD COLUMN reserved_until timestamptz,
    ADD COLUMN compensation_required boolean NOT NULL DEFAULT false;

CREATE TABLE reward_attempts (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reward_day date NOT NULL,
    amount int NOT NULL CHECK (amount BETWEEN 1 AND 100),
    bonus boolean NOT NULL,
    revision int NOT NULL,
    expires_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('pending','credited','rejected','expired'))
);
CREATE UNIQUE INDEX reward_attempt_pending ON reward_attempts(user_id) WHERE status='pending';
