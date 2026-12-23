CREATE TABLE daily_rewards (
    user_id uuid NOT NULL REFERENCES users(id),
    reward_day date NOT NULL,
    source varchar(16) NOT NULL CHECK (source IN ('ATTENDANCE','AD')),
    request_id uuid NOT NULL,
    amount integer NOT NULL CHECK (amount BETWEEN 1 AND 100),
    credited_island uuid,
    PRIMARY KEY (user_id, reward_day, source),
    UNIQUE (user_id, source, request_id)
);
CREATE UNIQUE INDEX daily_ad_transaction ON daily_rewards(request_id) WHERE source = 'AD';

CREATE TABLE web_orders (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    product_id varchar(80) NOT NULL REFERENCES catalog_assets(product_id),
    amount integer NOT NULL CHECK (amount > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    payment_key varchar(200) UNIQUE,
    paid_at timestamptz,
    UNIQUE (user_id, product_id),
    CHECK (paid_at IS NULL OR payment_key IS NOT NULL)
);

CREATE TABLE attendance_views (
    user_id uuid PRIMARY KEY REFERENCES users(id),
    viewed_day date NOT NULL
);
