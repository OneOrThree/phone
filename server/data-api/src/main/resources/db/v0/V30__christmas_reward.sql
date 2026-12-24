-- 승인된 광고 콜백이 처음 예약한 보상을 지급하도록 고정한다.
ALTER TABLE reward_attempts ADD COLUMN christmas boolean NOT NULL DEFAULT false;
CREATE INDEX reward_christmas_credited ON reward_attempts(user_id) WHERE christmas AND status='credited';
INSERT INTO catalog_assets(product_id,title,kind,owner_type) VALUES
 ('winter.lantern','크리스마스 랜턴','decor','user'),
 ('winter.gifts','선물 상자 세트','decor','user'),
 ('winter.snowcat','눈고양이','decor','user'),
 ('winter.tree','미니 크리스마스 트리','decor','user');
