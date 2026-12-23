-- 운영자가 발행한 보상 정책은 유지한다. 이미 지급된 물고기에도 소급하지 않는다.
UPDATE commerce_policy
SET document = jsonb_set(document::jsonb, '{adFish}', '40'::jsonb)::text
WHERE revision = 1 AND document::jsonb ->> 'adFish' = '10';
