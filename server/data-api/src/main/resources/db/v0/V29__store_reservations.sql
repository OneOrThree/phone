-- 가격 조회와 결제 시작을 구분한다. 앱 종료나 연결 단절 시에는 예약이 자동 만료된다.
ALTER TABLE store_offers
    ADD COLUMN reservation_id uuid,
    ADD COLUMN reserved_until timestamptz,
    ADD CONSTRAINT store_reservation_pair CHECK ((reservation_id IS NULL) = (reserved_until IS NULL));
