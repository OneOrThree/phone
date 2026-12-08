-- 개인 보유 섬 테마(크리스마스 섬 테마). 섬 테마를 산 사람 개인의 보유품으로도 둘 수 있게 하고,
-- 섬 외양에는 「지금 켜진 테마 + 켠 사람」을 남긴다. 켠 사람이 섬을 떠나면 그 섬만 default 로 돌아간다.

-- 1) island_theme 은 섬 공동(island)뿐 아니라 개인(user) 보유도 된다. 다른 종류의 주인 규칙은 그대로다.
ALTER TABLE catalog_assets DROP CONSTRAINT catalog_assets_kind_owner_check;
ALTER TABLE catalog_assets ADD CONSTRAINT catalog_assets_kind_owner_check CHECK (
    (kind IN ('clothes', 'decor', 'ad_frame', 'ad_sticker', 'ad_tape', 'head', 'neck', 'shoes') AND owner_type = 'user')
    OR (kind IN ('island_theme', 'building_theme', 'audio') AND owner_type = 'island')
    OR (kind = 'island_theme' AND owner_type = 'user'));

-- 2) 켠 사람 — 개인 보유 테마로 켰을 때만 채운다. default·섬 공동 테마로 바꾸면 NULL 이다.
ALTER TABLE island_appearances ADD COLUMN applied_by uuid REFERENCES users (id) ON DELETE RESTRICT;
ALTER TABLE island_appearances ADD CONSTRAINT island_appearances_applied_by_check
    CHECK (applied_by IS NULL OR island_theme_id <> 'default');

-- 3) 무료로 받을 수 있는 기간 — 행이 있고 claim_until 전이면 받을 수 있다. 시즌이 끝나도 받은 테마는 남는다.
--    종료 시각은 이 값 하나로 정한다(환경변수 없음). 바꾸려면 행을 UPDATE 한다.
CREATE TABLE seasonal_island_themes (
    product_id varchar(80) PRIMARY KEY REFERENCES catalog_assets (product_id) ON DELETE RESTRICT,
    claim_until timestamptz NOT NULL
);

-- 4) 크리스마스 섬 테마 — 개인 보유, 2027-01-06 00:00 KST 까지 받을 수 있다. 상점 발행본에는 넣지 않는다.
--    카탈로그 행을 기본 데이터(insert.sql)가 아니라 여기서 넣는 것은, 빈 DB 에서 기본 데이터 콜백이 이 파일보다
--    늦게 돌아 3) 의 FK 가 깨지기 때문이다.
INSERT INTO catalog_assets (product_id, title, kind, owner_type, target_building)
VALUES ('christmas', '크리스마스 섬', 'island_theme', 'user', NULL);
INSERT INTO seasonal_island_themes (product_id, claim_until)
VALUES ('christmas', TIMESTAMPTZ '2027-01-06 00:00:00+09');
