CREATE TABLE commerce_policy (
    singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
    revision integer NOT NULL,
    document text NOT NULL
);
INSERT INTO commerce_policy(revision, document) VALUES (1,
'{"attendance":true,"slots":[10,10,15,15,20,20,30],"items":["","","","","","",""],"starts":"","ends":"","ads":true,"adFish":10,"limit":1,"cooldown":0,"products":[]}');
CREATE TABLE commerce_approvals (
    id uuid PRIMARY KEY, expected_revision integer NOT NULL, document text NOT NULL,
    approved_by text NOT NULL, approved_at timestamptz NOT NULL DEFAULT now(),
    revoked boolean NOT NULL DEFAULT false, publication_id uuid UNIQUE, published_by text,
    published_at timestamptz, CHECK (published_by IS NULL OR published_by <> approved_by)
);
ALTER TABLE daily_rewards DROP CONSTRAINT daily_rewards_pkey,
    ADD COLUMN received_at timestamptz NOT NULL DEFAULT now(),
    ADD COLUMN item_id varchar(80) REFERENCES catalog_assets(product_id),
    ADD COLUMN policy_revision integer NOT NULL DEFAULT 1,
    ADD PRIMARY KEY(user_id, source, request_id);
CREATE UNIQUE INDEX daily_once ON daily_rewards(user_id,reward_day) WHERE source='ATTENDANCE';
CREATE INDEX daily_user_day ON daily_rewards(user_id,reward_day);
CREATE INDEX daily_stats ON daily_rewards(reward_day,source);
CREATE TABLE commerce_operations (
    id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES web_orders(id),
    action text NOT NULL CHECK(action IN ('refund','retry')), reason text NOT NULL,
    status text NOT NULL DEFAULT 'requested', created_at timestamptz NOT NULL DEFAULT now(),
    lease_until timestamptz, finished_at timestamptz
);
CREATE UNIQUE INDEX commerce_pending ON commerce_operations(order_id) WHERE finished_at IS NULL;
ALTER TABLE web_orders ADD COLUMN refunded_at timestamptz;
