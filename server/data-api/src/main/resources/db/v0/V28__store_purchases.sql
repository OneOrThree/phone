-- 스토어에 회원 식별자를 전달하지 않고 구매 계정과 상품을 묶는다.
CREATE TABLE store_offers (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id),
    product_id varchar(80) NOT NULL REFERENCES catalog_assets(product_id),
    amount integer NOT NULL CHECK (amount > 0),
    UNIQUE (user_id,product_id,amount)
);
CREATE TABLE store_purchases (
    id uuid PRIMARY KEY,
    offer_id uuid NOT NULL REFERENCES store_offers(id),
    platform text NOT NULL CHECK (platform IN ('ios','android')),
    receipt_hash char(64) NOT NULL,
    sandbox boolean NOT NULL,
    paid_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (platform,receipt_hash)
);
CREATE INDEX store_purchases_paid ON store_purchases(paid_at,id) WHERE NOT sandbox;

-- 환불이 구매 확인보다 먼저 도착해도 같은 거래를 다시 지급하지 않는다.
CREATE TABLE store_refunds (
    platform text NOT NULL CHECK (platform IN ('ios','android')),
    receipt_hash char(64) NOT NULL,
    refunded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (platform,receipt_hash)
);
CREATE INDEX store_refunds_events ON store_refunds(refunded_at);
