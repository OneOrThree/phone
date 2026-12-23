ALTER TABLE reward_attempts
    ADD COLUMN ad_platform text CHECK (ad_platform IN ('ios','android')),
    ADD COLUMN ad_currency text CHECK (ad_currency IN ('USD','KRW')),
    ADD COLUMN ad_micros bigint CHECK (ad_micros BETWEEN 0 AND 10000000000),
    ADD COLUMN ad_event_at timestamptz;

CREATE INDEX reward_ad_events ON reward_attempts(ad_event_at, id) WHERE ad_event_at IS NOT NULL;
