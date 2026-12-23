-- 기존 소유권과 섬 적용 상태는 유지한다. 새 구매만 웹 결제 승인 후 지급한다.
ALTER TABLE seasonal_island_themes ADD COLUMN paid boolean NOT NULL DEFAULT false;
UPDATE seasonal_island_themes SET paid = true WHERE product_id = 'christmas';
